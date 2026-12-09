# v2 model integration

## Section 1: What these two files do (3 sentences)

`difficulty_tree.py` is Model 1: the fitted depth-3 decision tree written as plain if/else rules, so a posted role becomes a difficulty tier and three class probabilities with no pandas and no scikit-learn. `crew_routing_rules.py` is Model 2: it calls that tree, returns the candidates marked available when the tier is Tier 1, and otherwise scores every candidate with a linear formula and returns the top 10. The two files are what the Flask app should call instead of loading the training notebook or scikit-learn at request time.

## Section 2: Files to copy (difficulty_tree.py, crew_routing_rules.py, INTEGRATION.md into group7_project/model/)

Copy these three files from `group7_v2_model` into `group7_project/model/`:

- `difficulty_tree.py`
- `crew_routing_rules.py`
- `INTEGRATION.md`

Leave `group7_project/model/model.py` in place. That file is the v1 k-means model and it imports scikit-learn. Do not import it from `app.py`.

## Section 3: The two functions (predict_role_tier and recommend_crew) with inputs, outputs, and small examples

`predict_role_tier(role_dict)` looks up `Role_Skill_Level` from `Role_Hired` and returns `(predicted_tier, tier_probabilities)`. The dict needs `Role_Hired` and `Daily_Hours`. `Project_Type` is used when skill level is 1 or 2 and daily hours are above 9. `Crew_Size` is used when skill level is 3 and daily hours are above 11.50. `Days`, `Total_Hours`, and `Grad_Year` are accepted and ignored by this depth-3 tree.

```python
predict_role_tier({
    "Role_Hired": "Art_Dept",
    "Project_Type": "Junior_Intermediate",
    "Days": 3,
    "Daily_Hours": 10,
    "Total_Hours": 30,
    "Crew_Size": 10,
    "Grad_Year": 2027,
})
# ("Tier 1", {"Tier 1": 0.6666666666666666, "Tier 2": 0.3333333333333333, "Tier 3": 0.0})
```

An AD on a 1-day Sophomore Sight & Sound shoot (`Daily_Hours` 8, `Total_Hours` 8, `Crew_Size` 6, `Grad_Year` 2029) returns Tier 2 with probabilities `0 / 1 / 0`. A DP on a 4-day Independent shoot (`Daily_Hours` 10, `Total_Hours` 40, `Crew_Size` 11, `Grad_Year` 2026) returns Tier 3 with probabilities `0 / 0 / 1`.

`recommend_crew(role_dict, candidates)` calls `predict_role_tier`. For Tier 1 it returns the candidates whose `available` flag is true, in the original order, with no score. For Tier 2 or Tier 3 it calls `score_candidate(candidate, role_dict)` and returns at most 10 candidates, highest score first. Each of those rows is a copy with a `score` key added.

`score_candidate` is a linear sum. Every coefficient in `PLACEHOLDER_WEIGHTS` is a stand-in. Replace each number with the fitted regression coefficient:

```text
score = intercept
      + performance_rating * performance_rating
      + would_hire_again * 1 if would_hire_again is Yes
      + ease_of_finding * ease_of_finding
      + flaked_last_minute * 1 if flaked_last_minute is Yes
      + same_role * 1 if candidate role_hired equals Role_Hired
```

With the current placeholder numbers (`0`, `1`, `1`, `0.5`, `-1`, `1`) and these three candidates:

- hire 1: DP, performance 8, would hire again Yes, ease 7, did not flake, available
- hire 2: AD, performance 5, would hire again No, ease 4, flaked, not available
- hire 3: Art Dept, performance 9, would hire again Yes, ease 6, did not flake, available

the Art Dept post returns hire 1 and hire 3. The DP post returns hire 1 (score 13.5), hire 3 (score 13.0), then hire 2 (score 6.0).

## Section 4: Where the data comes from (mapping role_dict and candidates fields to the exact Postgres tables and columns in group7_project/schema.sql)

`schema.sql` defines four tables: `productions`, `role_hires`, `sourcing_methods`, and `hire_sourcing_methods`. v2 does not read the sourcing tables. `productions.respondent_role` is the poster's own role and is not an input.

