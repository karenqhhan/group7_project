"""MVP features around the v2 model (Flask blueprint).

Roadmap features (Feature Identification deck), in build order:
  1 Student email verification     4 Required hours and rates      7 Project chat box
  2 Project verification          5 Personalized discovery feed   8 Skill endorsements and reviews
  3 Crew profiles (interests/skills) 6 Crew-call screening
Feature 5 is the v2 model itself (/api/predict in app.py). Verification is a demo stand-in
(a code shown on screen instead of an email), and screening uses keyword rules, not an LLM.
Tables are created on first use (features_schema.sql).
"""
import json
from datetime import date
import os
import random
import re

import psycopg2
from flask import Blueprint, jsonify, request

bp = Blueprint("features", __name__)
SCHEMA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "features_schema.sql")
_ready = False

display_role = lambda text: text        # replaced by app.py with the clean-name versions
display_project = lambda text: text
role_tokens = lambda text: []           # replaced by app.py: typed role -> crew_directory pos_* tokens



def db():
    global _ready
    conn = psycopg2.connect(os.getenv("DATABASE_URL"))
    if not _ready:
        with conn, conn.cursor() as cur, open(SCHEMA) as f:
            cur.execute(f.read())
            seed_sample_calls(cur)
        _ready = True
        try:
            sync_all_profiles(conn)   # backfill: every saved profile is in the ranker's directory
        except psycopg2.Error:
            conn.rollback()
    return conn


# Sample crew calls so Discover isn't empty for testers. Posters are made-up demo accounts
# (sample.*@nyu.edu); they show a "Sample" tag in the app. Added once, only if missing.
SAMPLE_POSTERS = [
    ("sample.ava@nyu.edu", "Ava Martinez", "Paper Moons", "Narrative Workshop (Semester)"),
    ("sample.jules@nyu.edu", "Jules Okafor", "Tidewater", "Advanced Production Workshop (Year-long)"),
    ("sample.priya@nyu.edu", "Priya Nair", "Static Bloom", "Sight & Sound: Filmmaking"),
    ("sample.leo@nyu.edu", "Leo Brandt", "Low Tide (music video)", "Music Video / Micro-budget Commercial"),
]
SAMPLE_CALLS = [
    # poster, role, director, logline, start, end, location, hours, crew, pay, details
    (0, "Production Assistant", "Ava Martinez", "Two sisters run a failing laundromat through one long night in Queens.",
     "2027-02-20", "2027-02-22", "Queens, NY, USA", 11, 12, 0, "Meals provided. Counts toward required PA hours."),
    (0, "Gaffer", "Ava Martinez", "Two sisters run a failing laundromat through one long night in Queens.",
     "2027-02-20", "2027-02-22", "Queens, NY, USA", 11, 12, 75, "Night interiors, practical-heavy look. Own kit a plus."),
    (0, "Boom Operator", "Ava Martinez", "Two sisters run a failing laundromat through one long night in Queens.",
     "2027-02-20", "2027-02-22", "Queens, NY, USA", 11, 12, 50, "Lots of overlapping dialogue."),
    (1, "Director of Photography", "Sam Whitfield", "A lighthouse keeper's daughter decides whether to sell the island.",
     "2027-03-27", "2027-04-02", "Montauk, NY, USA", 12, 18, 150, "Thesis film. Travel and lodging covered."),
    (1, "Key Grip", "Sam Whitfield", "A lighthouse keeper's daughter decides whether to sell the island.",
     "2027-03-27", "2027-04-02", "Montauk, NY, USA", 12, 18, 100, "Dolly and car-mount days."),
    (1, "Hair & Makeup", "Sam Whitfield", "A lighthouse keeper's daughter decides whether to sell the island.",
     "2027-03-27", "2027-04-02", "Montauk, NY, USA", 12, 18, 120, "Period look, 1970s."),
    (2, "Production Assistant", "Priya Nair", "A kid builds a radio to talk to her grandmother in Kerala.",
     "2027-02-06", "2027-02-07", "Manhattan, NY, USA", 9, 6, 0, "Short days, easy first set. Snacks and credit."),
    (2, "Script Supervisor", "Priya Nair", "A kid builds a radio to talk to her grandmother in Kerala.",
     "2027-02-06", "2027-02-07", "Manhattan, NY, USA", 9, 6, 0, "Two-day shoot, lots of inserts."),
    (3, "Gaffer", "Leo Brandt", "Neon-soaked performance video for a Brooklyn synth band.",
     "2027-01-30", "2027-01-30", "Brooklyn, NY, USA", 10, 8, 120, "One day, RGB tubes provided."),
    (3, "Driver", "Leo Brandt", "Neon-soaked performance video for a Brooklyn synth band.",
     "2027-01-30", "2027-01-30", "Brooklyn, NY, USA", 10, 8, 80, "Cargo van, must have a clean license."),
]


def seed_sample_calls(cur):
    cur.execute("SELECT COUNT(*) FROM postings WHERE producer_email LIKE 'sample.%%'")
    if cur.fetchone()[0]:
        return
    for email, name, production, course in SAMPLE_POSTERS:
        cur.execute("INSERT INTO app_users (email, email_verified, producer_verified, production_name, course, "
                    "production_role, display_name, grad_year) VALUES (%s, TRUE, TRUE, %s, %s, 'Producer', %s, 2027) "
                    "ON CONFLICT (email) DO NOTHING", (email, production, course, name))
    for i, role, director, logline, start, end, location, hours, crew, pay, details in SAMPLE_CALLS:
        email, name, production, course = SAMPLE_POSTERS[i]
        days = (date.fromisoformat(end) - date.fromisoformat(start)).days + 1
        desc = f"Shooting {start[5:]} to {end[5:]} in {location}. {logline} {details}"
        cur.execute("""INSERT INTO postings (producer_email, role_text, project_text, hours_per_day, days, crew_size,
                         pay_per_day, required_hours, description, screening_status, screening_flags,
                         project_title, logline, director_name, production_role, start_date, end_date, location, details)
                       VALUES (%s,%s,%s,%s,%s,%s,%s,0,%s,'clear','',%s,%s,%s,'Producer',%s,%s,%s,%s)""",
                    (email, role, course, hours, days, crew, pay, desc,
                     production, logline, director, start, end, location, details))


