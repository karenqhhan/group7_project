# CrewCall: crew finder for NYU student film (Flask + Postgres on Railway)

TECH-UB 24 · Group 7: Karen, Nicholas, Avirul, Adriana

A deployed 3-tier skeleton: **Browser (React app in `frontend/`) → Flask (app.py) → Postgres on Railway**, built on our own dataset, `survey_data.csv` (student-film producers rating the crew they hired and where they found them). The content is placeholder: it proves the plumbing works so the real analyses and UI can be plugged in later.

## Files

| File | Purpose |
|---|---|
| `survey_data.csv` | Our raw dataset: one row per crew position hired on a production |
| `schema.sql` | Normalized schema: `productions`, `crew_roles`, `sourcing_channels`, `hires`, and bridge table `hire_channels` (the 11 multi-valued 0/1 sourcing-channel columns) |
| `deploy_db.py` | psycopg2 + python-dotenv loader: connects to `DATABASE_URL`, runs `schema.sql`, parses the CSV, populates the tables, prints row counts |
| `app.py` | Flask backend (reads `DATABASE_URL` via python-dotenv) |
| `frontend/` | React + Vite frontend (`src/App.jsx`). In development Vite proxies `/api` to Flask; in production Flask serves the built `frontend/dist` |
| `requirements.txt` | flask, psycopg2-binary, python-dotenv, gunicorn |
| `Dockerfile` | Two-stage build: Node builds the React app, then python:3.10-slim installs requirements, copies in `frontend/dist` and runs gunicorn on `0.0.0.0:$PORT` |
| `.env.example` | Template for your local `.env` (the real `.env` is git-ignored and never committed) |

## Endpoints

| Route | What it does | Layer |
|---|---|---|
| `GET /` | Serves the built React app (`frontend/dist/index.html`) | frontend |
| `GET /api/productions` | Production names (and details) from Postgres as JSON | backend → database |
| `GET /api/role-stats` | Per crew role: avg ease of finding, performance, % rehired, % flaked | model in SQL |
| `POST /api/predict` | **v2:** takes a posted role (role, project type, hours/day, crew size). The decision tree predicts how hard it is to fill (Tier 1–3). Tier 1 returns every eligible person in random order; Tier 2–3 returns the top 10 by the fitted performance regression | user input → model → database |
| `GET /api/options` | Role and project-type values the form offers | backend |
| `GET /health` | Confirms CrewCall can reach the database | ops |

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
- [x] Interactive UI: **Shuffle Names** reorders the list in the browser via JavaScript
- [x] Deployed public URL: https://team-app-repo-production.up.railway.app
- [x] Team repo: https://github.com/karenqhhan/group7_project

## v2: crew directory (load once)

CrewCall recommends people from `crew_directory`, the pseudonymized UGFTV directory.
The CSV is personal data, so it is **not** in this public repo (`*crew*.csv` is git-ignored).
Put `ugftv_crew_railway.csv` in this folder, then:

```bash
python load_crew.py ugftv_crew_railway.csv   # creates crew_directory, loads 864 people
```

The fitted models live in `model/` (copied from the group7_v2_model repo; no fitting code).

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
| 9 | Last-minute cancellation fee | Browse roles (poster's view) | Real rule: 25% of posted pay (min $15) if cancelled < 48 h before call |

Feature tables are created automatically on first use (`features_schema.sql`).
