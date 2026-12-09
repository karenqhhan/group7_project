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
from difficulty_tree import ROLE_SKILL_LEVEL, predict_role_tier
from crew_routing_rules import recommend_crew

# Roles the depth-3 tree was not fit on (for example "PA") use AD, skill level 1.
BASIC_ROLE = "AD"


def role_for_tree(role_hired):
    if role_hired in ROLE_SKILL_LEVEL:
        return role_hired
    return BASIC_ROLE

ACTIONS = {
    "Tier 1": "filter_database_by_availability",
    "Tier 2": "send_to_partner_regression_ranker",
    "Tier 3": "send_to_partner_regression_ranker",
}

# The React build (frontend/dist) is served as static files from the site root.
FRONTEND_DIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), "frontend", "dist")
app = Flask(__name__, static_folder=FRONTEND_DIST, static_url_path="")


def get_db_connection():
    return psycopg2.connect(os.getenv("DATABASE_URL"))


def candidates_from_db():
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute("""
        SELECT hire_id, role_hired, ease_of_finding, performance_rating,
               would_hire_again, flaked_last_minute
        FROM role_hires
        ORDER BY hire_id ASC
    """)
    rows = cur.fetchall()
    cur.close()
    conn.close()
    people = []
    for hire_id, role_hired, ease, performance, hire_again, flaked in rows:
        people.append({
            "hire_id": hire_id,
            "role_hired": role_hired,
            "ease_of_finding": ease,
            "performance_rating": performance,
            "would_hire_again": hire_again,
            "flaked_last_minute": flaked,
            # schema.sql has no availability column. Stand-in: not a last-minute flake.
            "available": str(flaked or "").strip().lower() != "yes",
        })
    return people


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
    body = request.get_json(force=True) or {}
    role = {
        "Role_Hired": role_for_tree(body.get("Role_Hired")),
        "Project_Type": body.get("Project_Type"),
        "Days": body.get("Days"),
        "Daily_Hours": body.get("Daily_Hours"),
        "Total_Hours": body.get("Total_Hours"),
        "Crew_Size": body.get("Crew_Size"),
        "Grad_Year": body.get("Grad_Year"),
    }
    if body.get("candidates") is not None:
        candidates = body["candidates"]
    else:
        candidates = candidates_from_db()
    predicted_tier, tier_probabilities = predict_role_tier(role)
    return jsonify({
        "predicted_tier": predicted_tier,
        "tier_probabilities": tier_probabilities,
        "action": ACTIONS[predicted_tier],
        "recommended_crew": recommend_crew(role, candidates),
        "segment": body.get("segment"),
        "recommendation": body.get("recommendation"),
    })


if __name__ == "__main__":
    app.run(debug=True, port=5001)
