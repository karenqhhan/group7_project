"""Two-stage crew ranker: filter crew_directory, then score with the fitted OLS model.

Stage 1 keeps only students who can do the job and writes them into a second Postgres
table, eligible_candidates. The feasibility rules:
  1. they listed the posted position as a role they want
  2. FMTV-UT 101 completed, for key roles on class shoots (Tisch rule)
  3. still a student on the last shoot day (graduation = May 31 of grad_year)
  4. not already booked on another shoot with overlapping dates
  5. has a driver's license, on Driver posts or posts marked as needing one
  6. the posted hours per day are within their max_daily_hours
  7. every weekday of the shoot is in their available_days
  8. the posted pay per day meets their min_day_rate (0 = will work unpaid)
  9. they can work in the post's location (work_locations)
Rules 5-9 use profile fields that are blank until people fill them in; blank keeps them in.
Stage 2 scores every remaining person and keeps the top 10 by

    predicted_score = round(7.5095 + 1.5415 * portfolio_seen + 0.8298 * prior_set_experience, 2)

Equal scores are ordered older student first (earlier grad_year), then by a shuffle
seeded by the post, so each post's list is stable but ties vary across posts.

No pandas and no scikit-learn. Pass conn=None to filter an in-memory directory instead.
"""

import hashlib
import re
from datetime import date

# Fitted in fit_regression.py (statsmodels OLS, Model A, 29 survey hires).
INTERCEPT = 7.5095
WEIGHT_PORTFOLIO = 1.5415
WEIGHT_EXPERIENCE = 0.8298
TOP_N = 10

# Posted role label -> pos_* tokens stored in crew_directory.positions.
ROLE_TO_POSITIONS = {
    "AD": ["pos_assistant_director"],
    "PA": ["pos_production_assistant"],
    "Camera_AC": ["pos_1st_camera_assistant", "pos_2nd_camera_assistant"],
    "Post_Color": ["pos_vfx_colorist"],
    "Art_Dept": ["pos_art_assistant", "pos_art_director", "pos_production_designer"],
    "BTS_Photo": ["pos_photo_bts"],
    "Grip_Electric": ["pos_grip", "pos_key_grip", "pos_gaffer"],
    "Post_Audio_Music": ["pos_sound", "pos_music_composer"],
    "Production_Sound": ["pos_sound"],
    "DP": ["pos_director_of_photography"],
    # The survey has no driver column, so Driver posts also take PAs (and "Open to anything").
    # People who picked Driver rank first on ties; anyone who said they have no license is removed.
    "Driver": ["pos_driver", "pos_production_assistant"],
    # The survey has one combined column; app profiles pick hair/makeup or costume/wardrobe.
    "Hair_Makeup": ["pos_hair_makeup_wardrobe", "pos_hair_makeup", "pos_costume_wardrobe"],
    "UPM": ["pos_upm_line_producer"],
}

# Survey/profile choices that aren't one position. "Open to anything" fits every post;
# "Other creative" fits the creative departments (art, looks, photo/BTS, post, music).
OPEN_TO_ANYTHING = "pos_open_to_anything"
OTHER_CREATIVE = "pos_other_creative"
CREATIVE_ROLES = {"Art_Dept", "Hair_Makeup", "BTS_Photo", "Post_Color", "Post_Audio_Music"}
CREATIVE_POSITIONS = {"pos_art_assistant", "pos_art_director", "pos_production_designer", "pos_hair_makeup_wardrobe",
                      "pos_hair_makeup", "pos_costume_wardrobe",
                      "pos_photo_bts", "pos_vfx_colorist", "pos_editor", "pos_animation", "pos_music_composer"}

# Tisch rule: on class shoots, these key roles require FMTV-UT 101 marked "Completed".
SAFETY_REQUIRED_POSITIONS = {
    "pos_producer",
    "pos_assistant_director",
    "pos_director_of_photography",
    "pos_gaffer",
    "pos_key_grip",
}

# NYU commencement is in May: a student is not available for shoots after May 31 of grad_year.
GRADUATION_MONTH, GRADUATION_DAY = 5, 31

WEEKDAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")

YEAR_ORDER = {"Senior": 4, "Junior": 3, "Sophomore": 2, "Freshman": 1}
_TABLE_NAME = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def predicted_score(portfolio_seen, prior_set_experience):
    return round(
        INTERCEPT
        + WEIGHT_PORTFOLIO * _flag(portfolio_seen)
        + WEIGHT_EXPERIENCE * _flag(prior_set_experience),
        2,
    )


