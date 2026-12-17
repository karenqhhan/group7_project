import os
import re
import sys

import psycopg2
import psycopg2.extras
from flask import Flask, request, jsonify, send_from_directory
from dotenv import load_dotenv

load_dotenv()

# Fitted OLS ranker (no fitting code here): model/algorithm.py.
# Stage 1 writes eligible_candidates. Stage 2 scores that table:
# Score = 7.5095 + 1.5415 * portfolio_seen + 0.8298 * prior_set_experience.
# Source: github.com/ae3033-ship-it/group7_v2_model
MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "model")
sys.path.insert(0, MODEL_DIR)
from algorithm import ROLE_TO_POSITIONS, current_year_in_school, rank_post  # noqa: E402

# The React build (frontend/dist) is served as static files from the site root.
FRONTEND_DIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), "frontend", "dist")
app = Flask(__name__, static_folder=FRONTEND_DIST, static_url_path="")

from features import bp as features_bp  # noqa: E402  (MVP features: verification, postings, chat, reviews)
app.register_blueprint(features_bp)

# What a producer might type -> (role label, optional exact directory position).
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
    "hair": ("Hair_Makeup", "pos_hair_makeup"), "makeup": ("Hair_Makeup", "pos_hair_makeup"), "make up": ("Hair_Makeup", "pos_hair_makeup"),
    "hair and makeup": ("Hair_Makeup", "pos_hair_makeup"), "hmu": ("Hair_Makeup", "pos_hair_makeup"), "mua": ("Hair_Makeup", "pos_hair_makeup"),
    "makeup artist": ("Hair_Makeup", "pos_hair_makeup"), "wardrobe": ("Hair_Makeup", "pos_costume_wardrobe"),
    "costume designer wardrobe": ("Hair_Makeup", "pos_costume_wardrobe"), "costume designer and wardrobe": ("Hair_Makeup", "pos_costume_wardrobe"),
    "hair makeup wardrobe": ("Hair_Makeup", None), "hair and makeup and wardrobe": ("Hair_Makeup", None),
    "upm": ("UPM", None), "unit production manager": ("UPM", None), "line producer": ("UPM", None),
    "production manager": ("UPM", None),
    # Camera department short forms
    "1st camera assistant": ("Camera_AC", "pos_1st_camera_assistant"),
    "1st assistant camera": ("Camera_AC", "pos_1st_camera_assistant"),
    "2nd assistant camera": ("Camera_AC", "pos_2nd_camera_assistant"),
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
    "costume": ("Hair_Makeup", "pos_costume_wardrobe"), "costumes": ("Hair_Makeup", "pos_costume_wardrobe"), "costume designer": ("Hair_Makeup", "pos_costume_wardrobe"),
    "hmuw": ("Hair_Makeup", None), "hmw": ("Hair_Makeup", None), "stylist": ("Hair_Makeup", "pos_costume_wardrobe"),
    "vfx artist": ("Post_Color", None), "colourist": ("Post_Color", None),
    # Directory roles the survey never hired for. Each borrows the closest surveyed
    # role label (same department) and the crew list is narrowed to the exact column.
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
    "UPM", "Line Producer", "Production Assistant", "Script Supervisor", "Editor", "Producer",
    "Casting Director", "Animator",
]


# The 18 project types from the survey ("What was this project for?") -> Project_Type.
# "Independent" is not a class project, so the Tisch safety-training rule does not apply.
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
def project_display(label):
    """Name shown in CrewCall: the class name without the "[Senior]"-style year tag."""
    return re.sub(r"\s*\[.*?\]", "", label).strip()


PROJECT_SUGGESTIONS = [project_display(label) for label, _ in PROJECT_OPTIONS]