def query(sql, args=(), one=False, write=False):
    conn = db()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(sql, args)
            if cur.description is None:
                return None
            cols = [c[0] for c in cur.description]
            rows = [dict(zip(cols, r)) for r in cur.fetchall()]
            return (rows[0] if rows else None) if one else rows
    finally:
        conn.close()


# ---------------- Ranker sync: app profiles -> crew_directory ----------------
# The ranker (model/algorithm.py) only reads crew_directory. Every member who saves a crew
# profile gets a row there (crew_id "U" + 8 hex), so new sign-ups are ranked and the
# feasibility filters (license, hours, days, pay, location) see their answers.
WEEKDAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
NYC_PLACES = ("New York", "NYC", "Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island")


def app_crew_id(email):
    import hashlib
    return "U" + hashlib.md5(email.encode()).hexdigest()[:8]


def clean_days(text):
    picked = {d.strip()[:3].title() for d in re.split(r"[;,\s]+", text or "") if d.strip()}
    return ";".join(d for d in WEEKDAYS if d in picked) or None


def split_places(text):
    return ";".join(p.strip() for p in re.split(r"[;,]+", text or "") if p.strip()) or None


def clean_locations(text):
    """For the ranker: 'NYC' (or New York) counts for every borough, since posts name the borough."""
    places = [p.strip() for p in re.split(r"[;,]+", text or "") if p.strip()]
    if any(p.lower() in ("nyc", "new york", "new york city") for p in places):
        places += [p for p in NYC_PLACES if p not in places]
    return ";".join(places) or None


def _directory_row(prof, user):
    name = (prof.get("display_name") or user.get("display_name") or "").strip() or prof["email"].split("@")[0]
    first, _, last = name.partition(" ")
    tokens = []
    for role in (prof.get("roles_wanted") or "").split(","):
        for t in role_tokens(role.strip()) if role.strip() else []:
            if t not in tokens:
                tokens.append(t)
    exps = json.loads(prof.get("experiences") or "[]") if isinstance(prof.get("experiences"), str) else (prof.get("experiences") or [])
    return {
        "crew_id": app_crew_id(prof["email"]), "first_name": first, "last_name": last, "email": prof["email"],
        "grad_year": user.get("grad_year") or None, "year_in_school": user.get("year_in_school"),
        "safety_status": prof.get("safety_status") or "Not completed",
        # "Has a portfolio or reel": the Reel link or the Portfolio / Website link counts
        "portfolio_seen": 1 if ((prof.get("portfolio_url") or "").strip() or (prof.get("contact_link") or "").strip()) else 0,
        "prior_set_experience": 1 if (exps or (prof.get("past_experience") or "").strip()) else 0,
        "positions": ";".join(tokens),
        "has_license": bool(prof.get("has_license")),
        "max_daily_hours": prof.get("max_daily_hours"),
        "available_days": prof.get("available_days") or None,
        "min_day_rate": prof.get("min_rate") if prof.get("min_rate") is not None else None,
        "work_locations": clean_locations(prof.get("work_locations")),
    }


def _upsert_directory(cur, row):
    cols = list(row)
    cur.execute(
        f"INSERT INTO crew_directory ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))}) "
        f"ON CONFLICT (crew_id) DO UPDATE SET " + ", ".join(f"{c} = EXCLUDED.{c}" for c in cols if c != "crew_id"),
        [row[c] for c in cols])


def sync_directory(email):
    """Copy one member's profile into crew_directory (called after every profile/account save)."""
    prof = query("SELECT * FROM crew_profiles WHERE email = %s", (email,), one=True)
    user = query("SELECT * FROM app_users WHERE email = %s", (email,), one=True) or {}
    if not prof or not query("SELECT to_regclass('public.crew_directory') AS t", one=True)["t"]:
        return
    conn = db()
    try:
        with conn, conn.cursor() as cur:
            _upsert_directory(cur, _directory_row(prof, user))
    finally:
        conn.close()


def sync_all_profiles(conn):
    with conn, conn.cursor() as cur:
        cur.execute("SELECT to_regclass('public.crew_directory')")
        if cur.fetchone()[0] is None:
            return
        cur.execute("SELECT c.*, u.grad_year AS u_grad_year, u.year_in_school AS u_year, u.display_name AS u_name "
                    "FROM crew_profiles c JOIN app_users u ON u.email = c.email")
        cols = [d[0] for d in cur.description]
        for r in cur.fetchall():
            prof = dict(zip(cols, r))
            user = {"grad_year": prof["u_grad_year"], "year_in_school": prof["u_year"], "display_name": prof["u_name"]}
            _upsert_directory(cur, _directory_row(prof, user))


# ---------------- 1. Student email verification ----------------
@bp.route("/api/verify/start", methods=["POST"])
def verify_start():
    email = (request.get_json(force=True) or {}).get("email", "").strip().lower()
    if not re.fullmatch(r"[a-z0-9._%+-]+@nyu\.edu", email):
        return jsonify({"error": "Use your @nyu.edu email."}), 400
    code = f"{random.randint(0, 999999):06d}"
    query("INSERT INTO app_users (email, code) VALUES (%s, %s) "
          "ON CONFLICT (email) DO UPDATE SET code = EXCLUDED.code", (email, code))
    # Demo stand-in: a real app would email this code. We return it so the demo works.
    return jsonify({"sent": True, "demo_code": code})


@bp.route("/api/verify/confirm", methods=["POST"])
def verify_confirm():
    body = request.get_json(force=True) or {}
    email, code = body.get("email", "").strip().lower(), body.get("code", "").strip()
    user = query("SELECT * FROM app_users WHERE email = %s", (email,), one=True)
    if not user or user["code"] != code:
        return jsonify({"error": "That code doesn't match."}), 400
    query("UPDATE app_users SET email_verified = TRUE WHERE email = %s", (email,))
    return jsonify(public_user(email))


