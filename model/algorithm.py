"""Two-stage crew ranker: filter crew_directory, then score with the fitted OLS model.

Stage 1 writes the feasible students into a second Postgres table, eligible_candidates.
Stage 2 reads that table and keeps the top 10 by

    predicted_score = round(7.5095 + 1.5415 * portfolio_seen + 0.8298 * prior_set_experience, 2)

No pandas and no scikit-learn. Pass conn=None to filter an in-memory directory instead.
"""

import re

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
    # The directory has no driver column. PAs are the closest opted-in pool.
    "Driver": ["pos_driver", "pos_production_assistant"],
    "Hair_Makeup": ["pos_hair_makeup_wardrobe"],
    "UPM": ["pos_upm_line_producer"],
}

# Key department roles that require FMTV-UT 101 even on a non-class shoot.
SAFETY_REQUIRED_POSITIONS = {
    "pos_producer",
    "pos_assistant_director",
    "pos_director_of_photography",
    "pos_gaffer",
    "pos_key_grip",
}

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


def positions_for(post):
    """Directory tokens this posting accepts. PA is the production-assistant column."""
    if post.get("Position"):
        return [post["Position"]]
    role = str(post.get("Role_Hired") or post.get("Role_Text") or "").strip()
    if role.lower() in {"pa", "production assistant"}:
        return ["pos_production_assistant"]
    return list(ROLE_TO_POSITIONS.get(role, []))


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
    return is_class_shoot(post) or any(pos in SAFETY_REQUIRED_POSITIONS for pos in positions)


def _shoot_year(post):
    for key in ("Grad_Year", "grad_year"):
        try:
            year = int(post.get(key))
        except (TypeError, ValueError):
            continue
        if 2000 <= year <= 2100:
            return year
    for key in ("end_date", "start_date"):
        text = str(post.get(key) or "")
        if len(text) >= 4 and text[:4].isdigit():
            return int(text[:4])
    return None


def _school_year(year_in_school):
    return YEAR_ORDER.get(year_in_school, 0)


def _opted_in(row, positions):
    tokens = set(filter(None, str(row.get("positions") or "").split(";")))
    for pos in positions:
        if _flag(row.get(pos)) or pos in tokens:
            return True
    return False


def _keeps_row(row, post, positions, needs_safety, shoot_year, license_tracked):
    if not positions or not _opted_in(row, positions):
        return False
    if needs_safety and row.get("safety_status") != "Completed":
        return False
    role = str(post.get("Role_Hired") or post.get("Role_Text") or "")
    if role.lower() == "driver" and license_tracked:
        licensed = row.get("has_license")
        if licensed is not None and not _flag(licensed):
            return False
    grad_year = row.get("grad_year")
    if shoot_year is not None and grad_year not in (None, ""):
        try:
            if int(grad_year) < shoot_year:
                return False
        except (TypeError, ValueError):
            pass
    return True


def _filter_rows(rows, post):
    positions = positions_for(post)
    needs_safety = safety_required(post)
    shoot_year = _shoot_year(post)
    license_tracked = any("has_license" in row for row in rows)
    kept = []
    for row in rows:
        if _keeps_row(row, post, positions, needs_safety, shoot_year, license_tracked):
            kept.append(dict(row))
    return kept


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


def _materialize(conn, post, target_table):
    """DROP and recreate target_table from crew_directory."""
    directory_cols = _columns(conn, "crew_directory")
    profile_cols = _columns(conn, "crew_profiles")
    user_cols = _columns(conn, "app_users")
    positions = positions_for(post)
    if not positions:
        raise ValueError("post has no Role_Hired / Position to filter on")
    needs_safety = safety_required(post)
    shoot_year = _shoot_year(post)
    role = str(post.get("Role_Hired") or post.get("Role_Text") or "")
    is_driver = role.lower() == "driver"
    license_on_directory = "has_license" in directory_cols
    license_on_profile = "has_license" in profile_cols
    grad_on_user = "grad_year" in user_cols

    join_profile = license_on_profile or "availability" in profile_cols
    join_user = grad_on_user
    select_extra = []
    joins = []
    where = []
    params = []

    role_clauses = []
    for pos in positions:
        role_clauses.append("(';' || COALESCE(d.positions, '') || ';') LIKE %s")
        params.append(f"%;{pos};%")
    where.append("(" + " OR ".join(role_clauses) + ")")

    if needs_safety:
        where.append("d.safety_status = 'Completed'")

    if is_driver and license_on_directory:
        where.append("d.has_license IS TRUE")
    elif is_driver and license_on_profile:
        # Unknown license (no matching profile) stays in. A recorded "no" does not.
        where.append("(p.email IS NULL OR p.has_license IS TRUE)")

    if shoot_year is not None and grad_on_user:
        where.append("(u.grad_year IS NULL OR u.grad_year >= %s)")
        params.append(shoot_year)

    if join_profile:
        joins.append("LEFT JOIN crew_profiles p ON p.email = d.email")
        if "has_license" in profile_cols:
            select_extra.append("p.has_license")
        if "availability" in profile_cols:
            select_extra.append("p.availability")
    if join_user:
        joins.append("LEFT JOIN app_users u ON u.email = d.email")
        if grad_on_user:
            select_extra.append("u.grad_year")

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


def _fetch_ranked(conn, target_table, limit):
    cur = conn.cursor()
    cur.execute(f"SELECT COUNT(*) FROM {target_table}")
    eligible_count = cur.fetchone()[0]
    cur.execute(
        f"""
        SELECT crew_id, name, year_in_school, school_year, safety_status,
               portfolio_seen, prior_set_experience, predicted_score
        FROM {target_table}
        ORDER BY predicted_score DESC, prior_set_experience DESC, school_year DESC, crew_id ASC
        LIMIT %s
        """,
        (limit,),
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
    if conn is None:
        pool = build_eligible_candidates_table(conn, post, target_table, candidates=candidates)
        ranked = []
        for row in pool:
            score = predicted_score(row.get("portfolio_seen"), row.get("prior_set_experience"))
            item = dict(row)
            item["school_year"] = _school_year(item.get("year_in_school"))
            item["predicted_score"] = score
            item["score"] = score
            if not item.get("name"):
                item["name"] = f"{item.get('first_name', '')} {item.get('last_name', '')}".strip()
            ranked.append(item)
        ranked.sort(key=lambda row: (
            -row["predicted_score"],
            -_flag(row.get("prior_set_experience")),
            -row["school_year"],
            str(row.get("crew_id")),
        ))
        top = ranked[:top_n]
        eligible_count = len(ranked)
    else:
        build_eligible_candidates_table(conn, post, target_table)
        _score_table(conn, target_table)
        eligible_count, top = _fetch_ranked(conn, target_table, top_n)
        for row in top:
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