| Function field | Postgres source | Notes |
|---|---|---|
| `Role_Hired` | `role_hires.role_hired` | For a new post this is the role being requested. The tree turns it into `Role_Skill_Level` (1, 2, or 3). That number is not a column. |
| `Project_Type` | `productions.production_type` | Values must match the survey labels, including `Senior_Workshop`, `Junior_Intermediate`, `Sophomore_SightSound`, and `Independent`. |
| `Days` | `productions.shoot_days` | Not used by this depth-3 tree. |
| `Daily_Hours` | `productions.hours_per_day` | Used. |
| `Total_Hours` | `productions.total_shoot_hours` | Not used by this depth-3 tree. |
| `Crew_Size` | none | `schema.sql` has no crew-size column. The request body has to send it. The tree reads it only for skill level 3 when `Daily_Hours` is above 11.50. |
| `Grad_Year` | none | `schema.sql` has no grad-year column. The request body can send it. This tree does not split on it. |
| `candidates[].role_hired` | `role_hires.role_hired` | Compared with `Role_Hired` for the `same_role` term. |
| `candidates[].performance_rating` | `role_hires.performance_rating` | |
| `candidates[].would_hire_again` | `role_hires.would_hire_again` | Stored as text (`Yes` / `No`). |
| `candidates[].ease_of_finding` | `role_hires.ease_of_finding` | |
| `candidates[].flaked_last_minute` | `role_hires.flaked_last_minute` | Stored as text. |
| `candidates[].available` | none | `schema.sql` has no availability column. Tier 1 only returns rows where this flag is true. The handler below sets it in Python from `flaked_last_minute`, which is a stand-in, not a schema field. |
| `candidates[].hire_id` | `role_hires.hire_id` | Identity only. Not used by the score. |

## Section 5: Backend — update POST /api/predict in app.py to swap v2 in behind the existing /api/predict endpoint (returning predicted_tier, action, recommended_crew, while keeping segment and recommendation keys so existing clients don't break)

`app.py` today serves `GET /` and `GET /api/data` only. There is no `POST /api/predict` yet. Add the route below rather than importing `model/model.py`. That v1 file pulls in scikit-learn, and the Docker image does not install it. `segment` and `recommendation` stay in the JSON. If the client sends them, echo them. If it does not, return `null` for both so older clients still see the keys.

Add `request` to the Flask import. Put the model directory on `sys.path` once at startup:

```python
import sys
from pathlib import Path
from flask import Flask, render_template, jsonify, request

MODEL_DIR = Path(__file__).resolve().parent / "model"
if str(MODEL_DIR) not in sys.path:
    sys.path.insert(0, str(MODEL_DIR))
from difficulty_tree import predict_role_tier
from crew_routing_rules import recommend_crew

ACTIONS = {
    "Tier 1": "filter_database_by_availability",
    "Tier 2": "send_to_partner_regression_ranker",
    "Tier 3": "send_to_partner_regression_ranker",
}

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

@app.route("/api/predict", methods=["POST"])
def predict():
    body = request.get_json(force=True) or {}
    role = {
        "Role_Hired": body.get("Role_Hired"),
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
```

## Section 6: Frontend — update templates/index.html minimally (plain HTML/JS only) so users can input role/project details and see the v2 tier + recommended crew

Add one card under the existing survey table. No new libraries. The form posts the same field names the tree expects, then writes the tier, the action, and the returned crew into the page. `segment` and `recommendation` are shown when the JSON includes them.