def public_user(email):
    u = query("SELECT email, email_verified, producer_verified, production_name, course, production_role, "
              "display_name, phone, grad_year, year_in_school, wants_work, wants_post FROM app_users WHERE email = %s",
              (email,), one=True)
    if not u:
        return {}
    prof = query("SELECT photo FROM crew_profiles WHERE email = %s", (email,), one=True)
    u["has_crew_profile"] = bool(prof)
    u["photo"] = prof["photo"] if prof else None
    return u




@bp.route("/api/account", methods=["POST"])
def account():
    """Onboarding: who you are and what you're here for (find work, post roles, or both)."""
    body = request.get_json(force=True) or {}
    email = body.get("email", "").lower()
    if not public_user(email).get("email_verified"):
        return jsonify({"error": "Verify your NYU email first."}), 400
    name = body.get("display_name", "").strip()
    try:
        grad_year = int(body.get("grad_year") or 0)
    except (TypeError, ValueError):
        grad_year = 0
    if len(name) < 2:
        return jsonify({"error": "Add your name."}), 400
    if not 2024 <= grad_year <= 2035:
        return jsonify({"error": "Pick your graduation year."}), 400
    wants_work, wants_post = bool(body.get("wants_work")), bool(body.get("wants_post"))
    if "wants_work" in body and not (wants_work or wants_post):
        return jsonify({"error": "Pick at least one: find crew work or post roles."}), 400
    phone = re.sub(r"[^0-9+() -]", "", body.get("phone", ""))[:30]
    query("UPDATE app_users SET display_name = %s, phone = %s, grad_year = %s, wants_work = %s, wants_post = %s "
          "WHERE email = %s", (name, phone, grad_year, wants_work, wants_post, email))
    sync_directory(email)
    return jsonify(public_user(email))


@bp.route("/api/me")
def me():
    return jsonify(public_user(request.args.get("email", "").lower()))


# ---------------- 2. Project verification (anyone on the team can post) ----------------
@bp.route("/api/producer/verify", methods=["POST"])
def producer_verify():
    body = request.get_json(force=True) or {}
    email = body.get("email", "").lower()
    user = public_user(email)
    if not user.get("email_verified"):
        return jsonify({"error": "Verify your NYU email first."}), 400
    production, course = body.get("production_name", "").strip(), body.get("course", "").strip()
    if len(production) < 3 or not course:
        return jsonify({"error": "Add your production's name and the course it's for."}), 400
    # Demo stand-in: real version checks the course roster / faculty sign-off.
    query("UPDATE app_users SET producer_verified = TRUE, wants_post = TRUE, production_name = %s, course = %s, "
          "production_role = %s WHERE email = %s",
          (production, course, body.get("production_role", "").strip() or "Producer", email))
    return jsonify(public_user(email))


# ---------------- 3. Crew profiles: interests and skills ----------------
BANNERS = [f"{n}.jpg" for n in range(1, 17)]   # campus photos in frontend/public/banners


def ensure_banner(row):
    """Give a profile a random cover photo the first time it is seen, and keep it."""
    if row and row.get("banner") not in BANNERS:
        row["banner"] = random.choice(BANNERS)
        query("UPDATE crew_profiles SET banner = %s WHERE email = %s", (row["banner"], row["email"]))
    return row


@bp.route("/api/profile", methods=["GET", "POST"])
def profile():
    if request.method == "GET":
        email = request.args.get("email", "").lower()
        return jsonify(with_experiences(ensure_banner(query("SELECT * FROM crew_profiles WHERE email = %s", (email,), one=True))) or {})
    body = request.get_json(force=True) or {}
    email = body.get("email", "").lower()
    if not public_user(email).get("email_verified"):
        return jsonify({"error": "Verify your NYU email first."}), 400
    exps = []
    for e in body.get("experiences") or []:
        if not isinstance(e, dict) or not str(e.get("role", "")).strip() or not str(e.get("project", "")).strip():
            continue
        entry = {k: str(e.get(k, "")).strip()[:300] for k in
                 ("role", "project", "project_type", "director", "location", "start", "end", "description", "link")}
        if entry["link"] and not re.match(r"https?://", entry["link"]):
            entry["link"] = "https://" + entry["link"]
        entry["current"] = bool(e.get("current"))
        exps.append(entry)
    # Plain-text summary keeps the old "past experience" field (and the experience flag) meaningful.
    summary = "; ".join(f"{e['role']} on {e['project']}" for e in exps) or body.get("past_experience", "")
    photo = body.get("photo") or None
    if photo and (not photo.startswith("data:image/") or len(photo) > 400_000):
        return jsonify({"error": "Photo must be an image under about 300 KB."}), 400
    query("""INSERT INTO crew_profiles (email, display_name, roles_wanted, skills, has_license, portfolio_url,
                                        min_rate, availability, safety_completed, past_experience,
                                        bio, safety_status, contact_link, photo, experiences, headline, banner, gear, social)
             VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
             ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name,
               roles_wanted = EXCLUDED.roles_wanted, skills = EXCLUDED.skills,
               has_license = EXCLUDED.has_license, portfolio_url = EXCLUDED.portfolio_url,
               min_rate = EXCLUDED.min_rate, availability = EXCLUDED.availability,
               safety_completed = EXCLUDED.safety_completed, past_experience = EXCLUDED.past_experience,
               bio = EXCLUDED.bio, safety_status = EXCLUDED.safety_status, contact_link = EXCLUDED.contact_link,
               photo = EXCLUDED.photo, experiences = EXCLUDED.experiences, headline = EXCLUDED.headline,
               banner = COALESCE(EXCLUDED.banner, crew_profiles.banner), gear = EXCLUDED.gear, social = EXCLUDED.social""",
          (email, body.get("display_name") or public_user(email).get("display_name") or "",
           body.get("roles_wanted", ""), body.get("skills", ""),
           bool(body.get("has_license")), body.get("portfolio_url", ""),
           float(body.get("min_rate") or 0), body.get("availability", ""),
           body.get("safety_status") == "Completed", summary,
           body.get("bio", ""), body.get("safety_status", "Not completed"), body.get("contact_link", ""),
           photo, json.dumps(exps), str(body.get("headline") or "").strip()[:220],
           body.get("banner") if body.get("banner") in BANNERS else None, body.get("gear", ""),
           str(body.get("social") or "").strip()[:200]))
    try:
        max_hours = float(body.get("max_daily_hours")) if str(body.get("max_daily_hours") or "").strip() else None
    except (TypeError, ValueError):
        max_hours = None
    if max_hours is not None and not 1 <= max_hours <= 24:
        max_hours = None
    query("UPDATE crew_profiles SET max_daily_hours = %s, available_days = %s, work_locations = %s WHERE email = %s",
          (max_hours, clean_days(body.get("available_days")), split_places(body.get("work_locations")), email))
    sync_directory(email)
    return jsonify(with_experiences(ensure_banner(query("SELECT * FROM crew_profiles WHERE email = %s", (email,), one=True))))


