import os
import re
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

from features import bp as features_bp  # noqa: E402  (MVP features: verification, postings, chat, reviews)
app.register_blueprint(features_bp)

# What a producer might type -> (tree role, optional exact directory position).
# Matching ignores case, punctuation and extra spaces.
ROLE_ALIASES = {
    "dp": ("DP", None), "director of photography": ("DP", None), "cinematographer": ("DP", None),
    "ad": ("AD", None), "1st ad": ("AD", None), "first ad": ("AD", None),
    "assistant director": ("AD", None), "1st assistant director": ("AD", None),
    "first assistant director": ("AD", None),
    "2nd ad": ("AD", "pos_2nd_assistant_director"), "second ad": ("AD", "pos_2nd_assistant_director"),
    "2nd assistant director": ("AD", "pos_2nd_assistant_director"),
    "ac": ("Camera_AC", None), "1st ac": ("Camera_AC", "pos_1st_camera_assistant"),
    "2nd ac": ("Camera_AC", "pos_2nd_camera_assistant"), "camera assistant": ("Camera_AC", None),
    "assistant camera": ("Camera_AC", None), "focus puller": ("Camera_AC", "pos_1st_camera_assistant"),
    "colorist": ("Post_Color", None), "color": ("Post_Color", None), "color grading": ("Post_Color", None),
    "vfx": ("Post_Color", None),
    "art": ("Art_Dept", None), "art department": ("Art_Dept", None), "art director": ("Art_Dept", "pos_art_director"),
    "art assistant": ("Art_Dept", "pos_art_assistant"), "production designer": ("Art_Dept", "pos_production_designer"),
    "set designer": ("Art_Dept", None),
    "bts": ("BTS_Photo", None), "bts photographer": ("BTS_Photo", None), "set photographer": ("BTS_Photo", None),
    "stills photographer": ("BTS_Photo", None), "photographer": ("BTS_Photo", None),
    "grip": ("Grip_Electric", "pos_grip"), "key grip": ("Grip_Electric", "pos_key_grip"),
    "gaffer": ("Grip_Electric", "pos_gaffer"), "electric": ("Grip_Electric", None),
    "grip and electric": ("Grip_Electric", None), "g and e": ("Grip_Electric", None), "lighting": ("Grip_Electric", None),
    "sound": ("Production_Sound", None), "production sound": ("Production_Sound", None),
    "sound mixer": ("Production_Sound", None), "boom": ("Production_Sound", None),
    "boom op": ("Production_Sound", None), "boom operator": ("Production_Sound", None),
    "post sound": ("Post_Audio_Music", None), "sound designer": ("Post_Audio_Music", None),
    "sound design": ("Post_Audio_Music", None), "composer": ("Post_Audio_Music", "pos_music_composer"),
    "music": ("Post_Audio_Music", "pos_music_composer"), "post audio": ("Post_Audio_Music", None),
    "driver": ("Driver", None), "van driver": ("Driver", None), "truck driver": ("Driver", None),
    "hair": ("Hair_Makeup", None), "makeup": ("Hair_Makeup", None), "make up": ("Hair_Makeup", None),
    "hair and makeup": ("Hair_Makeup", None), "hmu": ("Hair_Makeup", None), "mua": ("Hair_Makeup", None),
    "makeup artist": ("Hair_Makeup", None), "wardrobe": ("Hair_Makeup", None),
    "upm": ("UPM", None), "unit production manager": ("UPM", None), "line producer": ("UPM", None),
    "production manager": ("UPM", None),
    # Camera department short forms
    "1st camera assistant": ("Camera_AC", "pos_1st_camera_assistant"),
    "2nd camera assistant": ("Camera_AC", "pos_2nd_camera_assistant"),
    "loader": ("Camera_AC", "pos_2nd_camera_assistant"), "clapper loader": ("Camera_AC", "pos_2nd_camera_assistant"),
    "dit": ("Camera_AC", None), "camera": ("Camera_AC", None), "camera dept": ("Camera_AC", None),
    "camera op": ("DP", None), "camera operator": ("DP", None), "cam op": ("DP", None),
    "best boy": ("Grip_Electric", None), "best boy electric": ("Grip_Electric", None),
    "best boy grip": ("Grip_Electric", "pos_grip"), "swing": ("Grip_Electric", None),
    "electrician": ("Grip_Electric", None), "g e": ("Grip_Electric", None), "ge": ("Grip_Electric", None),
    "sound recordist": ("Production_Sound", None), "mixer": ("Production_Sound", None),
    "sound op": ("Production_Sound", None),
    "props": ("Art_Dept", None), "prop master": ("Art_Dept", None), "set dresser": ("Art_Dept", None),
    "costume": ("Hair_Makeup", None), "costumes": ("Hair_Makeup", None), "costume designer": ("Hair_Makeup", None),
    "hmuw": ("Hair_Makeup", None), "hmw": ("Hair_Makeup", None), "stylist": ("Hair_Makeup", None),
    "vfx artist": ("Post_Color", None), "colourist": ("Post_Color", None),
    # Directory roles the survey never hired for. The tree needs one of its 12 surveyed roles,
    # so each borrows the closest one (same department and skill level) and the crew list
    # is narrowed to the exact directory column.
    "pa": ("AD", "pos_production_assistant"), "production assistant": ("AD", "pos_production_assistant"),
    "set pa": ("AD", "pos_production_assistant"), "key pa": ("AD", "pos_production_assistant"),
    "office pa": ("AD", "pos_production_assistant"), "runner": ("AD", "pos_production_assistant"),
    "script supervisor": ("AD", "pos_script_supervisor"), "script sup": ("AD", "pos_script_supervisor"),
    "scripty": ("AD", "pos_script_supervisor"), "continuity": ("AD", "pos_script_supervisor"),
    "sustainability coordinator": ("AD", "pos_sustainability_coordinator"),
    "sustainability": ("AD", "pos_sustainability_coordinator"),
    "producer": ("UPM", "pos_producer"), "casting": ("UPM", "pos_casting_director"),
    "casting director": ("UPM", "pos_casting_director"),
    "editor": ("Post_Color", "pos_editor"), "edit": ("Post_Color", "pos_editor"), "editing": ("Post_Color", "pos_editor"),
    "assistant editor": ("Post_Color", "pos_editor"), "film editor": ("Post_Color", "pos_editor"),
    "animation": ("Post_Color", "pos_animation"), "animator": ("Post_Color", "pos_animation"),
}
ROLE_SUGGESTIONS = [
    "Director of Photography", "1st AD", "2nd AD", "1st AC", "2nd AC", "Gaffer", "Key Grip", "Grip",
    "Production Sound", "Boom Operator", "Art Director", "Art Assistant", "Production Designer",
    "Hair and Makeup", "Colorist", "Sound Designer", "Composer", "BTS Photographer", "Driver",
    "UPM", "Line Producer", "Production Assistant (PA)", "Script Supervisor", "Editor", "Producer",
    "Casting Director", "Animator",
]


