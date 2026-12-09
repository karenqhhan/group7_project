"""Model 2: route a posted role to an availability filter or a ranked shortlist.

No pandas and no scikit-learn. Tier 2 and Tier 3 use a linear score whose
weights are placeholders for a partner's fitted regression coefficients.
"""

from difficulty_tree import predict_role_tier

# PLACEHOLDER weights. Replace each number with the fitted regression coefficient.
PLACEHOLDER_WEIGHTS = {
    "intercept": 0.0,
    "performance_rating": 1.0,
    "would_hire_again": 1.0,
    "ease_of_finding": 0.5,
    "flaked_last_minute": -1.0,
    "same_role": 1.0,
}


def _number(value):
    if value is None or value == "":
        return 0.0
    return float(value)


def _yes(value):
    if isinstance(value, str):
        return 1.0 if value.strip().lower() in {"1", "true", "yes", "y"} else 0.0
    return 1.0 if value else 0.0


def _is_available(candidate):
    return _yes(candidate.get("available")) == 1.0


def score_candidate(candidate, role_dict):
    """Score one candidate. Every coefficient in PLACEHOLDER_WEIGHTS is temporary."""
    weights = PLACEHOLDER_WEIGHTS
    posted_role = role_dict.get("Role_Hired")
    candidate_role = candidate.get("role_hired", candidate.get("Role_Hired"))
    same_role = 1.0 if candidate_role == posted_role else 0.0
    return (
        weights["intercept"]
        + weights["performance_rating"] * _number(candidate.get("performance_rating"))
        + weights["would_hire_again"] * _yes(candidate.get("would_hire_again"))
        + weights["ease_of_finding"] * _number(candidate.get("ease_of_finding"))
        + weights["flaked_last_minute"] * _yes(candidate.get("flaked_last_minute"))
        + weights["same_role"] * same_role
    )


def recommend_crew(role_dict, candidates):
    """Tier 1 returns available candidates. Tier 2 and Tier 3 return the top 10 scores."""
    predicted_tier, _probabilities = predict_role_tier(role_dict)
    candidates = list(candidates or [])
    if predicted_tier == "Tier 1":
        return [candidate for candidate in candidates if _is_available(candidate)]

    ranked = sorted(
        candidates,
        key=lambda candidate: score_candidate(candidate, role_dict),
        reverse=True,
    )
    shortlist = []
    for candidate in ranked[:10]:
        row = dict(candidate)
        row["score"] = score_candidate(candidate, role_dict)
        shortlist.append(row)
    return shortlist