def with_experiences(row):
    if row:
        row["experiences"] = json.loads(row.get("experiences") or "[]")
        row["prior_set_experience"] = bool(row["experiences"])
    return row


# ---------------- 4 + 6. Postings: hours/rates, screening ----------------
SCREEN_RULES = [
    (lambda p: p["pay_per_day"] == 0 and p["hours_per_day"] > 12,
     "Unpaid and over 12 hours a day: hard to fill. Consider pay, meals or shorter days."),
    (lambda p: p["hours_per_day"] > 14, "Over 14 hours a day breaks most set-safety guidelines."),
    (lambda p: len(p["description"].split()) < 8,
     "Description is very short. Add dates, location and what the role involves."),
    (lambda p: not re.search(r"\b(\d{1,2}/\d{1,2}|mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)",
                             p["description"].lower()),
     "No shoot dates found in the description."),
    (lambda p: re.search(r"\b(exposure|experience only|for credit only)\b", p["description"].lower())
     and p["pay_per_day"] == 0, "\"Exposure\" as pay reads as a red flag to crew. Be specific about credit, meals, reel."),
    (lambda p: re.search(r"\b(venmo me|deposit|pay to apply|application fee)\b", p["description"].lower()),
     "Asks crew to pay: not allowed."),
]


def screen_posting(p):
    flags = [msg for rule, msg in SCREEN_RULES if rule(p)]
    return {"status": "needs_changes" if any("not allowed" in f for f in flags) else
            ("review" if flags else "clear"), "flags": flags}


@bp.route("/api/postings", methods=["GET", "POST"])
def postings():
    if request.method == "GET":
        rows = query("""SELECT p.*, (SELECT COUNT(*) FROM interests i WHERE i.posting_id = p.id AND i.status = 'Booked') AS booked_count
                        FROM postings p ORDER BY p.id DESC LIMIT 300""")
        for r in rows:
            r["role_text"], r["project_text"] = display_role(r["role_text"]), display_project(r["project_text"])
            r["booked_count"] = int(r.get("booked_count") or 0)
            r["filled"] = r["booked_count"] >= 1   # each crew call is one position: filled once someone is booked
            for k in ("start_date", "end_date"):
                r[k] = r[k].isoformat() if r.get(k) else None
        return jsonify(rows)
    body = request.get_json(force=True) or {}
    email = body.get("email", "").lower()
    if not public_user(email).get("producer_verified"):
        return jsonify({"error": "Verify your project before posting roles."}), 400
    p = {
        "role_text": body.get("Role_Text", ""), "project_text": body.get("Project_Text", ""),
        "hours_per_day": float(body.get("Daily_Hours") or 0), "days": int(body.get("Days") or 1),
        "crew_size": int(body.get("Crew_Size") or 0), "pay_per_day": float(body.get("Pay_Per_Day") or 0),
        "required_hours": float(body.get("Required_Hours") or 0), "description": body.get("Description", ""),
    }
    extra = {k: (body.get(k) or "").strip() or None for k in
             ("project_title", "logline", "director_name", "production_role", "other_contact",
              "start_date", "end_date", "location", "details")}
    extra["needs_license"] = bool(body.get("Needs_License"))
    screening = screen_posting(p)
    # A second click (or a resend) of the same post within a minute returns the first copy instead of a duplicate
    row = query("""SELECT * FROM postings WHERE producer_email = %s AND lower(role_text) = lower(%s)
                   AND project_title IS NOT DISTINCT FROM %s AND start_date IS NOT DISTINCT FROM %s::date
                   AND end_date IS NOT DISTINCT FROM %s::date AND created_at > now() - interval '60 seconds'
                   ORDER BY id LIMIT 1""",
                (email, p["role_text"], extra["project_title"], extra["start_date"], extra["end_date"]), one=True)
    if row:
        for k in ("start_date", "end_date"):
            row[k] = row[k].isoformat() if row.get(k) else None
        return jsonify(row)
    row = query("""INSERT INTO postings (producer_email, role_text, project_text, hours_per_day, days, crew_size,
                                         pay_per_day, required_hours, description, screening_status,
                                         screening_flags, project_title, logline, director_name,
                                         production_role, other_contact, start_date, end_date, location, details,
                                         needs_license)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *""",
                (email, p["role_text"], p["project_text"], p["hours_per_day"], p["days"], p["crew_size"],
                 p["pay_per_day"], p["required_hours"], p["description"], screening["status"],
                 "\n".join(screening["flags"]),
                 *extra.values()), one=True)
    for k in ("start_date", "end_date"):
        row[k] = row[k].isoformat() if row.get(k) else None
    return jsonify(row)


@bp.route("/api/postings/<int:pid>/interest", methods=["GET", "POST"])
def interest(pid):
    """Apply to a crew call (LinkedIn-style); the poster sees the applicants."""
    if request.method == "POST":
        body = request.get_json(force=True) or {}
        email = body.get("email", "").lower()
        if not public_user(email).get("email_verified"):
            return jsonify({"error": "Sign up with your NYU email first."}), 400
        query("INSERT INTO interests (posting_id, email, note) VALUES (%s, %s, %s) "
              "ON CONFLICT (posting_id, email) DO UPDATE SET note = EXCLUDED.note",
              (pid, email, body.get("note", "").strip()))
    return applicants(pid)