# The 18 project types from the survey ("What was this project for?") -> value the tree uses.
# The tree only distinguishes Advanced Production Workshop (Senior_Workshop); every other
# class project behaves the same in the tree. "Independent" = not a class project, so the
# Tisch safety-training rule does not apply.
PROJECT_OPTIONS = [
    ("Frame & Sequence [Freshmen]", "Freshman_Course"),
    ("First Person Narrative [Freshmen]", "Freshman_Course"),
    ("Sound Image [Freshmen]", "Freshman_Course"),
    ("Sight & Sound: Filmmaking [Sophomore]", "Sophomore_SightSound"),
    ("Sight & Sound: Documentary [Sophomore]", "Sophomore_SightSound"),
    ("Sight & Sound: Studio [Sophomore]", "Sophomore_SightSound"),
    ("Intermediate Narrative Production [Junior]", "Junior_Intermediate"),
    ("Intermediate Documentary Production [Junior]", "Junior_Intermediate"),
    ("Intermediate Experimental Workshop I [Junior]", "Junior_Intermediate"),
    ("TV Bootcamp / Intermediate TV Production [Junior]", "Junior_Intermediate"),
    ("Short Form Commercials [Junior]", "Junior_Intermediate"),
    ("Narrative Workshop (Semester) [Senior]", "Senior_Narrative"),
    ("Advanced Production Workshop (Year-long) [Senior]", "Senior_Workshop"),
    ("Advanced Documentary Production Workshop [Senior]", "Senior_Documentary"),
    ("Advanced Experimental Workshop Film [Senior]", "Senior_Experimental"),
    ("Advanced TV Production Workshop [Senior]", "Senior_TV"),
    ("Independent Student Short Film", "Independent"),
    ("Music Video / Micro-budget Commercial", "Independent"),
]
PROJECT_SUGGESTIONS = [label for label, _ in PROJECT_OPTIONS]

