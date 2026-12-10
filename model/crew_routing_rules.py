"""v2 routing: posted role -> difficulty tier (Model 1) -> crew list (Model 2).

No pandas and no scikit-learn, so the Flask app can import it directly.

  Tier 1        everyone eligible, in a fresh random order (no skill ranking needed)
  Tier 2 / 3    everyone eligible, scored by the fitted regression, top 10

"Eligible" = interested in the posted role in the UGFTV directory, and, on curricular
projects, safety training completed for the key roles named by Tisch.

candidates are rows of the cleaned directory (ugftv_crew_railway.csv / Postgres table):
dicts with crew_id, year_in_school, safety_status, portfolio_seen,
prior_set_experience and the pos_* 0/1 columns.
"""

import random

from difficulty_tree import predict_role_tier

# Fitted in fit_regression.py (statsmodels OLS on 29 survey hires, Model A).
# y = performance rating (1-10). Both x's are 0/1.
FITTED_WEIGHTS = {
    "intercept": 7.5095,
    "portfolio_seen": 1.5415,
    "prior_set_experience": 0.8298,
}

# Tree role label -> directory position columns that count as "interested".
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

# Tisch rule (UGFTV form): on curricular projects these KEY positions require
# FMTV-UT 101 Production Safety & Set Protocol to be completed.
# The directory's "Assistant Director" is treated as 1st AD.
SAFETY_REQUIRED_POSITIONS = {
    "pos_producer", "pos_assistant_director", "pos_director_of_photography",
    "pos_gaffer", "pos_key_grip",
}

YEAR_ORDER = {"Senior": 4, "Junior": 3, "Sophomore": 2, "Freshman": 1}
TOP_N = 10


def _flag(value):
    if isinstance(value, str):
        return 1.0 if value.strip().lower() in {"1", "true", "yes", "y"} else 0.0
    return 1.0 if value else 0.0


def is_curricular(role_dict):
    return role_dict.get("Project_Type") not in (None, "", "Independent")


def positions_for(role_dict):
    """Directory columns for this posting. An optional exact 'Position' (e.g.
    'pos_gaffer') narrows a broad tree role like Grip_Electric."""
    if role_dict.get("Position"):
        return [role_dict["Position"]]
    return ROLE_TO_POSITIONS.get(role_dict["Role_Hired"], [])


def eligible_candidates(role_dict, candidates):
    positions = positions_for(role_dict)
    needs_safety = is_curricular(role_dict) and all(
        p in SAFETY_REQUIRED_POSITIONS for p in positions
    )
    out = []
    for c in candidates:
        if not any(_flag(c.get(p)) for p in positions):
            continue
        if needs_safety and c.get("safety_status") != "Completed":
            continue
        out.append(c)
    return out, needs_safety


def score_candidate(candidate):
    """Predicted performance rating from the fitted regression."""
    w = FITTED_WEIGHTS
    return (
        w["intercept"]
        + w["portfolio_seen"] * _flag(candidate.get("portfolio_seen"))
        + w["prior_set_experience"] * _flag(candidate.get("prior_set_experience"))
    )


def recommend_crew(role_dict, candidates, top_n=TOP_N):
    """One call for CrewCall. Returns tier, probabilities, action, and the crew list."""
    tier, probabilities = predict_role_tier(role_dict)
    pool, safety_filter = eligible_candidates(role_dict, list(candidates or []))

    if tier == "Tier 1":
        crew = [dict(c) for c in pool]
        random.shuffle(crew)
        action = "shuffled_eligible_list"
    else:
        scored = [dict(c, score=round(score_candidate(c), 2)) for c in pool]
        scored.sort(key=lambda c: (
            -c["score"],
            -_flag(c.get("prior_set_experience")),
            -YEAR_ORDER.get(c.get("year_in_school"), 0),
            str(c.get("crew_id")),
        ))
        crew = scored[:top_n]
        action = "ranked_top_10"

    return {
        "predicted_tier": tier,
        "tier_probabilities": probabilities,
        "action": action,
        "eligible_count": len(pool),
        "safety_filter_applied": safety_filter,
        "recommended_crew": crew,
    }


if __name__ == "__main__":
    # End-to-end check on the cleaned directory: python crew_routing_rules.py <ugftv_crew_railway.csv>
    import csv
    import sys

    with open(sys.argv[1], newline="") as fh:
        directory = list(csv.DictReader(fh))
    samples = [
        {"Role_Hired": "DP", "Project_Type": "Senior_Workshop", "Daily_Hours": 10, "Crew_Size": 11},
        {"Role_Hired": "DP", "Project_Type": "Independent", "Daily_Hours": 10, "Crew_Size": 11},
        {"Role_Hired": "Grip_Electric", "Position": "pos_gaffer", "Project_Type": "Junior_Intermediate",
         "Daily_Hours": 8, "Crew_Size": 10},
        {"Role_Hired": "AD", "Project_Type": "Junior_Intermediate", "Daily_Hours": 12, "Crew_Size": 10},
    ]
    for role in samples:
        r = recommend_crew(role, directory)
        print(f"\n{role}\n  -> {r['predicted_tier']} ({r['action']}), eligible {r['eligible_count']}, "
              f"safety filter {r['safety_filter_applied']}")
        for c in r["recommended_crew"][:5]:
            print(f"     {c['crew_id']}  {c['year_in_school']:9s} safety={c['safety_status']:13s} "
                  f"portfolio={c['portfolio_seen']} exp={c['prior_set_experience']} score={c.get('score', '-')}")