def applicants(pid):
    return jsonify(query("""SELECT i.email, i.note, i.status, i.requested, i.created_at, i.viewed_at, i.request_sent_at, u.display_name, u.grad_year, u.phone, c.roles_wanted, c.past_experience,
                                   c.portfolio_url, c.safety_status, c.bio, c.photo
                            FROM interests i JOIN app_users u ON u.email = i.email
                            LEFT JOIN crew_profiles c ON c.email = i.email
                            WHERE i.posting_id = %s ORDER BY i.created_at""", (pid,)))


@bp.route("/api/postings/<int:pid>/applicants/status", methods=["POST"])
def applicant_status(pid):
    """The poster marks an applicant Booked (or back to Applied)."""
    body = request.get_json(force=True) or {}
    p = query("SELECT producer_email FROM postings WHERE id = %s", (pid,), one=True)
    if not p or p["producer_email"] != body.get("email", "").lower():
        return jsonify({"error": "Only the poster can update applicants."}), 403
    status = body.get("status") if body.get("status") in ("Applied", "Booked", "Not Selected") else "Applied"
    applicant = body.get("applicant", "").lower()
    query("UPDATE interests SET status = %s, status_at = NOW() WHERE posting_id = %s AND email = %s", (status, pid, applicant))
    # Booking an applicant also books their directory row, so the ranker's overlap rule sees it.
    if status == "Booked":
        query("INSERT INTO bookings (posting_id, crew_id) VALUES (%s, %s) ON CONFLICT DO NOTHING", (pid, app_crew_id(applicant)))
        query("UPDATE bookings SET status = 'booked' WHERE posting_id = %s AND crew_id = %s", (pid, app_crew_id(applicant)))
    else:
        query("UPDATE bookings SET status = 'cancelled' WHERE posting_id = %s AND crew_id = %s", (pid, app_crew_id(applicant)))
    return applicants(pid)


@bp.route("/api/postings/<int:pid>/applicants/viewed", methods=["POST"])
def applicants_viewed(pid):
    """The poster opened this crew call's applicants: mark new applications as viewed."""
    email = (request.get_json(force=True) or {}).get("email", "").lower()
    p = query("SELECT producer_email FROM postings WHERE id = %s", (pid,), one=True)
    if p and p["producer_email"] == email:
        query("UPDATE interests SET viewed_at = NOW() WHERE posting_id = %s AND viewed_at IS NULL AND NOT requested", (pid,))
    return jsonify({"ok": True})


@bp.route("/api/me/applications")
def my_applications():
    """Crew calls you applied to (or were asked to join), with where each one is in the process."""
    email = request.args.get("email", "").lower()
    rows = query("""SELECT posting_id, status, created_at, viewed_at, request_sent_at, requested
                    FROM interests WHERE email = %s ORDER BY created_at DESC""", (email,))
    for r in rows:
        r["status"] = r["status"] or "Applied"
        iso(r, "created_at", "viewed_at", "request_sent_at")
    return jsonify(rows)


@bp.route("/api/me/posting_stats")
def my_posting_stats():
    """Activity on each crew call you posted: applicants, role requests by status, and bookings."""
    email = request.args.get("email", "").lower()
    rows = query("""SELECT p.id,
                           COUNT(i.email) FILTER (WHERE NOT i.requested) AS applicants,
                           COUNT(i.email) FILTER (WHERE i.requested AND i.status = 'Requested') AS pending,
                           COUNT(i.email) FILTER (WHERE i.status = 'Booked') AS booked
                    FROM postings p LEFT JOIN interests i ON i.posting_id = p.id
                    WHERE p.producer_email = %s GROUP BY p.id""", (email,))
    return jsonify({str(r["id"]): {k: int(r[k]) for k in ("applicants", "pending", "booked")} for r in rows})


@bp.route("/api/me/interests")
def my_interests():
    """Posting ids this student said they're interested in (for My Postings)."""
    email = request.args.get("email", "").lower()
    return jsonify([r["posting_id"] for r in query("SELECT posting_id FROM interests WHERE email = %s", (email,))])


def _book(pid, email):
    """Mark someone booked on a crew call, and book their directory row so the ranker's overlap rule sees it."""
    query("UPDATE interests SET status = 'Booked', status_at = NOW() WHERE posting_id = %s AND email = %s", (pid, email))
    query("INSERT INTO bookings (posting_id, crew_id) VALUES (%s, %s) ON CONFLICT DO NOTHING", (pid, app_crew_id(email)))
    query("UPDATE bookings SET status = 'booked' WHERE posting_id = %s AND crew_id = %s", (pid, app_crew_id(email)))


@bp.route("/api/postings/<int:pid>/request", methods=["POST"])
def role_request(pid):
    """The poster asks a CrewCall member to join this crew call. They can accept or decline."""
    body = request.get_json(force=True) or {}
    poster = body.get("email", "").lower()
    to = body.get("to", "").lower()
    p = query("SELECT producer_email FROM postings WHERE id = %s", (pid,), one=True)
    if not p or p["producer_email"] != poster:
        return jsonify({"error": "You can only send requests for crew calls you posted."}), 403
    if not to or to == poster:
        return jsonify({"error": "Pick someone else to send this to."}), 400
    if not query("SELECT 1 FROM app_users WHERE email = %s", (to,), one=True):
        return jsonify({"error": "This person isn't on CrewCall yet."}), 400
    row = query("SELECT status FROM interests WHERE posting_id = %s AND email = %s", (pid, to), one=True)
    if row and row["status"] == "Booked":
        return jsonify({"error": "They're already booked on this crew call."}), 400
    note = str(body.get("note") or "").strip()[:500] or None
    query("""INSERT INTO interests (posting_id, email, note, status, requested, status_at, request_sent_at)
             VALUES (%s, %s, %s, 'Requested', TRUE, NOW(), NOW())
             ON CONFLICT (posting_id, email) DO UPDATE
             SET status = 'Requested', status_at = NOW(), request_sent_at = NOW(),
                 note = CASE WHEN interests.requested THEN COALESCE(EXCLUDED.note, interests.note) ELSE interests.note END""",
          (pid, to, note))
    return jsonify({"ok": True, "status": "Requested"})