# Short forms people type. Full survey labels (with or without the [Year] part) also match.
PROJECT_ALIASES = {
    "frame and sequence": "Freshman_Course", "f and s": "Freshman_Course",
    "first person narrative": "Freshman_Course", "fpn": "Freshman_Course",
    "sound image": "Freshman_Course", "freshman": "Freshman_Course", "freshmen": "Freshman_Course",
    "sight and sound": "Sophomore_SightSound", "s and s": "Sophomore_SightSound",
    "sophomore": "Sophomore_SightSound",
    "intermediate": "Junior_Intermediate", "intermediate narrative": "Junior_Intermediate",
    "intermediate documentary": "Junior_Intermediate", "intermediate experimental": "Junior_Intermediate",
    "tv bootcamp": "Junior_Intermediate", "intermediate tv": "Junior_Intermediate",
    "short form commercials": "Junior_Intermediate", "commercials": "Junior_Intermediate",
    "junior": "Junior_Intermediate",
    "narrative workshop": "Senior_Narrative",
    "advanced production workshop": "Senior_Workshop", "apw": "Senior_Workshop",
    "advanced production": "Senior_Workshop", "thesis": "Senior_Workshop", "senior thesis": "Senior_Workshop",
    "senior": "Senior_Workshop", "advanced": "Senior_Workshop",
    "advanced documentary": "Senior_Documentary", "advanced doc": "Senior_Documentary",
    "advanced experimental": "Senior_Experimental", "experimental workshop": "Senior_Experimental",
    "advanced tv": "Senior_TV", "advanced tv production": "Senior_TV",
    "independent": "Independent", "indie": "Independent", "personal": "Independent",
    "personal project": "Independent", "student film": "Independent", "independent short": "Independent",
    "passion project": "Independent", "music video": "Independent", "mv": "Independent",
    "micro budget commercial": "Independent", "micro budget": "Independent",
}


def _norm(text):
    key = re.sub(r"[^a-z0-9 ]", " ", (text or "").lower().replace("&", " and "))
    return re.sub(r"\s+", " ", key).strip()


def resolve_project(text):
    """Typed project -> tree Project_Type, or None if we don't recognise it."""
    typed = _norm(text)
    no_tags = _norm(re.sub(r"[\[(].*?[\])]", " ", text or ""))  # drop "[Junior]", "(Semester)"
    for label, value in PROJECT_OPTIONS:
        full, short = _norm(label), _norm(re.sub(r"[\[(].*?[\])]", " ", label))
        if typed in (full, short) or no_tags == short:
            return value
    for key in (typed, no_tags, re.sub(r" (film|project|shoot|class|course|short)$", "", no_tags)):
        if key in PROJECT_ALIASES:
            return PROJECT_ALIASES[key]
    return None


