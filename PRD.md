# PRD: Hiring pattern and recommendation

An agent should implement or preserve this feature exactly. If the code already matches this document, leave it. Do not refit the model, restore the old dashboard, or redesign the page.

Course: TECH-UB 24, Group 7 (Karen, Nicholas, Avirul, Adriana).

## Repo

- Local path: `/Users/avirulislam/Desktop/team-app-repo`
- Team remote: `group7` → `https://github.com/karenqhhan/group7_project.git`
- Personal remote: `origin` → `https://github.com/avirulislam4/team-app-repo.git`
- Branch: `main`
- Spec baseline: `b74696a` (`Move frontend to React + Vite, served by Flask in production`)
- Live host: Railway, `https://team-app-repo-production.up.railway.app`

`README.md` still describes an older dashboard (`/api/productions`, `/api/role-stats`, `/api/recommend`, Shuffle Names). Those routes are not this feature. This file is the source of truth. Do not add those routes back unless the user asks.

## User and outcome

A student-film producer is posting a crew role. They check which search methods they have already used. The app assigns that profile to the nearest of three fitted hiring patterns and shows the matching recommendation.

The producer does not see distances, centroids, or anyone else's data. They see one pattern name and one recommendation sentence.

## What is already built

Keep this shape:

| Piece | Where | Role |
|---|---|---|
| Page | `frontend/src/App.jsx` | Sample table, five checkboxes, result line |
| Dev server | `frontend/` (Vite) | Proxies `/api` to Flask on port 5001 |
| API and model | `app.py` | Serves `frontend/dist` in production; `GET /api/data`; `POST /api/predict` |
| Database | Postgres via `DATABASE_URL` | Only the sample table reads it |
| Deploy | `Dockerfile` | Node builds the frontend, then gunicorn serves Flask and `frontend/dist` |

The recommendation does not query the database. A dead database must not block the form.

## Screen

One page, no router, no extra views.

1. Heading: `Database Sample (role_hires)`.
2. A bordered table with columns `role_hired` and `would_hire_again`. Rows come from `GET /api/data` on load. An empty or failed response leaves the body empty. Do not show an error banner.
3. A horizontal rule.
4. Heading: `New Job Post: Past Search Methods Used`.
5. Five checkboxes, all unchecked on load, in this order:

| Checkbox id | Label |
|---|---|
| `classmates` | Asking Classmates |
| `already_know` | Asking Someone You Already Know |
| `worked_before` | Asking Someone You've Worked With |
| `insta_iso` | Instagram ISOs ("In Search Of") |
| `peer_rec` | Word-of-mouth / Peer Recommendations |

6. Button: `Get Hiring Pattern & Recommendation`.
7. A paragraph under the form. Empty until a successful submit. Then exactly:

```text
Pattern: {segment} -> Recommendation: {recommendation}
```

`segment` and `recommendation` are the JSON fields from `POST /api/predict`. Use `->`, not an arrow character.

Submitting posts the five ids as `1` when checked and `0` when not. Do not send labels. Do not clear the checkboxes after submit.

## API

### `GET /api/data`

Query:

```sql
SELECT role_hired, would_hire_again FROM role_hires LIMIT 3;
```

Response: a JSON array, in query order:

```json
[
  {"role_hired": "Director of Photography", "would_hire_again": "Yes"}
]
```

No auth. Do not add pagination, filters, or more columns.

### `POST /api/predict`

Content type: `application/json`.

Body keys, in model order. Missing keys are `0`. Checked values are numeric `0` or `1`.

```json
{
  "classmates": 0,
  "already_know": 1,
  "worked_before": 1,
  "insta_iso": 0,
  "peer_rec": 0
}
```

Response:

```json
{
  "segment": "Segment 1 (Trusted network)",
  "recommendation": "Re-book: people they have worked with, and people those crew members recommend"
}
```

`segment` format is `{Segment N} ({name})`. Do not return the distance.

## Model (frozen)

This is k-means, k=3, already fit on all 29 hires. Do not import scikit-learn. Do not refit. Do not change k, feature order, means, scales, centroids, names, or recommendation sentences.

Features, in order:

1. Asking Classmates → `classmates`
2. Asking Someone You Already Know → `already_know`
3. Asking Someone You've Worked With → `worked_before`
4. Instagram ISOs ("In Search Of") → `insta_iso`
5. Word-of-mouth / Peer Recommendations → `peer_rec`