@bp.route("/api/postings/<int:pid>/respond", methods=["POST"])
def role_request_respond(pid):
    """The person answers a role request: accept books them, decline just marks it declined."""
    body = request.get_json(force=True) or {}
    email = body.get("email", "").lower()
    row = query("SELECT status FROM interests WHERE posting_id = %s AND email = %s", (pid, email), one=True)
    if not row or row["status"] != "Requested":
        return jsonify({"error": "There's no open request for you on this crew call."}), 400
    if body.get("accept"):
        _book(pid, email)
    else:
        query("UPDATE interests SET status = 'Declined', status_at = NOW() WHERE posting_id = %s AND email = %s", (pid, email))
    return jsonify(query("SELECT status FROM interests WHERE posting_id = %s AND email = %s", (pid, email), one=True))


@bp.route("/api/postings/<int:pid>/book", methods=["POST"])
def book(pid):
    crew_id = (request.get_json(force=True) or {}).get("crew_id")
    query("INSERT INTO bookings (posting_id, crew_id) VALUES (%s, %s) ON CONFLICT DO NOTHING", (pid, crew_id))
    return jsonify(query("SELECT * FROM bookings WHERE posting_id = %s", (pid,)))


# ---------------- 7. Project chat ----------------
@bp.route("/api/postings/<int:pid>/messages", methods=["GET", "POST"])
def messages(pid):
    if request.method == "POST":
        body = request.get_json(force=True) or {}
        text = body.get("text", "").strip()[:1000]
        if text:
            query("INSERT INTO messages (posting_id, author, author_email, text) VALUES (%s, %s, %s, %s)",
                  (pid, body.get("author", "anon")[:100], (body.get("email") or "").lower() or None, text))
    return jsonify(query("SELECT id, author, author_email, text, created_at FROM messages WHERE posting_id = %s ORDER BY id",
                         (pid,)))


# ---------------- 7. Direct messages (1:1, LinkedIn-style) ----------------
def person(email):
    u = query("SELECT u.email, u.display_name, c.photo FROM app_users u LEFT JOIN crew_profiles c ON c.email = u.email "
              "WHERE u.email = %s", (email,), one=True)
    return u or {"email": email, "display_name": email, "photo": None}


def iso(row, *keys):
    for k in keys:
        if row.get(k) is not None:
            row[k] = row[k].isoformat()
    return row


@bp.route("/api/dms")
def dm_list():
    """One row per person you've messaged with: last message, time, unread count, related crew call."""
    email = request.args.get("email", "").lower()
    rows = query("""
        SELECT other, MAX(id) AS last_id,
               SUM(CASE WHEN recipient = %s AND read_at IS NULL THEN 1 ELSE 0 END) AS unread
        FROM (SELECT id, recipient, read_at, CASE WHEN sender = %s THEN recipient ELSE sender END AS other
              FROM dms WHERE sender = %s OR recipient = %s) t
        GROUP BY other ORDER BY last_id DESC""", (email, email, email, email))
    out = []
    for r in rows:
        last = query("SELECT d.text, d.sender, d.created_at, d.posting_id, p.role_text, p.project_title "
                     "FROM dms d LEFT JOIN postings p ON p.id = d.posting_id WHERE d.id = %s", (r["last_id"],), one=True)
        out.append({**person(r["other"]), "unread": int(r["unread"] or 0), "last_text": last["text"],
                    "last_from_me": last["sender"] == email, "last_at": last["created_at"].isoformat()})
    return jsonify(out)


@bp.route("/api/dms/thread")
def dm_thread():
    email, other = request.args.get("email", "").lower(), request.args.get("with", "").lower()
    query("UPDATE dms SET read_at = NOW() WHERE recipient = %s AND sender = %s AND read_at IS NULL", (email, other))
    msgs = query("""SELECT d.id, d.sender, d.text, d.created_at, d.posting_id, p.role_text, p.project_title,
                           p.project_text, p.start_date, p.end_date, p.location, p.producer_email
                    FROM dms d LEFT JOIN postings p ON p.id = d.posting_id
                    WHERE (sender = %s AND recipient = %s) OR (sender = %s AND recipient = %s) ORDER BY d.id""",
                 (email, other, other, email))
    for m in msgs:
        iso(m, "created_at", "start_date", "end_date")
        if m.get("role_text"):
            m["role_text"], m["project_text"] = display_role(m["role_text"]), display_project(m["project_text"])
    return jsonify({"with": person(other), "messages": msgs})


@bp.route("/api/dms", methods=["POST"])
def dm_send():
    body = request.get_json(force=True) or {}
    email, to = body.get("email", "").lower(), body.get("to", "").lower()
    text = (body.get("text") or "").strip()[:2000]
    if not public_user(email).get("email_verified"):
        return jsonify({"error": "Sign up first."}), 400
    if not to or to == email or not text:
        return jsonify({"error": "Write a message first."}), 400
    query("INSERT INTO dms (sender, recipient, posting_id, text) VALUES (%s, %s, %s, %s)",
          (email, to, body.get("posting_id") or None, text))
    return jsonify({"ok": True})


@bp.route("/api/postings/<int:pid>/read", methods=["POST"])
def mark_read(pid):
    email = (request.get_json(force=True) or {}).get("email", "").lower()
    query("""INSERT INTO message_reads (email, posting_id, last_read_id)
             VALUES (%s, %s, COALESCE((SELECT MAX(id) FROM messages WHERE posting_id = %s), 0))
             ON CONFLICT (email, posting_id) DO UPDATE SET last_read_id = EXCLUDED.last_read_id""", (email, pid, pid))
    return jsonify({"ok": True})


