import os
import sys
from pathlib import Path
import psycopg2
from flask import Flask, request, jsonify, send_from_directory
from dotenv import load_dotenv

load_dotenv()

MODEL_DIR = Path(__file__).resolve().parent / "model"
if str(MODEL_DIR) not in sys.path:
    sys.path.insert(0, str(MODEL_DIR))
from difficulty_tree import ROLE_SKILL_LEVEL
from crew_routing_rules import recommend_crew

# Roles the depth-3 tree was not fit on (for example "PA") use AD, skill level 1.
# Her directory stores production assistants on their own position column.
BASIC_ROLE = "AD"
EXTRA_POSITIONS = {
    "pa": "pos_production_assistant",
    "production assistant": "pos_production_assistant",
}


def role_for_tree(role_hired):
    if role_hired in ROLE_SKILL_LEVEL:
        return role_hired
    return BASIC_ROLE


def position_for(body):
    if body.get("Position"):
        return body.get("Position")
    posted = str(body.get("Role_Hired") or "").strip().lower()
    return EXTRA_POSITIONS.get(posted)

# The React build (frontend/dist) is served as static files from the site root.
FRONTEND_DIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), "frontend", "dist")
app = Flask(__name__, static_folder=FRONTEND_DIST, static_url_path="")


def get_db_connection():
    return psycopg2.connect(os.getenv("DATABASE_URL"))


def load_crew():
    """Directory rows in the shape recommend_crew expects (pos_* flags)."""
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute(
        "SELECT crew_id, first_name, last_name, year_in_school, safety_status,"
        " portfolio_seen, prior_set_experience, positions FROM crew_directory;"
    )
    rows = cur.fetchall()
    cur.close()
    conn.close()
    crew = []
    for crew_id, first, last, year, safety, portfolio, experience, positions in rows:
        person = {
            "crew_id": crew_id,
            "name": f"{first} {last}",
            "year_in_school": year,
            "safety_status": safety,
            "portfolio_seen": portfolio,
            "prior_set_experience": experience,
        }
        for pos in (positions or "").split(";"):
            if pos:
                person[pos] = 1
        crew.append(person)
    return crew


@app.route("/")
def index():
    return send_from_directory(app.static_folder, "index.html")


@app.route("/api/data")
def get_data():
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute("SELECT role_hired, would_hire_again FROM role_hires LIMIT 3;")
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return jsonify([{"role_hired": r[0], "would_hire_again": r[1]} for r in rows])


@app.route("/api/predict", methods=["POST"])
def predict():
    """Posted role -> difficulty tree (Tier 1 vs 2/3) -> her fitted crew ranking."""
    body = request.get_json(force=True) or {}
    role = {
        "Role_Hired": role_for_tree(body.get("Role_Hired")),
        "Position": position_for(body),
        "Project_Type": body.get("Project_Type"),
        "Days": body.get("Days"),
        "Daily_Hours": body.get("Daily_Hours"),
        "Total_Hours": body.get("Total_Hours"),
        "Crew_Size": body.get("Crew_Size"),
        "Grad_Year": body.get("Grad_Year"),
    }
    try:
        role["Daily_Hours"] = float(role["Daily_Hours"])
        if role["Crew_Size"] is not None and role["Crew_Size"] != "":
            role["Crew_Size"] = float(role["Crew_Size"])
    except (TypeError, ValueError):
        return jsonify({"error": "Daily_Hours and Crew_Size must be numbers"}), 400

    if body.get("candidates") is not None:
        candidates = body["candidates"]
    else:
        try:
            candidates = load_crew()
        except psycopg2.Error as exc:
            return jsonify({"error": str(exc).strip()}), 500

    result = recommend_crew(role, candidates)
    result["segment"] = body.get("segment")
    result["recommendation"] = body.get("recommendation")
    return jsonify(result)


if __name__ == "__main__":
    app.run(debug=True, port=5001)