Standardize with the training mean and population standard deviation, then assign the nearest centroid in that standardized space (Euclidean). Standardize the centroids with the same scaler before measuring distance.

Means (`13/29`, `18/29`, `13/29`, `11/29`, `15/29`):

```text
[0.4482758620689655, 0.6206896551724138, 0.4482758620689655, 0.3793103448275862, 0.5172413793103449]
```

Scales:

```text
[0.4973409596506711, 0.4853471611703267, 0.4973409596506711, 0.4853471611703267, 0.4997023181667851]
```

Unscaled centroids:

| Segment | Name | Centroid `[classmates, already_know, worked_before, insta_iso, peer_rec]` | Recommendation |
|---|---|---|---|
| Segment 1 | Trusted network | `[0.0, 0.82, 0.55, 0.0, 0.0]` | Re-book: people they have worked with, and people those crew members recommend |
| Segment 2 | Open search | `[0.5, 0.1, 0.0, 0.8, 0.8]` | Feed of new people who fit the role |
| Segment 3 | Scramble | `[1.0, 1.0, 0.88, 0.38, 0.88]` | Hand-picked shortlist of available, reviewed people |

Ties keep the first minimum. Compare in the order Segment 1, Segment 2, Segment 3.

## Known results

These are the acceptance cases. A change that moves any of them is wrong.

| Input `[classmates, already_know, worked_before, insta_iso, peer_rec]` | `segment` | `recommendation` |
|---|---|---|
| `[0, 0, 0, 0, 0]` | Segment 1 (Trusted network) | Re-book: people they have worked with, and people those crew members recommend |
| `[0, 1, 1, 0, 0]` | Segment 1 (Trusted network) | Re-book: people they have worked with, and people those crew members recommend |
| `[1, 0, 0, 1, 1]` | Segment 2 (Open search) | Feed of new people who fit the role |
| `[0, 0, 0, 1, 0]` | Segment 2 (Open search) | Feed of new people who fit the role |
| `[1, 0, 0, 0, 0]` | Segment 2 (Open search) | Feed of new people who fit the role |
| `[1, 1, 1, 0, 1]` | Segment 3 (Scramble) | Hand-picked shortlist of available, reviewed people |
| `[1, 1, 1, 1, 1]` | Segment 3 (Scramble) | Hand-picked shortlist of available, reviewed people |

## Run and check

Local dev uses two processes. Flask:

```bash
source venv/bin/activate
python app.py
```

That listens on port 5001. Frontend:

```bash
cd frontend && npm install && npm run dev
```

Open the Vite URL (http://localhost:5173). Confirm:

- The five checkboxes render in the order above, unchecked.
- Submit with "Asking Someone You Already Know" and "Asking Someone You've Worked With" checked, and the other three unchecked. The paragraph must be the Segment 1 sentence from the table above.
- Submit with classmates, Instagram ISOs, and peer recommendations checked. The paragraph must be the Segment 2 sentence.
- Submit with every box except Instagram ISOs checked. The paragraph must be the Segment 3 sentence.
- `POST /api/predict` with no database running still returns JSON. `GET /api/data` may fail if `DATABASE_URL` is missing or Railway refuses the connection. That is acceptable. Do not invent rows.

Production path: `cd frontend && npm run build`, then open http://localhost:5001. Flask serves `frontend/dist`. The same three submits must pass.

Do not commit `.env`, `venv/`, `node_modules/`, or `frontend/dist/`. Do not print or copy `DATABASE_URL` into this file, the README, or a commit.

## Out of scope

- Refitting k-means, changing k, or loading a new training file into the prediction path.
- The old productions dashboard, role stats, Shuffle Names, or `/api/recommend`.
- A separate backend package, a second server, or replacing Flask or Vite.
- Auth, accounts, saving the job post, or listing real crew to book.
- Styling beyond the current plain headings, bordered table, and form. Do not restyle unless the user asks.

## Done

- `POST /api/predict` matches every row in Known results.
- The page shows the sample table and the five checkboxes, and the result line uses the exact `Pattern: ... -> Recommendation: ...` format.
- `GET /` serves the built React app in production. Vite still proxies `/api` to port 5001 in development.
- Fitted constants in `app.py` are unchanged.
- `.env` is not in the diff.