@bp.route("/api/notifications")
def notifications():
    """First version: new applicants on your crew calls, bookings on your applications,
    and new crew calls (last 14 days) for roles on your profile. Newest first."""
    email = request.args.get("email", "").lower()
    out = []
    for r in query("""SELECT i.posting_id, i.created_at AS at, u.display_name, p.role_text, p.project_title
                      FROM interests i JOIN postings p ON p.id = i.posting_id
                      LEFT JOIN app_users u ON u.email = i.email
                      WHERE p.producer_email = %s AND i.email <> %s AND NOT i.requested
                      ORDER BY i.created_at DESC LIMIT 30""", (email, email)):
        out.append({"kind": "applicant", "posting_id": r["posting_id"], "at": r["at"],
                    "text": f"{r['display_name'] or 'Someone'} applied for {display_role(r['role_text'])}"
                            + (f" on {r['project_title']}" if r["project_title"] else "")})
    for r in query("""SELECT i.posting_id, COALESCE(i.status_at, i.created_at) AS at, p.role_text, p.project_title
                      FROM interests i JOIN postings p ON p.id = i.posting_id
                      WHERE i.email = %s AND i.status = 'Booked'""", (email,)):
        out.append({"kind": "booked", "posting_id": r["posting_id"], "at": r["at"],
                    "text": f"You're booked as {display_role(r['role_text'])}"
                            + (f" on {r['project_title']}" if r["project_title"] else "")})
    # Your applications: the poster saw it, or picked someone else.
    for r in query("""SELECT i.posting_id, i.viewed_at, i.status, i.status_at, u.display_name, p.role_text, p.project_title
                      FROM interests i JOIN postings p ON p.id = i.posting_id
                      LEFT JOIN app_users u ON u.email = p.producer_email
                      WHERE i.email = %s AND NOT i.requested AND (i.viewed_at IS NOT NULL OR i.status = 'Not Selected')""", (email,)):
        on = f" on {r['project_title']}" if r["project_title"] else ""
        if r["viewed_at"]:
            out.append({"kind": "viewed", "posting_id": r["posting_id"], "at": r["viewed_at"],
                        "text": f"{r['display_name'] or 'The production'} viewed your application for {display_role(r['role_text'])}{on}"})
        if r["status"] == "Not Selected" and r["status_at"]:
            out.append({"kind": "applicant", "posting_id": r["posting_id"], "at": r["status_at"],
                        "text": f"The {display_role(r['role_text'])} role{on} went to someone else"})
    # Role requests sent to you, and answers to the ones you sent.
    for r in query("""SELECT i.posting_id, i.status_at AS at, u.display_name, p.role_text, p.project_title
                      FROM interests i JOIN postings p ON p.id = i.posting_id
                      LEFT JOIN app_users u ON u.email = p.producer_email
                      WHERE i.email = %s AND i.request_sent_at IS NOT NULL AND i.status = 'Requested'""", (email,)):
        out.append({"kind": "request", "posting_id": r["posting_id"], "at": r["at"],
                    "text": f"{r['display_name'] or 'A producer'} asked you to join as {display_role(r['role_text'])}"
                            + (f" on {r['project_title']}" if r["project_title"] else "")})
    for r in query("""SELECT i.posting_id, i.status_at AS at, i.status, u.display_name, p.role_text
                      FROM interests i JOIN postings p ON p.id = i.posting_id
                      LEFT JOIN app_users u ON u.email = i.email
                      WHERE p.producer_email = %s AND i.request_sent_at IS NOT NULL AND i.status IN ('Booked', 'Declined')""", (email,)):
        out.append({"kind": "booked" if r["status"] == "Booked" else "applicant", "posting_id": r["posting_id"], "at": r["at"],
                    "text": f"{r['display_name'] or 'Someone'} {'accepted' if r['status'] == 'Booked' else 'declined'}"
                            f" your role request for {display_role(r['role_text'])}"})
    prof = query("SELECT roles_wanted FROM crew_profiles WHERE email = %s", (email,), one=True) or {}
    wanted = [w.strip().lower() for w in (prof.get("roles_wanted") or "").split(",") if w.strip()]
    if wanted:
        for r in query("""SELECT id, created_at AS at, role_text, project_title FROM postings
                          WHERE producer_email <> %s AND created_at > NOW() - INTERVAL '14 days'
                          ORDER BY created_at DESC LIMIT 50""", (email,)):
            role = display_role(r["role_text"]) or ""
            if any(w in role.lower() or role.lower() in w for w in wanted if role):
                out.append({"kind": "match", "posting_id": r["id"], "at": r["at"],
                            "text": f"New crew call for {role}" + (f" on {r['project_title']}" if r["project_title"] else "")})
    out.sort(key=lambda n: n["at"], reverse=True)
    for n in out:
        n["at"] = n["at"].isoformat()
    return jsonify(out[:40])


@bp.route("/api/recommendations", methods=["GET", "POST"])
def recommendations():
    """LinkedIn-style recommendations on a member's profile."""
    if request.method == "POST":
        body = request.get_json(force=True) or {}
        author, about = body.get("email", "").lower(), body.get("about", "").lower()
        text = str(body.get("text") or "").strip()[:2000]
        if not public_user(author).get("email_verified"):
            return jsonify({"error": "Sign up with your NYU email first."}), 400
        if author == about or not public_user(about):
            return jsonify({"error": "You can't recommend yourself."}), 400
        if len(text) < 10:
            return jsonify({"error": "Write a sentence or two."}), 400
        query("""INSERT INTO recommendations (about_email, author_email, relationship, text) VALUES (%s, %s, %s, %s)
                 ON CONFLICT (about_email, author_email) DO UPDATE SET relationship = EXCLUDED.relationship,
                   text = EXCLUDED.text, created_at = NOW()""",
              (about, author, str(body.get("relationship") or "").strip()[:255], text))
        about_email = about
    else:
        about_email = request.args.get("email", "").lower()
    rows = query("""SELECT r.author_email, r.relationship, r.text, r.created_at, u.display_name, c.photo, c.headline
                    FROM recommendations r JOIN app_users u ON u.email = r.author_email
                    LEFT JOIN crew_profiles c ON c.email = r.author_email
                    WHERE r.about_email = %s ORDER BY r.created_at DESC""", (about_email,))
    for r in rows:
        r["created_at"] = r["created_at"].isoformat()
    return jsonify(rows)


