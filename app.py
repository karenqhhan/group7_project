import os
import sys

import psycopg2
from flask import Flask, request, jsonify, send_from_directory
from dotenv import load_dotenv

load_dotenv()

# Fitted v2 models (no fitting code here): model/difficulty_tree.py (Model 1, decision tree)
# and model/crew_routing_rules.py (Model 2, fitted regression + routing rules).
# Source: github.com/ae3033-ship-it/group7_v2_model
MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "model")
sys.path.insert(0, MODEL_DIR)
from crew_routing_rules import recommend_crew, ROLE_TO_POSITIONS  # noqa: E402

# The React build (frontend/dist) is served as static files from the site root.
FRONTEND_DIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), "frontend", "dist")
app = Flask(__name__, static_folder=FRONTEND_DIST, static_url_path="")

PROJECT_TYPES = [
    "Sophomore_SightSound", "Junior_Intermediate", "Senior_Workshop",
    "Senior_Narrative", "Senior_Experimental", "Independent",
]


# ------------------------------------------------------------------
# Database
# ------------------------------------------------------------------
def get_db_connection():
    return psycopg2.connect(os.getenv("DATABASE_URL"))


def load_crew():
    """Crew directory rows as dicts with pos_* flags, the shape recommend_crew expects."""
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


# ------------------------------------------------------------------
# Routes
# ------------------------------------------------------------------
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


@app.route("/api/options")
def options():
    return jsonify({"roles": list(ROLE_TO_POSITIONS), "project_types": PROJECT_TYPES})


@app.route("/api/predict", methods=["POST"])
def predict():
    """v2 (same endpoint as v1): posted role -> difficulty tier -> recommended crew."""
    body = request.get_json(force=True) or {}
    role = {
        "Role_Hired": body.get("Role_Hired"),
        "Position": body.get("Position") or None,
        "Project_Type": body.get("Project_Type"),
        "Daily_Hours": body.get("Daily_Hours"),
        "Crew_Size": body.get("Crew_Size"),
    }
    if role["Role_Hired"] not in ROLE_TO_POSITIONS:
        return jsonify({"error": "Unknown role"}), 400
    try:
        role["Daily_Hours"] = float(role["Daily_Hours"])
        role["Crew_Size"] = float(role["Crew_Size"])
    except (TypeError, ValueError):
        return jsonify({"error": "Daily_Hours and Crew_Size must be numbers"}), 400

    return jsonify(recommend_crew(role, load_crew()))


if __name__ == "__main__":
    app.run(debug=True, port=5001)