def _flag(value):
    if isinstance(value, str):
        return 1.0 if value.strip().lower() in {"1", "true", "yes", "y"} else 0.0
    return 1.0 if value else 0.0


def _table(name):
    if not _TABLE_NAME.fullmatch(name or ""):
        raise ValueError(f"unsafe table name: {name!r}")
    return name


SPLIT_FROM_COMBINED = {"pos_hair_makeup", "pos_costume_wardrobe"}   # survey column: pos_hair_makeup_wardrobe


def _named_positions(post):
    if post.get("Position") in SPLIT_FROM_COMBINED:
        return [post["Position"], "pos_hair_makeup_wardrobe"]
    if post.get("Position"):
        return [post["Position"]]
    role = str(post.get("Role_Hired") or post.get("Role_Text") or "").strip()
    if role.lower() in {"pa", "production assistant"}:
        return ["pos_production_assistant"]
    return list(ROLE_TO_POSITIONS.get(role, []))


def positions_for(post):
    """Directory tokens this posting accepts: the role's own position(s), plus people who picked
    "Open to anything" (every post) or "Other creative" (creative-department posts)."""
    named = _named_positions(post)
    if not named:
        return []
    creative = str(post.get("Role_Hired") or "") in CREATIVE_ROLES or any(p in CREATIVE_POSITIONS for p in named)
    return named + [OPEN_TO_ANYTHING] + ([OTHER_CREATIVE] if creative else [])


def is_class_shoot(post):
    """Sight & Sound, Junior Intermediate, Senior Thesis, and the other class codes."""
    project_type = str(post.get("Project_Type") or "").strip()
    if project_type == "Independent":
        return False
    if project_type:
        return True
    text = f"{post.get('Project_Text') or ''}".lower()
    if any(mark in text for mark in ("independent", "music video", "micro-budget", "micro budget")):
        return False
    markers = (
        "sight & sound", "sight and sound", "sophomore_sightsound",
        "junior intermediate", "junior_intermediate",
        "senior thesis", "senior_thesis", "thesis",
        "freshman", "sophomore", "workshop", "frame & sequence", "first person",
        "narrative", "documentary", "experimental",
    )
    return any(mark in text for mark in markers)


def safety_required(post):
    positions = positions_for(post)
    return is_class_shoot(post) and any(pos in SAFETY_REQUIRED_POSITIONS for pos in positions)


def _shoot_start(post):
    """First shoot day as a date, or None if the post has no usable start_date."""
    for key in ("start_date", "end_date"):
        try:
            return date.fromisoformat(str(post.get(key) or "")[:10])
        except ValueError:
            continue
    return None


def _graduated_by(grad_year, shoot_start):
    """True if the student has graduated before the shoot starts (graduation = May 31)."""
    if shoot_start is None or grad_year in (None, ""):
        return False
    try:
        return shoot_start > date(int(grad_year), GRADUATION_MONTH, GRADUATION_DAY)
    except (TypeError, ValueError):
        return False


def _shoot_end(post):
    try:
        return date.fromisoformat(str(post.get("end_date") or "")[:10])
    except ValueError:
        return _shoot_start(post)


def shoot_weekdays(post):
    """Weekdays the shoot covers, e.g. {"Sat", "Sun"}. Empty if the post has no dates."""
    start, end = _shoot_start(post), _shoot_end(post)
    if start is None or end is None or end < start:
        return set()
    days, day = set(), start
    while day <= end and len(days) < 7:
        days.add(WEEKDAYS[day.weekday()])
        day = date.fromordinal(day.toordinal() + 1)
    return days


def _daily_hours(post):
    try:
        return float(post.get("Daily_Hours"))
    except (TypeError, ValueError):
        return None


def _number(post, key):
    try:
        value = float(post.get(key))
    except (TypeError, ValueError):
        return None
    return value


def _post_location(post):
    return str(post.get("location") or "").strip().lower()


def _works_in(work_locations, post_location):
    """work_locations is ';'-separated places, e.g. "NYC;Brooklyn;Anywhere"."""
    places = [p.strip().lower() for p in str(work_locations).split(";") if p.strip()]
    return any(p == "anywhere" or p in post_location for p in places)


def _overlaps(ranges, start, end):
    """ranges: (start, end) dates of shoots the person is already booked on."""
    for b_start, b_end in ranges or []:
        b_start = date.fromisoformat(str(b_start)[:10])
        b_end = date.fromisoformat(str(b_end or b_start)[:10])
        if b_start <= end and start <= b_end:
            return True
    return False