@bp.route("/api/endorsements", methods=["GET", "POST"])
def endorsements():
    """Skill endorsements: GET ?email= lists them; POST {email, about, skill} toggles yours on that skill."""
    if request.method == "POST":
        body = request.get_json(force=True) or {}
        me, about, skill = body.get("email", "").lower(), body.get("about", "").lower(), str(body.get("skill") or "").strip()[:80]
        if not public_user(me).get("email_verified"):
            return jsonify({"error": "Sign up with your NYU email first."}), 400
        if me == about:
            return jsonify({"error": "You can't endorse yourself."}), 400
        prof = query("SELECT skills FROM crew_profiles WHERE email = %s", (about,), one=True) or {}
        if skill.lower() not in [k.strip().lower() for k in (prof.get("skills") or "").split(",")]:
            return jsonify({"error": "That skill isn't on their profile."}), 400
        if query("SELECT 1 FROM skill_endorsements WHERE about_email = %s AND lower(skill) = lower(%s) AND endorser_email = %s",
                 (about, skill, me), one=True):
            query("DELETE FROM skill_endorsements WHERE about_email = %s AND lower(skill) = lower(%s) AND endorser_email = %s",
                  (about, skill, me))
        else:
            query("INSERT INTO skill_endorsements (about_email, skill, endorser_email) VALUES (%s, %s, %s)", (about, skill, me))
        about_email = about
    else:
        about_email = request.args.get("email", "").lower()
    rows = query("""SELECT lower(e.skill) AS skill, e.endorser_email, u.display_name FROM skill_endorsements e
                    JOIN app_users u ON u.email = e.endorser_email WHERE e.about_email = %s ORDER BY e.created_at""", (about_email,))
    out = {}
    for r in rows:
        out.setdefault(r["skill"], []).append({"email": r["endorser_email"], "name": r["display_name"] or r["endorser_email"]})
    return jsonify(out)


@bp.route("/api/inbox")
def inbox():
    """Conversations: every crew call you posted, are interested in, or wrote in, that has messages."""
    email = request.args.get("email", "").lower()
    rows = query("""
        SELECT p.id AS posting_id, p.role_text, p.project_title, p.project_text, p.producer_email,
               m.author AS last_author, m.text AS last_text, m.created_at AS last_at,
               (SELECT COUNT(*) FROM messages x WHERE x.posting_id = p.id
                  AND x.id > COALESCE(r.last_read_id, 0) AND COALESCE(x.author_email, '') <> %s) AS unread
        FROM postings p
        JOIN LATERAL (SELECT * FROM messages WHERE posting_id = p.id ORDER BY id DESC LIMIT 1) m ON TRUE
        LEFT JOIN message_reads r ON r.posting_id = p.id AND r.email = %s
        WHERE p.producer_email = %s
           OR EXISTS (SELECT 1 FROM interests i WHERE i.posting_id = p.id AND i.email = %s)
           OR EXISTS (SELECT 1 FROM messages y WHERE y.posting_id = p.id AND y.author_email = %s)
        ORDER BY m.id DESC""", (email, email, email, email, email))
    for r in rows:
        r["role_text"], r["project_text"] = display_role(r["role_text"]), display_project(r["project_text"])
        r["last_at"] = r["last_at"].isoformat() if r.get("last_at") else None
    return jsonify(rows)


@bp.route("/api/postings/<int:pid>/delete", methods=["POST"])
def delete_posting(pid):
    """Posters can remove their own crew calls (e.g. test posts before peer testing)."""
    email = (request.get_json(force=True) or {}).get("email", "").lower()
    row = query("DELETE FROM postings WHERE id = %s AND producer_email = %s RETURNING id", (pid, email), one=True)
    if not row:
        return jsonify({"error": "You can only delete crew calls you posted."}), 400
    return jsonify({"deleted": pid})


@bp.route("/api/postings/<int:pid>/edit", methods=["POST"])
def edit_posting(pid):
    """Posters can change their own crew call; the top 10 is re-ranked from the new details."""
    body = request.get_json(force=True) or {}
    email = body.get("email", "").lower()
    old = query("SELECT * FROM postings WHERE id = %s AND producer_email = %s", (pid, email), one=True)
    if not old:
        return jsonify({"error": "You can only edit crew calls you posted."}), 400
    text = lambda k: (str(body.get(k) or "")).strip() or None
    start, end = text("start_date"), text("end_date") or text("start_date")
    if start and end and end < start:
        return jsonify({"error": "End date is before the start date."}), 400
    hours = float(body.get("hours_per_day") or 0)
    if not 1 <= hours <= 24:
        return jsonify({"error": "Add the hours per day (1 to 24)."}), 400
    days = 1
    if start and end:
        from datetime import date as _d
        days = max((_d.fromisoformat(end) - _d.fromisoformat(start)).days + 1, 1)
    row = query("""UPDATE postings SET project_title = %s, logline = %s, director_name = %s, start_date = %s, end_date = %s,
                          days = %s, location = %s, hours_per_day = %s, pay_per_day = %s, crew_size = %s,
                          needs_license = %s, details = %s, other_contact = %s
                   WHERE id = %s RETURNING *""",
                (text("project_title") or old["project_title"], text("logline"), text("director_name"), start, end,
                 days, text("location"), hours, float(body.get("pay_per_day") or 0), int(body.get("crew_size") or 0),
                 bool(body.get("needs_license")) or (old["role_text"] or "").lower() == "driver", text("details"),
                 text("other_contact"), pid), one=True)
    row["role_text"], row["project_text"] = display_role(row["role_text"]), display_project(row["project_text"])
    for k in ("start_date", "end_date"):
        row[k] = row[k].isoformat() if row.get(k) else None
    return jsonify(row)


# ---------------- 8. Skill endorsements and reviews ----------------
@bp.route("/api/crew/<crew_id>/reviews", methods=["GET", "POST"])
def reviews(crew_id):
    if request.method == "POST":
        body = request.get_json(force=True) or {}
        rating = int(body.get("rating") or 0)
        if not 1 <= rating <= 10:
            return jsonify({"error": "Rating must be 1-10"}), 400
        query("INSERT INTO reviews (crew_id, reviewer, rating, skill, comment) VALUES (%s,%s,%s,%s,%s)",
              (crew_id, body.get("reviewer", "")[:100], rating, body.get("skill", "")[:60],
               body.get("comment", "")[:500]))
    rows = query("SELECT reviewer, rating, skill, comment, created_at FROM reviews WHERE crew_id = %s "
                 "ORDER BY id DESC", (crew_id,))
    avg = round(sum(r["rating"] for r in rows) / len(rows), 1) if rows else None
    return jsonify({"reviews": rows, "average": avg, "count": len(rows)})
