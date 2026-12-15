"""Rank eligible crew for a posted role with the fitted OLS regression.

No pandas and no scikit-learn. Every posted role is filtered to people who
want that position. On a class shoot, Tisch key positions also require
completed FMTV-UT 101 safety training. Everyone who remains is scored

    7.5095 + 1.5415 * portfolio_seen + 0.8298 * prior_set_experience

and the top 10 are returned, highest score first.
"""

# Fitted in fit_regression.py (statsmodels OLS, Model A, 29 survey hires).
# y = performance rating (1-10). Both x's are 0/1.
FITTED_WEIGHTS = {
    "intercept": 7.5095,
    "portfolio_seen": 1.5415,
    "prior_set_experience": 0.8298,
}

# Posted role label -> directory position columns that count as interested.
ROLE_TO_POSITIONS = {
    "AD": ["pos_assistant_director"],
    "Camera_AC": ["pos_1st_camera_assistant", "pos_2nd_camera_assistant"],
    "Post_Color": ["pos_vfx_colorist"],
    "Art_Dept": ["pos_art_assistant", "pos_art_director", "pos_production_designer"],
    "BTS_Photo": ["pos_photo_bts"],
    "Grip_Electric": ["pos_grip", "pos_key_grip", "pos_gaffer"],
    "Post_Audio_Music": ["pos_sound", "pos_music_composer"],
    "Production_Sound": ["pos_sound"],
    "DP": ["pos_director_of_photography"],
    # The directory has no driver / license field; PAs are the closest pool.
    "Driver": ["pos_production_assistant"],
    "Hair_Makeup": ["pos_hair_makeup_wardrobe"],
    "UPM": ["pos_upm_line_producer"],
}

# Tisch rule: on class projects these key positions require completed safety training.
# The directory's "Assistant Director" is treated as 1st AD.
SAFETY_REQUIRED_POSITIONS = {
    "pos_producer",
    "pos_assistant_director",
    "pos_director_of_photography",
    "pos_gaffer",
    "pos_key_grip",
}

YEAR_ORDER = {"Senior": 4, "Junior": 3, "Sophomore": 2, "Freshman": 1}
TOP_N = 10


def _flag(value):
    if isinstance(value, str):
        return 1.0 if value.strip().lower() in {"1", "true", "yes", "y"} else 0.0
    return 1.0 if value else 0.0


def is_curricular(role_dict):
    """Class shoots require the safety rule. Independent projects do not."""
    return role_dict.get("Project_Type") not in (None, "", "Independent")


def positions_for(role_dict):
    """Directory columns for this posting. Position narrows a broad role label."""
    if role_dict.get("Position"):
        return [role_dict["Position"]]
    return ROLE_TO_POSITIONS.get(role_dict["Role_Hired"], [])


def eligible_candidates(role_dict, candidates):
    positions = positions_for(role_dict)
    needs_safety = is_curricular(role_dict) and bool(positions) and all(
        p in SAFETY_REQUIRED_POSITIONS for p in positions
    )
    out = []
    for candidate in candidates:
        if not any(_flag(candidate.get(p)) for p in positions):
            continue
        if needs_safety and candidate.get("safety_status") != "Completed":
            continue
        out.append(candidate)
    return out, needs_safety


def score_candidate(candidate):
    """Predicted performance rating from the fitted regression."""
    weights = FITTED_WEIGHTS
    return (
        weights["intercept"]
        + weights["portfolio_seen"] * _flag(candidate.get("portfolio_seen"))
        + weights["prior_set_experience"] * _flag(candidate.get("prior_set_experience"))
    )


def recommend_crew(role_dict, candidates, top_n=TOP_N):
    """Filter eligible crew, score them, and return the top 10."""
    pool, safety_filter = eligible_candidates(role_dict, list(candidates or []))
    scored = [dict(candidate, score=round(score_candidate(candidate), 4)) for candidate in pool]
    scored.sort(key=lambda candidate: (
        -candidate["score"],
        -_flag(candidate.get("prior_set_experience")),
        -YEAR_ORDER.get(candidate.get("year_in_school"), 0),
        str(candidate.get("crew_id")),
    ))
    return {
        "action": "ranked_top_10",
        "eligible_count": len(pool),
        "safety_filter_applied": safety_filter,
        "recommended_crew": scored[:top_n],
    }