# Short forms that point to exactly ONE survey project. Vague words like "Intermediate",
# "Senior" or "Advanced" fit several projects, so they get a "which one?" list instead.
PROJECT_ALIASES = {
    "frame and sequence": "Frame & Sequence [Freshmen]", "f and s": "Frame & Sequence [Freshmen]",
    "fpn": "First Person Narrative [Freshmen]",
    "sight and sound filmmaking": "Sight & Sound: Filmmaking [Sophomore]",
    "sight and sound doc": "Sight & Sound: Documentary [Sophomore]",
    "sight and sound studio": "Sight & Sound: Studio [Sophomore]",
    "intermediate narrative": "Intermediate Narrative Production [Junior]",
    "intermediate documentary": "Intermediate Documentary Production [Junior]",
    "intermediate doc": "Intermediate Documentary Production [Junior]",
    "intermediate experimental": "Intermediate Experimental Workshop I [Junior]",
    "tv bootcamp": "TV Bootcamp / Intermediate TV Production [Junior]",
    "intermediate tv": "TV Bootcamp / Intermediate TV Production [Junior]",
    "commercials": "Short Form Commercials [Junior]", "short form commercials": "Short Form Commercials [Junior]",
    "narrative workshop": "Narrative Workshop (Semester) [Senior]",
    "apw": "Advanced Production Workshop (Year-long) [Senior]",
    "advanced production workshop": "Advanced Production Workshop (Year-long) [Senior]",
    "advanced documentary": "Advanced Documentary Production Workshop [Senior]",
    "advanced doc": "Advanced Documentary Production Workshop [Senior]",
    "advanced experimental": "Advanced Experimental Workshop Film [Senior]",
    "advanced tv": "Advanced TV Production Workshop [Senior]",
    "independent": "Independent Student Short Film", "indie": "Independent Student Short Film",
    "independent short": "Independent Student Short Film", "personal project": "Independent Student Short Film",
    "passion project": "Independent Student Short Film",
    "music video": "Music Video / Micro-budget Commercial", "mv": "Music Video / Micro-budget Commercial",
    "micro budget commercial": "Music Video / Micro-budget Commercial",
}
_PROJECT_TYPE = dict(PROJECT_OPTIONS)


def _norm(text):
    key = re.sub(r"[^a-z0-9 ]", " ", (text or "").lower().replace("&", " and ").replace("-", " "))
    return re.sub(r"\s+", " ", key).strip()


def _strip_tags(text):
    return re.sub(r"[\[(].*?[\])]", " ", text or "")  # drop "[Junior]", "(Semester)"


