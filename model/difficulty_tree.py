"""Model 1: fitted depth-3 difficulty tree, written as plain if/else rules.

No pandas and no scikit-learn. The splits and leaf probabilities are the
training-set counts from tree_b (max_depth=3, random_state=42).
"""

# Easier-to-fill roles are 1. Hardest-to-fill specialized roles are 3.
ROLE_SKILL_LEVEL = {
    "AD": 1,
    "Camera_AC": 1,
    "Post_Color": 1,
    "Art_Dept": 2,
    "BTS_Photo": 2,
    "Grip_Electric": 2,
    "Post_Audio_Music": 2,
    "Production_Sound": 2,
    "DP": 3,
    "Driver": 3,
    "Hair_Makeup": 3,
    "UPM": 3,
}

_TIER_LABELS = ("Tier 1", "Tier 2", "Tier 3")


def _as_probabilities(tier_1, tier_2, tier_3):
    probabilities = (tier_1, tier_2, tier_3)
    named = {
        label: probability
        for label, probability in zip(_TIER_LABELS, probabilities)
    }
    predicted_tier = _TIER_LABELS[probabilities.index(max(probabilities))]
    return predicted_tier, named


def predict_role_tier(role_dict):
    """Return (predicted_tier, tier_probabilities) for one posted role.

    role_dict uses Role_Hired, Daily_Hours, Project_Type, and Crew_Size.
    Role_Skill_Level is looked up from Role_Hired. Project_Type matters only
    for the Senior_Workshop leaf: both sides predict Tier 1, with different
    training counts (4 and 2 versus 3 and 1).
    """
    skill = float(ROLE_SKILL_LEVEL[role_dict["Role_Hired"]])
    daily_hours = float(role_dict["Daily_Hours"])

    if skill <= 2.50:
        if daily_hours <= 9.00:
            return _as_probabilities(0.0, 1.0, 0.0)
        # Project_Type_Senior_Workshop <= 0.50 is every other project type.
        if role_dict.get("Project_Type") == "Senior_Workshop":
            return _as_probabilities(0.75, 0.0, 0.25)
        return _as_probabilities(4.0 / 6.0, 2.0 / 6.0, 0.0)

    if daily_hours <= 11.50:
        return _as_probabilities(0.0, 0.0, 1.0)
    if float(role_dict["Crew_Size"]) <= 10.50:
        return _as_probabilities(0.0, 1.0, 0.0)
    return _as_probabilities(0.0, 0.0, 1.0)


if __name__ == "__main__":
    import csv
    from pathlib import Path

    # tree_b.predict / predict_proba on crewing_tree_data-v2.csv, file order.
    # tree_b was fit on the stratified 70% training rows only.
    expected = [
        ("R1_H1", "Tier 2", (0.0, 1.0, 0.0)),
        ("R1_H2", "Tier 1", (4.0 / 6.0, 2.0 / 6.0, 0.0)),
        ("R1_H3", "Tier 2", (0.0, 1.0, 0.0)),
        ("R2_H1", "Tier 3", (0.0, 0.0, 1.0)),
        ("R2_H2", "Tier 1", (0.75, 0.0, 0.25)),
        ("R2_H3", "Tier 1", (0.75, 0.0, 0.25)),
        ("R3_H1", "Tier 1", (4.0 / 6.0, 2.0 / 6.0, 0.0)),
        ("R3_H2", "Tier 3", (0.0, 0.0, 1.0)),
        ("R3_H3", "Tier 1", (4.0 / 6.0, 2.0 / 6.0, 0.0)),
        ("R4_H1", "Tier 2", (0.0, 1.0, 0.0)),
        ("R4_H2", "Tier 3", (0.0, 0.0, 1.0)),
        ("R4_H3", "Tier 2", (0.0, 1.0, 0.0)),
        ("R5_H1", "Tier 1", (4.0 / 6.0, 2.0 / 6.0, 0.0)),
        ("R5_H2", "Tier 1", (4.0 / 6.0, 2.0 / 6.0, 0.0)),
        ("R6_H1", "Tier 3", (0.0, 0.0, 1.0)),
        ("R6_H2", "Tier 3", (0.0, 0.0, 1.0)),
        ("R6_H3", "Tier 1", (4.0 / 6.0, 2.0 / 6.0, 0.0)),
        ("R7_H1", "Tier 2", (0.0, 1.0, 0.0)),
        ("R7_H2", "Tier 1", (4.0 / 6.0, 2.0 / 6.0, 0.0)),
        ("R7_H3", "Tier 1", (4.0 / 6.0, 2.0 / 6.0, 0.0)),
        ("R8_H1", "Tier 3", (0.0, 0.0, 1.0)),
        ("R8_H2", "Tier 1", (0.75, 0.0, 0.25)),
        ("R8_H3", "Tier 1", (0.75, 0.0, 0.25)),
        ("R9_H1", "Tier 2", (0.0, 1.0, 0.0)),
        ("R9_H2", "Tier 2", (0.0, 1.0, 0.0)),
        ("R9_H3", "Tier 3", (0.0, 0.0, 1.0)),
        ("R10_H1", "Tier 2", (0.0, 1.0, 0.0)),
        ("R10_H2", "Tier 2", (0.0, 1.0, 0.0)),
        ("R10_H3", "Tier 2", (0.0, 1.0, 0.0)),
    ]
    csv_path = Path(__file__).resolve().parent / "crewing_tree_data-v2.csv"
    with csv_path.open(newline="") as handle:
        rows = list(csv.DictReader(handle))
    if len(rows) != len(expected):
        raise SystemExit(f"expected 29 rows, found {len(rows)}")

    mismatches = []
    for row, (row_id, tier, probs) in zip(rows, expected):
        if row["ID"] != row_id:
            mismatches.append(f"{row['ID']}: file order is not {row_id}")
            continue
        predicted, probabilities = predict_role_tier(row)
        got = tuple(probabilities[label] for label in _TIER_LABELS)
        if predicted != tier or any(abs(a - b) > 1e-9 for a, b in zip(got, probs)):
            mismatches.append(
                f"{row_id}: got {(predicted, got)}, tree_b.predict was {(tier, probs)}"
            )
    if mismatches:
        raise SystemExit("\n".join(mismatches))
    print(f"predict_role_tier matched tree_b.predict on all {len(rows)} rows")