def resolve_role(text):
    """Typed role -> (Role_Hired, Position) or (None, None) if we don't recognise it."""
    key = re.sub(r"[^a-z0-9 ]", " ", (text or "").lower().replace("&", " and "))
    key = re.sub(r"\s+", " ", key).strip()
    key = re.sub(r"\b(first)\b", "1st", key) if key not in ROLE_ALIASES else key
    key = re.sub(r"\b(second)\b", "2nd", key) if key not in ROLE_ALIASES else key
    if key in ROLE_ALIASES:
        return ROLE_ALIASES[key]
    if key.endswith("s") and key[:-1] in ROLE_ALIASES:  # plurals, e.g. "grips"
        return ROLE_ALIASES[key[:-1]]
    # "Production Assistant (PA)" or "need a gaffer": use the longest known role inside the text.
    words = f" {key} "
    for alias in sorted(ROLE_ALIASES, key=len, reverse=True):
        if len(alias) > 2 and f" {alias} " in words:
            return ROLE_ALIASES[alias]
    return None, None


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
    return jsonify({"role_suggestions": ROLE_SUGGESTIONS, "project_suggestions": PROJECT_SUGGESTIONS})


@app.route("/api/stats")
def stats():
    """Landing page numbers: directory size and the most-wanted roles."""
    crew = load_crew()
    counts = {}
    for person in crew:
        for key in person:
            if key.startswith("pos_") and key != "pos_open_to_anything":
                counts[key] = counts.get(key, 0) + 1
    top = sorted(counts.items(), key=lambda kv: -kv[1])[:9]
    return jsonify({
        "people": len(crew),
        "safety_trained": sum(1 for c in crew if c["safety_status"] == "Completed"),
        "with_portfolio": sum(1 for c in crew if c["portfolio_seen"]),
        "roles": [{"role": k[4:].replace("_", " "), "people": v} for k, v in top],
    })


@app.route("/api/crew/<crew_id>")
def crew_detail(crew_id):
    person = next((c for c in load_crew() if c["crew_id"] == crew_id), None)
    if not person:
        return jsonify({"error": "Not found"}), 404
    person["positions"] = [k[4:].replace("_", " ") for k in person if k.startswith("pos_")]
    return jsonify(person)


@app.route("/api/predict", methods=["POST"])
def predict():
    """v2 (same endpoint as v1): posted role -> difficulty tier -> recommended crew."""
    body = request.get_json(force=True) or {}
    role_hired, position = resolve_role(body.get("Role_Text"))
    role = {
        "Role_Hired": role_hired,
        "Position": position,
        "Project_Type": resolve_project(body.get("Project_Text")),
        "Daily_Hours": body.get("Daily_Hours"),
        "Crew_Size": body.get("Crew_Size"),
    }
    if role["Role_Hired"] not in ROLE_TO_POSITIONS:
        return jsonify({
            "error": f"We don't recognise \"{body.get('Role_Text', '')}\" yet. Pick the closest role from the suggestions.",
            "suggestions": ROLE_SUGGESTIONS,
        }), 400
    if role["Project_Type"] is None:
        return jsonify({
            "error": f"We don't recognise the project \"{body.get('Project_Text', '')}\" yet. Pick the closest one from the suggestions.",
            "suggestions": PROJECT_SUGGESTIONS,
        }), 400
    try:
        role["Daily_Hours"] = float(role["Daily_Hours"])
        role["Crew_Size"] = float(role["Crew_Size"])
    except (TypeError, ValueError):
        return jsonify({"error": "Daily_Hours and Crew_Size must be numbers"}), 400

    result = recommend_crew(role, load_crew())
    result["matched_role"] = {"Role_Hired": role_hired, "Position": position,
                              "Project_Type": role["Project_Type"]}
    return jsonify(result)


if __name__ == "__main__":
    app.run(debug=True, port=5001)
