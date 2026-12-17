# CrewCall: crew finder for NYU student film (Flask + Postgres on Railway)

TECH-UB 24 · Group 7: Karen, Nicholas, Avirul, Adriana

CrewCall helps student producers fill crew roles. **Browser (React app in `frontend/`) → Flask (`app.py`) → Postgres on Railway.**

## How a role gets its top 10 (`model/algorithm.py`)

When a producer posts a role, `/api/predict` calls `rank_post()`:

1. **Filter (feasibility).** From `crew_directory`, keep only people who can actually take the job:
   1. they listed the posted position as a role they want;
   2. key roles (Producer, 1st AD, DP, Gaffer, Key Grip) on class shoots: FMTV-UT 101 completed (Tisch rule);
   3. they are still a student on the last shoot day (graduation is taken as May 31 of `grad_year`);
   4. they are not already booked on another shoot with overlapping dates;
   5. they have a driver's license, on Driver posts or any post the producer marks "needs a driver's license" (people who said no are removed; blanks stay in). The survey has no driver column, so Driver posts also take PAs, and people who picked Driver rank first on ties;
   6. the posted hours per day are within the most they will work;
   7. every weekday of the shoot is a day they are available;
   8. the posted pay per day meets their minimum day rate (0 = will work unpaid);
   9. they can work in the post's location.

   Rules 5–9 use profile fields (`has_license`, `max_daily_hours`, `available_days`, `min_day_rate`, `work_locations`) that are blank until people fill them in. A blank field keeps the person in, so these rules start filtering as profiles are updated.

   The people who pass are written to the Postgres table `eligible_candidates`.