def license_required(post):
    """Driver posts always need a license; any other post can ask for one (Needs_License)."""
    return _is_driver(post) or _flag(post.get("Needs_License"))


def _is_driver(post):
    return str(post.get("Role_Hired") or post.get("Role_Text") or "").strip().lower() == "driver"


def shuffle_seed(post):
    """Same post -> same seed, so a post's list is stable; different posts reshuffle ties."""
    keys = ("Role_Hired", "Position", "Project_Text", "start_date", "end_date")
    return "|".join(str(post.get(k) or "") for k in keys)


def _shuffle_key(seed, crew_id):
    return hashlib.md5(f"{seed}|{crew_id}".encode()).hexdigest()


def _grad_order(grad_year):
    """Earlier graduation (older student) first; unknown grad year last."""
    try:
        return int(grad_year)
    except (TypeError, ValueError):
        return 9999


def current_year_in_school(grad_year, stored=None, today=None):
    """Year in school now, from grad_year (school year runs Aug-Jul).

    The directory's year_in_school was recorded at sign-up, so it goes stale.
    """
    try:
        grad = int(grad_year)
    except (TypeError, ValueError):
        return stored
    today = today or date.today()
    spring = today.year + 1 if today.month >= 8 else today.year
    left = grad - spring
    if left < 0:
        return "Graduated"
    return {0: "Senior", 1: "Junior", 2: "Sophomore"}.get(left, "Freshman")


def _school_year(year_in_school):
    return YEAR_ORDER.get(year_in_school, 0)


def _opted_in(row, positions):
    tokens = set(filter(None, str(row.get("positions") or "").split(";")))
    for pos in positions:
        if _flag(row.get(pos)) or pos in tokens:
            return True
    return False


def _blank(value):
    return value is None or value == ""


def _keeps_row(row, post, positions):
    """The feasibility rules. A blank profile field never removes anyone."""
    start, end = _shoot_start(post), _shoot_end(post)
    if not positions or not _opted_in(row, positions):                       # 1
        return False
    if safety_required(post) and row.get("safety_status") != "Completed":    # 2
        return False
    if _graduated_by(row.get("grad_year"), end):                             # 3
        return False
    if start and end and _overlaps(row.get("booked_dates"), start, end):     # 4
        return False
    if license_required(post) and not _blank(row.get("has_license")) and not _flag(row["has_license"]):  # 5
        return False
    hours = _daily_hours(post)                                               # 6
    if hours is not None and not _blank(row.get("max_daily_hours")) and float(row["max_daily_hours"]) < hours:
        return False
    available = row.get("available_days")                                    # 7
    if available and not shoot_weekdays(post) <= set(filter(None, str(available).split(";"))):
        return False
    pay = _number(post, "Pay_Per_Day")                                       # 8
    if pay is not None and not _blank(row.get("min_day_rate")) and float(row["min_day_rate"]) > pay:
        return False
    where = _post_location(post)                                             # 9
    if where and not _blank(row.get("work_locations")) and not _works_in(row["work_locations"], where):
        return False
    return True


def _filter_rows(rows, post):
    positions = positions_for(post)
    return [dict(row) for row in rows if _keeps_row(row, post, positions)]


def _columns(conn, table):
    cur = conn.cursor()
    cur.execute(
        """
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = %s
        """,
        (table,),
    )
    found = {row[0] for row in cur.fetchall()}
    cur.close()
    return found


def _has_table(conn, table):
    cur = conn.cursor()
    cur.execute("SELECT to_regclass(%s)", (f"public.{table}",))
    found = cur.fetchone()[0] is not None
    cur.close()
    return found