def resolve_project(text):
    """Typed project -> (survey label, Project_Type), or (None, [possible labels])."""
    typed, no_tags = _norm(text), _norm(_strip_tags(text))
    for label, value in PROJECT_OPTIONS:
        if typed in (_norm(label), _norm(_strip_tags(label))) or no_tags == _norm(_strip_tags(label)):
            return label, value
    for key in (typed, no_tags, re.sub(r" (film|project|shoot|class|course|short|production)$", "", no_tags)):
        if key in PROJECT_ALIASES:
            label = PROJECT_ALIASES[key]
            return label, _PROJECT_TYPE[label]
    # Vague text: list every survey project whose name contains all the typed words.
    words = typed.split()
    matches = [label for label, _ in PROJECT_OPTIONS if words and all(w in _norm(label).split() for w in words)]
    if len(matches) == 1:
        return matches[0], _PROJECT_TYPE[matches[0]]
    return None, matches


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
    """Crew directory rows as dicts with pos_* flags, for stats and profile cards."""
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute(
        "SELECT crew_id, first_name, last_name, year_in_school, grad_year, safety_status,"
        " portfolio_seen, prior_set_experience, positions FROM crew_directory;"
    )
    rows = cur.fetchall()
    cur.close()
    conn.close()
    crew = []
    for crew_id, first, last, year, grad_year, safety, portfolio, experience, positions in rows:
        person = {
            "crew_id": crew_id,
            "name": f"{first} {last}",
            "year_in_school": current_year_in_school(grad_year, year),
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
    if crew_id.startswith("U"):
        conn = get_db_connection()
        cur = conn.cursor()
        cur.execute("SELECT email FROM crew_directory WHERE crew_id = %s", (crew_id,))
        row = cur.fetchone()
        cur.close()
        conn.close()
        person["email"] = row[0] if row else None
    return jsonify(person)


@app.route("/api/predict", methods=["POST"])
def predict():
    """Posted role -> eligible crew, scored by the fitted regression, top 10."""
    body = request.get_json(force=True) or {}
    role_hired, position = resolve_role(body.get("Role_Text"))
    project_label, project_type = resolve_project(body.get("Project_Text"))
    role = {
        "Role_Hired": role_hired,
        "Position": position,
        "Project_Type": None,
        "Daily_Hours": body.get("Daily_Hours"),
        "Crew_Size": body.get("Crew_Size"),
    }
    if role["Role_Hired"] not in ROLE_TO_POSITIONS:
        return jsonify({
            "error": f"We don't recognise \"{body.get('Role_Text', '')}\" yet. Pick the closest role from the suggestions.",
            "field": "Role_Text", "suggestions": ROLE_SUGGESTIONS,
        }), 400
    if project_label is None:
        typed = (body.get("Project_Text") or "").strip()
        if project_type:  # several survey projects fit
            return jsonify({
                "error": f"\"{typed}\" fits more than one project. Which one is it?",
                "field": "Project_Text", "suggestions": [project_display(m) for m in project_type],
            }), 400
        return jsonify({
            "error": f"We don't recognise the project \"{typed}\". Pick one of the survey project types.",
            "field": "Project_Text", "suggestions": PROJECT_SUGGESTIONS,
        }), 400
    role["Project_Type"] = project_type
    try:
        role["Daily_Hours"] = float(role["Daily_Hours"])
        role["Crew_Size"] = float(role["Crew_Size"])
    except (TypeError, ValueError):
        return jsonify({"error": "Daily_Hours and Crew_Size must be numbers"}), 400

    post = {
        "Role_Hired": role_hired,
        "Role_Text": body.get("Role_Text") or "",
        "Position": position,
        "Project_Type": role["Project_Type"],
        "Project_Text": body.get("Project_Text") or "",
        "Shoot_Days": body.get("Shoot_Days", body.get("Days")),
        "Daily_Hours": role["Daily_Hours"],
        "Pay_Per_Day": body.get("Pay_Per_Day"),
        "location": body.get("location"),
        "Needs_License": bool(body.get("Needs_License")),
        "Total_Hours": body.get("Total_Hours"),
        "Crew_Size": role["Crew_Size"],
        "start_date": body.get("start_date"),
        "end_date": body.get("end_date"),
    }
    try:
        conn = get_db_connection()
    except psycopg2.Error as exc:
        return jsonify({"error": str(exc).strip()}), 500
    try:
        result = attach_members(conn, rank_post(conn, post))
        conn.commit()
    except psycopg2.Error as exc:
        conn.rollback()
        return jsonify({"error": str(exc).strip()}), 500
    finally:
        conn.close()
    result["matched_role"] = {"Role_Hired": role_hired, "Position": position,
                              "Project_Type": role["Project_Type"], "Project_Label": project_display(project_label)}
    return jsonify(result)



def attach_members(conn, result):
    """CrewCall members (crew_id U...) can be messaged and sent role requests: give the top 10's members
    their email, and list every eligible member (so a producer can reach members outside the top 10 too)."""
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cur.execute(
        f"""SELECT e.crew_id, e.name, e.predicted_score, d.email, d.grad_year, p.photo
            FROM {result["filtered_table_name"]} e JOIN crew_directory d USING (crew_id)
            LEFT JOIN crew_profiles p ON p.email = d.email
            WHERE e.crew_id LIKE 'U%%' AND d.email IS NOT NULL
            ORDER BY e.predicted_score DESC, e.name LIMIT 25""")
    members = cur.fetchall()
    cur.close()
    emails = {m["crew_id"]: m["email"] for m in members}
    photos = {m["crew_id"]: m["photo"] for m in members}
    top_ids = set()
    for c in result["recommended_crew"]:
        c["email"] = emails.get(c["crew_id"])   # app members open their CrewCall profile
        c["photo"] = photos.get(c["crew_id"])   # and show their profile photo
        top_ids.add(c["crew_id"])
        if c.get("grad_year") is not None:
            c["grad_year"] = int(c["grad_year"])
    result["members_eligible"] = [
        {"crew_id": m["crew_id"], "name": m["name"], "email": m["email"], "photo": m["photo"],
         "grad_year": int(m["grad_year"]) if m["grad_year"] is not None else None,
         "predicted_score": float(m["predicted_score"])}
        for m in members if m["crew_id"] not in top_ids]
    return result

@app.route("/api/postings/<int:pid>/suggested")
def suggested_crew(pid):
    """The model's top 10 for a posting that's already up (shown on the poster's posting page)."""
    conn = get_db_connection()
    try:
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute("SELECT * FROM postings WHERE id = %s", (pid,))
        p = cur.fetchone()
        if not p:
            return jsonify({"error": "No such posting"}), 404
        role_hired, position = resolve_role(p["role_text"])
        _, project_type = resolve_project(p.get("project_text") or "")
        post = {"Role_Hired": role_hired, "Role_Text": p["role_text"] or "", "Position": position,
                "Project_Type": project_type if isinstance(project_type, str) else None,
                "Project_Text": p.get("project_text") or "", "Shoot_Days": p.get("days"),
                "Daily_Hours": p.get("hours_per_day"), "Pay_Per_Day": p.get("pay_per_day"),
                "location": p.get("location"), "Needs_License": p.get("needs_license"), "Crew_Size": p.get("crew_size"),
                "start_date": p["start_date"].isoformat() if p.get("start_date") else None,
                "end_date": p["end_date"].isoformat() if p.get("end_date") else None}
        if role_hired not in ROLE_TO_POSITIONS:
            return jsonify({"eligible_count": 0, "recommended_crew": []})
        result = attach_members(conn, rank_post(conn, post))
        conn.commit()
        return jsonify({"eligible_count": result["eligible_count"], "recommended_crew": result["recommended_crew"],
                        "members_eligible": result["members_eligible"],
                        "safety_filter_applied": result["safety_filter_applied"]})
    except psycopg2.Error as exc:
        conn.rollback()
        return jsonify({"error": str(exc).strip()}), 500
    finally:
        conn.close()


# Postings typed before role/project matching existed ("dp", "[Senior]") are shown with clean names.
import features  # noqa: E402
features.display_role = lambda text: display_role(text)
features.display_project = lambda text: display_project(text)


def role_tokens(text):
    """Typed role -> the crew_directory position tokens a post for that role filters on."""
    key = (text or "").strip().lower()
    if key == "open to anything":
        return ["pos_open_to_anything"]
    if key == "other creative":
        return ["pos_other_creative"]
    from algorithm import _named_positions  # noqa: E402  (just the role's own positions)
    role_hired, position = resolve_role(text)
    if role_hired == "Driver":
        return ["pos_driver"]   # Driver posts also take PAs; a driver isn't signing up for PA work
    if position in ("pos_hair_makeup", "pos_costume_wardrobe"):
        return [position]       # posts for either also take the survey's combined hair/makeup/wardrobe column
    if role_hired:
        return _named_positions({"Role_Hired": role_hired, "Position": position})
    return similar_role_tokens(text)


# "Other (write your own)": match by shared words, e.g. "assistant positions" -> PA, AD,
# 1st/2nd AC, Art Assistant. Generic words ("positions", "work", "any") don't count.
_STOP_WORDS = {"position", "positions", "role", "roles", "job", "jobs", "work", "any", "anything", "other", "and",
               "or", "the", "a", "an", "on", "of", "in", "for", "set", "crew", "dept", "department", "stuff", "related",
               "type", "types", "kind", "things", "etc", "like", "maybe", "also", "i", "im", "want", "to", "be"}


def _words(text):
    out = set()
    for w in re.findall(r"[a-z0-9]+", (text or "").lower().replace("&", " and ")):
        if w in _STOP_WORDS or len(w) < 2:
            continue
        out.add(w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") else w)
    return out


_FUZZY_SKIP = {"pos_sustainability_coordinator", "pos_casting_director", "pos_animation"}   # not in the picker


def _close(a, b):
    """Same word, or one starts the other (design/designer, edit/editing, color/colorist)."""
    return a == b or (min(len(a), len(b)) >= 4 and (a.startswith(b) or b.startswith(a)))


def similar_role_tokens(text):
    from algorithm import _named_positions  # noqa: E402
    wanted = _words(text)
    tokens = []
    if not wanted:
        return tokens
    for alias, (role_hired, position) in ROLE_ALIASES.items():
        if len(alias) > 2 and any(_close(w, a) for w in wanted for a in _words(alias)):
            for t in _named_positions({"Role_Hired": role_hired, "Position": position}):
                if t not in tokens and t not in _FUZZY_SKIP:
                    tokens.append(t)
    return tokens


TOKEN_LABELS = {
    "pos_production_assistant": "Production Assistant", "pos_assistant_director": "Assistant Director",
    "pos_2nd_assistant_director": "2nd Assistant Director", "pos_script_supervisor": "Script Supervisor",
    "pos_1st_camera_assistant": "1st Camera Assistant", "pos_2nd_camera_assistant": "2nd Camera Assistant",
    "pos_director_of_photography": "Director of Photography", "pos_photo_bts": "BTS Photo",
    "pos_gaffer": "Gaffer", "pos_key_grip": "Key Grip", "pos_grip": "Grip", "pos_art_assistant": "Art Assistant",
    "pos_art_director": "Art Director", "pos_production_designer": "Production Designer",
    "pos_hair_makeup_wardrobe": "Hair / Makeup / Wardrobe", "pos_hair_makeup": "Hair and Makeup",
    "pos_costume_wardrobe": "Costume Designer", "pos_sound": "Sound", "pos_music_composer": "Music Composer",
    "pos_editor": "Editor", "pos_vfx_colorist": "VFX / Colorist", "pos_producer": "Producer",
    "pos_upm_line_producer": "UPM / Line Producer", "pos_driver": "Driver",
    "pos_casting_director": "Casting Director", "pos_animation": "Animation",
    "pos_sustainability_coordinator": "Sustainability Coordinator",
}


@app.route("/api/role-match")
def role_match():
    """What a typed role counts as, so the profile can show it under the Other box."""
    return jsonify({"roles": [TOKEN_LABELS.get(t, t) for t in role_tokens(request.args.get("text", ""))]})


features.role_tokens = role_tokens


def display_role(text):
    t = (text or "").strip()
    nice = {s.lower(): s for s in ROLE_SUGGESTIONS + list(ROLE_DISPLAY_EXTRA)}
    key = _norm(t)
    if t.lower() in nice:
        return nice[t.lower()]
    if key in ROLE_SHORT_DISPLAY:
        return ROLE_SHORT_DISPLAY[key]
    stripped = re.sub(r"\s*\(.*?\)", "", t).strip()   # "Production Assistant (PA)"
    if stripped.lower() in nice:
        return nice[stripped.lower()]
    return " ".join(w if w.isupper() else w[:1].upper() + w[1:] for w in t.split())


def display_project(text):
    label, _ = resolve_project(text)
    return project_display(label) if label else re.sub(r"\s*\[.*?\]", "", text or "").strip()


ROLE_DISPLAY_EXTRA = ["Production Assistant", "Director of Photography", "Assistant Director", "Boom Operator",
                      "Script Supervisor", "Hair & Makeup", "Production Designer", "Art Assistant", "Key Grip"]
ROLE_SHORT_DISPLAY = {"dp": "Director of Photography", "pa": "Production Assistant", "ad": "Assistant Director",
                      "1st ad": "1st AD", "2nd ad": "2nd AD", "ac": "Camera Assistant", "1st ac": "1st AC", "2nd ac": "2nd AC",
                      "hmu": "Hair & Makeup", "bts": "BTS Photographer", "upm": "UPM", "boom op": "Boom Operator",
                      "script sup": "Script Supervisor", "dit": "DIT"}


if __name__ == "__main__":
    app.run(debug=True, port=5001)