2. **Score.** Every eligible person gets a predicted performance rating from the fitted regression:

   `predicted_score = 7.5095 + 1.5415 × portfolio_seen + 0.8298 × prior_set_experience`

   The coefficients come from `fit_regression.py` in [group7_v2_model](https://github.com/ae3033-ship-it/group7_v2_model) (OLS on 29 rated survey hires).
3. **Rank.** Sort by score and return the top 10 with the eligible count. Equal scores go to the older student (earlier grad year), then a shuffle seeded by the post: the same post always gets the same list, and different posts break ties differently.

## Files

| File | Purpose |
|---|---|
| `app.py` | Flask backend: API routes, role and project matching, serves the built frontend |
| `model/algorithm.py` | The recommender: feasibility filter, regression score, top 10 |
| `features.py`, `features_schema.sql` | App features: accounts, profiles, postings, applications, messages, reviews |
| `crew_schema.sql`, `load_crew.py` | Table `crew_directory` and its one-time loader (the CSV is personal data and is not committed) |
| `schema.sql`, `deploy_db.py`, `database/database/*.csv` | Producer-survey tables and their loader |
| `frontend/` | React + Vite frontend (`src/App.jsx`). In development Vite proxies `/api` to Flask; in production Flask serves the built `frontend/dist` |
| `requirements.txt` | flask, psycopg2-binary, python-dotenv, gunicorn |
| `Dockerfile` | Two-stage build: Node builds the React app, then python:3.10-slim installs requirements, copies in `frontend/dist` and runs gunicorn on `0.0.0.0:$PORT` |
| `.env.example` | Template for your local `.env` (the real `.env` is git-ignored and never committed) |

## Endpoints

| Route | What it does |
|---|---|
| `GET /` | Serves the built React app (`frontend/dist/index.html`) |
| `POST /api/predict` | Posted role → feasibility filter → regression score → top 10 (`model/algorithm.py`) |
| `GET /api/options` | Role and project-type values the post form suggests |
| `GET /api/stats` | Landing-page numbers from `crew_directory` |
| `GET /api/crew/<crew_id>` | One directory profile |
| `GET /api/data` | Connection check: three rows from the survey tables |
| `/api/verify/*`, `/api/account`, `/api/me`, `/api/profile`, `/api/producer/verify` | Accounts, NYU email and producer verification, profiles (`features.py`) |
| `/api/postings/*`, `/api/me/applications`, `/api/me/interests` | Crew calls, applications, booking |
| `/api/dms/*`, `/api/inbox`, `/api/crew/<crew_id>/reviews` | Messages and reviews |

## Step 0 — Workspace setup & Git protection

```bash
git init
python3 -m venv venv
source venv/bin/activate
echo ".env" >> .gitignore
echo "venv/" >> .gitignore
touch .env
git status          # .env must NOT be listed
```

## Step 1 — Database provisioning & schema

1. Railway → **+ New Project → Deploy PostgreSQL**.
2. Postgres card → **Add Public Access** → copy `DATABASE_PUBLIC_URL`.
3. In `.env`: `DATABASE_URL=<the DATABASE_PUBLIC_URL>`
4. `schema.sql` holds the CREATE TABLE statements (multi-valued columns split into bridge tables).

## Step 2 — Seed the database & run locally

Seed the database once:

```bash
source venv/bin/activate
pip install -r requirements.txt
python deploy_db.py     # creates tables, loads the data, prints row counts
```

### Run locally

Use two terminals. You need Node.js 20.19+ (or 22.12+) for the frontend.

**Terminal 1 — backend (Flask API on port 5001):**

```bash
source venv/bin/activate
python app.py
```

**Terminal 2 — frontend (Vite dev server):**

```bash
cd frontend && npm install && npm run dev
```

Open the URL Vite prints (http://localhost:5173). Vite forwards every `/api/...` request to Flask on port 5001, and edits to `frontend/src` reload instantly.

To check the production setup (one server, as on Railway), build the frontend and open Flask directly:

```bash
cd frontend && npm run build && cd ..
python app.py           # http://localhost:5001
```

## Step 3 — Docker & deploy to Railway

```bash
git status              # DOUBLE CHECK .env is NOT listed
git add .
git commit -m "Complete web application skeleton and dockerfile"
git push
```

1. In the **same Railway project** as Postgres: **+ New → GitHub Repo →** this repo.
2. Web service → **Variables**: `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` (Railway's private network).
3. **Settings → Networking → Generate Domain.**

## Verification & submission checklist

- [x] Local security: `.env` was never committed to GitHub
- [x] Live database connection: CrewCall loads records directly from Railway Postgres
- [x] Deployed public URL: https://team-app-repo-production.up.railway.app
- [x] Team repo: https://github.com/karenqhhan/group7_project

## v2: crew directory (load once)

CrewCall recommends people from `crew_directory`, the pseudonymized UGFTV directory.
The CSV is personal data, so it is **not** in this public repo (`*crew*.csv` is git-ignored).
Put `ugftv_crew_railway.csv` in this folder, then:

```bash
python load_crew.py ugftv_crew_railway.csv   # creates crew_directory, loads 864 people
```

The recommender lives in `model/algorithm.py` (see the top of this file). The regression is fitted in the group7_v2_model repo; this repo only uses its coefficients.

## MVP features (v2 demo app)

| # | Feature | Where | Real or demo stand-in |
|---|---|---|---|
| 1 | Student email verification | Sign up (any click past the landing page) | Stand-in: the code is shown on screen instead of emailed |
| 2 | Project verification (anyone on the team can post) | First time you post a role | Stand-in: approved on submit (real: course roster check) |
| 3 | Profiles: interests, skills, photo (UGFTV sign-up form fields) | Sign up → Your profile / My profile | Real (saved in `crew_profiles`) |
| 4 | Required hours and rates | Post a role (UGFTV crew-call form, several positions at once) | Real (saved in `postings`) |
| 5 | Personalized discovery feed | Post a role → results | Real: the v2 model (`/api/predict`) |
| 6 | Crew-call screening | Post a role → crew-call check | Real keyword rules (`features.py`) |
| 7 | Project chat box, plus "I'm interested" | Browse roles | Real (saved in `messages`; refresh to see new messages) |
| 8 | Skill endorsements and reviews | Results → Profile | Real (saved in `reviews`) |

Feature tables are created automatically on first use (`features_schema.sql`).