```html
<div class="card">
    <h2>Route a posted role</h2>
    <form id="predict-form">
        <label>Role <input name="Role_Hired" value="DP" required></label>
        <label>Project type <input name="Project_Type" value="Independent" required></label>
        <label>Days <input name="Days" type="number" value="4" required></label>
        <label>Hours per day <input name="Daily_Hours" type="number" value="10" required></label>
        <label>Total hours <input name="Total_Hours" type="number" value="40" required></label>
        <label>Crew size <input name="Crew_Size" type="number" value="11" required></label>
        <label>Grad year <input name="Grad_Year" type="number" value="2026" required></label>
        <button type="submit">Predict</button>
    </form>
    <div id="predict-result"></div>
</div>
<script>
    document.getElementById("predict-form").addEventListener("submit", function (event) {
        event.preventDefault();
        const fields = Object.fromEntries(new FormData(event.target).entries());
        ["Days", "Daily_Hours", "Total_Hours", "Crew_Size", "Grad_Year"].forEach(function (key) {
            fields[key] = Number(fields[key]);
        });
        fetch("/api/predict", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify(fields)
        })
        .then(function (res) { return res.json(); })
        .then(function (data) {
            const crew = (data.recommended_crew || []).map(function (person) {
                const score = person.score == null ? "" : " (" + person.score + ")";
                return "<li>" + (person.role_hired || "") + score + "</li>";
            }).join("");
            document.getElementById("predict-result").innerHTML =
                "<p><strong>" + data.predicted_tier + "</strong> — " + data.action + "</p>" +
                "<p>" + (data.segment || "") + " " + (data.recommendation || "") + "</p>" +
                "<ul>" + crew + "</ul>";
        });
    });
</script>
```

## Section 7: Packaging — verify Dockerfile / requirements.txt include model/ with no ML packages added

`Dockerfile` already copies the whole project after installing dependencies:

```dockerfile
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
```

Once the three files sit in `group7_project/model/`, `COPY . .` puts them in the image. Do not add a separate `COPY` and do not change that order.

The root `requirements.txt` is what the image installs: `Flask`, `psycopg2-binary`, `python-dotenv`, and `gunicorn`. It has no pandas, numpy, scikit-learn, or matplotlib. Leave it that way. `model/requirements.txt` lists those packages for fitting v1 locally. The Dockerfile does not install that file, and the v2 route must not start depending on it.

## Section 8: Test — local curl command and expected JSON response

From `group7_project`, after the files are copied and the route is added:

```bash
python app.py
```

The app listens on port 5001 unless `PORT` is set. This request sends its own candidate list, so the expected body does not depend on the database.

```bash
curl -s -X POST http://127.0.0.1:5001/api/predict \
  -H 'Content-Type: application/json' \
  -d '{
    "Role_Hired": "DP",
    "Project_Type": "Independent",
    "Days": 4,
    "Daily_Hours": 10,
    "Total_Hours": 40,
    "Crew_Size": 11,
    "Grad_Year": 2026,
    "segment": "Segment 3 (Scramble)",
    "recommendation": "Hand-picked shortlist of available, reviewed people",
    "candidates": [
      {"hire_id": 1, "role_hired": "DP", "performance_rating": 8, "would_hire_again": "Yes", "ease_of_finding": 7, "flaked_last_minute": "No", "available": true},
      {"hire_id": 2, "role_hired": "AD", "performance_rating": 5, "would_hire_again": "No", "ease_of_finding": 4, "flaked_last_minute": "Yes", "available": false},
      {"hire_id": 3, "role_hired": "Art_Dept", "performance_rating": 9, "would_hire_again": "Yes", "ease_of_finding": 6, "flaked_last_minute": "No", "available": true}
    ]
  }'
```

Expected JSON:

```json
{
  "action": "send_to_partner_regression_ranker",
  "predicted_tier": "Tier 3",
  "recommendation": "Hand-picked shortlist of available, reviewed people",
  "recommended_crew": [
    {
      "available": true,
      "ease_of_finding": 7,
      "flaked_last_minute": "No",
      "hire_id": 1,
      "performance_rating": 8,
      "role_hired": "DP",
      "score": 13.5,
      "would_hire_again": "Yes"
    },
    {
      "available": true,
      "ease_of_finding": 6,
      "flaked_last_minute": "No",
      "hire_id": 3,
      "performance_rating": 9,
      "role_hired": "Art_Dept",
      "score": 13.0,
      "would_hire_again": "Yes"
    },
    {
      "available": false,
      "ease_of_finding": 4,
      "flaked_last_minute": "Yes",
      "hire_id": 2,
      "performance_rating": 5,
      "role_hired": "AD",
      "score": 6.0,
      "would_hire_again": "No"
    }
  ],
  "segment": "Segment 3 (Scramble)",
  "tier_probabilities": {"Tier 1": 0.0, "Tier 2": 0.0, "Tier 3": 1.0}
}
```

Flask's `jsonify` sorts keys alphabetically. The scores use the placeholder weights, so they will change when those coefficients are replaced.