def _materialize(conn, post, target_table):
    """DROP and recreate target_table from crew_directory."""
    cols = _columns(conn, "crew_directory")
    positions = positions_for(post)
    if not positions:
        raise ValueError("post has no Role_Hired / Position to filter on")
    shoot_start, shoot_end = _shoot_start(post), _shoot_end(post)
    hours = _daily_hours(post)
    pay = _number(post, "Pay_Per_Day")
    where_text = _post_location(post)
    weekdays = sorted(shoot_weekdays(post))
    profile_fields = ("grad_year", "has_license", "max_daily_hours", "available_days",
                      "min_day_rate", "work_locations")
    select_extra = [c for c in profile_fields if c in cols]
    select_extra = [f"d.{c}" for c in select_extra]
    joins = []
    where = []
    params = []

    # 1. They listed the posted position.
    role_clauses = []
    for pos in positions:
        role_clauses.append("(';' || COALESCE(d.positions, '') || ';') LIKE %s")
        params.append(f"%;{pos};%")
    where.append("(" + " OR ".join(role_clauses) + ")")

    # 2. Safety training: key roles on class shoots (Tisch rule).
    if safety_required(post):
        where.append("d.safety_status = 'Completed'")

    # 3. Still a student on the last shoot day (graduation = May 31 of grad_year).
    if shoot_end is not None and "grad_year" in cols:
        where.append("(d.grad_year IS NULL OR make_date(d.grad_year, %s, %s) >= %s)")
        params.extend([GRADUATION_MONTH, GRADUATION_DAY, shoot_end])

    # 4. Not already booked on another shoot whose dates overlap this one.
    if shoot_start is not None and _has_table(conn, "bookings") and _has_table(conn, "postings"):
        where.append(
            """NOT EXISTS (
                SELECT 1 FROM bookings b JOIN postings p ON p.id = b.posting_id
                WHERE b.crew_id = d.crew_id AND b.status = 'booked'
                  AND p.start_date IS NOT NULL
                  AND p.start_date <= %s AND COALESCE(p.end_date, p.start_date) >= %s)"""
        )
        params.extend([shoot_end, shoot_start])

    # Rules 5-9 use profile fields that fill in as people update their profiles.
    # A blank (NULL) field keeps the person in; only a recorded answer removes them.
    # 5. Driver's license: Driver posts, or any post marked "needs a driver's license".
    if license_required(post) and "has_license" in cols:
        where.append("d.has_license IS NOT FALSE")

    # 6. Hours: the posted day is longer than the most hours a day they will work.
    if hours is not None and "max_daily_hours" in cols:
        where.append("(d.max_daily_hours IS NULL OR d.max_daily_hours >= %s)")
        params.append(hours)

    # 7. Days: every weekday of the shoot is one they are available.
    if weekdays and "available_days" in cols:
        for day in weekdays:
            where.append("(d.available_days IS NULL OR (';' || d.available_days || ';') LIKE %s)")
            params.append(f"%;{day};%")

    # 8. Pay: the posted day rate meets their minimum (0 = will work unpaid).
    if pay is not None and "min_day_rate" in cols:
        where.append("(d.min_day_rate IS NULL OR d.min_day_rate <= %s)")
        params.append(pay)

    # 9. Location: one of the places they can work appears in the post's location.
    if where_text and "work_locations" in cols:
        where.append(
            """(d.work_locations IS NULL OR EXISTS (
                SELECT 1 FROM unnest(string_to_array(lower(d.work_locations), ';')) AS place
                WHERE trim(place) <> '' AND (trim(place) = 'anywhere' OR %s LIKE '%%' || trim(place) || '%%')))"""
        )
        params.append(where_text)

    extra_sql = (", " + ", ".join(select_extra)) if select_extra else ""
    # target_table is restricted to a plain identifier above, so it is safe to interpolate.
    cur = conn.cursor()
    cur.execute(f"DROP TABLE IF EXISTS {target_table}")
    cur.execute(
        f"""
        CREATE TABLE {target_table} AS
        SELECT
            d.crew_id,
            d.first_name,
            d.last_name,
            (d.first_name || ' ' || d.last_name) AS name,
            d.email,
            d.year_in_school,
            CASE d.year_in_school
                WHEN 'Senior' THEN 4
                WHEN 'Junior' THEN 3
                WHEN 'Sophomore' THEN 2
                WHEN 'Freshman' THEN 1
                ELSE 0
            END AS school_year,
            d.safety_status,
            d.portfolio_seen,
            d.prior_set_experience,
            d.positions
            {extra_sql}
        FROM crew_directory d
        {' '.join(joins)}
        WHERE {' AND '.join(where)}
        """,
        params,
    )
    cur.close()
    conn.commit()


def _score_table(conn, target_table):
    """Stage 2. Write the fitted OLS score onto every row of the filtered table."""
    cur = conn.cursor()
    cur.execute(f"ALTER TABLE {target_table} ADD COLUMN predicted_score NUMERIC(6, 2)")
    cur.execute(
        f"""
        UPDATE {target_table}
        SET predicted_score = ROUND(
            %s + %s * COALESCE(portfolio_seen, 0) + %s * COALESCE(prior_set_experience, 0),
            2
        )
        """,
        (INTERCEPT, WEIGHT_PORTFOLIO, WEIGHT_EXPERIENCE),
    )
    cur.close()
    conn.commit()


def _fetch_ranked(conn, target_table, limit, seed, prefer=None):
    """Ties: people who picked `prefer` (Driver posts: pos_driver), then older student (earlier grad_year),
    then a shuffle seeded by the post."""
    cols = _columns(conn, target_table)
    has_grad = "grad_year" in cols
    lic_col = "has_license," if "has_license" in cols else ""
    prefer_order = "((';' || COALESCE(positions, '') || ';') LIKE %s) DESC," if prefer else ""
    grad_order = "grad_year ASC NULLS LAST," if has_grad else ""
    grad_col = "grad_year," if has_grad else ""
    cur = conn.cursor()
    cur.execute(f"SELECT COUNT(*) FROM {target_table}")
    eligible_count = cur.fetchone()[0]
    cur.execute(
        f"""
        SELECT crew_id, name, year_in_school, school_year, safety_status, {grad_col} {lic_col}
               portfolio_seen, prior_set_experience, predicted_score
        FROM {target_table}
        ORDER BY predicted_score DESC,
                 {prefer_order}
                 {grad_order}
                 md5(%s || '|' || crew_id)
        LIMIT %s
        """,
        ((f"%;{prefer};%",) if prefer else ()) + (seed, limit),
    )
    columns = [desc[0] for desc in cur.description]
    rows = [dict(zip(columns, row)) for row in cur.fetchall()]
    cur.close()
    return eligible_count, rows


def build_eligible_candidates_table(conn, post, target_table="eligible_candidates", candidates=None):
    """Stage 1. Filter feasible students into target_table. Returns those rows.

    conn=None skips Postgres and filters `candidates` (or post['candidates']) in Python.
    """
    target_table = _table(target_table)
    if conn is None:
        return _filter_rows(list(candidates or post.get("candidates") or []), post)
    _materialize(conn, post, target_table)
    cur = conn.cursor()
    cur.execute(f"SELECT * FROM {target_table}")
    columns = [desc[0] for desc in cur.description]
    rows = [dict(zip(columns, row)) for row in cur.fetchall()]
    cur.close()
    return rows


def rank_post(conn, post, target_table="eligible_candidates", candidates=None, top_n=TOP_N):
    """Stage 1 then Stage 2. Top 10 by predicted_score, with eligible_count."""
    target_table = _table(target_table)
    needs_safety = safety_required(post)
    seed = shuffle_seed(post)
    if conn is None:
        pool = build_eligible_candidates_table(conn, post, target_table, candidates=candidates)
        ranked = []
        for row in pool:
            score = predicted_score(row.get("portfolio_seen"), row.get("prior_set_experience"))
            item = dict(row)
            item["year_in_school"] = current_year_in_school(item.get("grad_year"), item.get("year_in_school"))
            item["school_year"] = _school_year(item["year_in_school"])
            item["predicted_score"] = score
            item["score"] = score
            if not item.get("name"):
                item["name"] = f"{item.get('first_name', '')} {item.get('last_name', '')}".strip()
            ranked.append(item)
        ranked.sort(key=lambda row: (
            -row["predicted_score"],
            0 if (_is_driver(post) and "pos_driver" in str(row.get("positions") or "").split(";")) else 1,
            _grad_order(row.get("grad_year")),
            _shuffle_key(seed, row.get("crew_id")),
        ))
        top = ranked[:top_n]
        eligible_count = len(ranked)
    else:
        build_eligible_candidates_table(conn, post, target_table)
        _score_table(conn, target_table)
        eligible_count, top = _fetch_ranked(conn, target_table, top_n, seed, "pos_driver" if _is_driver(post) else None)
        for row in top:
            row["year_in_school"] = current_year_in_school(row.get("grad_year"), row["year_in_school"])
            row["school_year"] = _school_year(row["year_in_school"])
            row["predicted_score"] = float(row["predicted_score"])
            row["score"] = row["predicted_score"]
            row["portfolio_seen"] = int(row["portfolio_seen"] or 0)
            row["prior_set_experience"] = int(row["prior_set_experience"] or 0)
    return {
        "action": "ranked_top_10",
        "eligible_count": eligible_count,
        "filtered_table_name": target_table,
        "safety_filter_applied": needs_safety,
        "recommended_crew": top,
    }
