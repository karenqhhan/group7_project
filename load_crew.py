"""Load the pseudonymized UGFTV crew directory into Postgres (table crew_directory).

    python load_crew.py path/to/ugftv_crew_railway.csv

The CSV stays on your computer: it is personal data (even with fake names) and this
repo is public. Reads DATABASE_URL from .env, like deploy_db.py. Safe to rerun:
crew_schema.sql drops and recreates only crew_directory.
"""
import csv
import os
import sys

import psycopg2
from dotenv import load_dotenv

load_dotenv()


def _optional(r, key, cast):
    value = (r.get(key) or "").strip()
    return cast(value) if value else None


def _bool(value):
    return value.lower() in {"1", "true", "yes", "y"}


def rows_from_csv(path):
    with open(path, newline="") as fh:
        for r in csv.DictReader(fh):
            positions = ";".join(k for k, v in r.items() if k.startswith("pos_") and v == "1")
            yield (
                r["crew_id"], r["first_name"], r["last_name"], r["email"],
                int(r["grad_year"]) if r.get("grad_year") else None,
                r["year_in_school"], r["safety_status"],
                int(r["portfolio_seen"]), int(r["prior_set_experience"]), positions,
                _optional(r, "has_license", _bool), _optional(r, "max_daily_hours", float),
                _optional(r, "available_days", str),
                _optional(r, "min_day_rate", float),
                _optional(r, "work_locations", str),
            )


def main():
    if len(sys.argv) != 2:
        sys.exit("usage: python load_crew.py path/to/ugftv_crew_railway.csv")
    db_url = os.getenv("DATABASE_URL")
    if not db_url:
        sys.exit("Error: DATABASE_URL missing from .env")
    rows = list(rows_from_csv(sys.argv[1]))
    conn = psycopg2.connect(db_url)
    cur = conn.cursor()
    try:
        with open("crew_schema.sql") as f:
            cur.execute(f.read())
        cur.executemany(
            "INSERT INTO crew_directory (crew_id, first_name, last_name, email, grad_year, year_in_school,"
            " safety_status, portfolio_seen, prior_set_experience, positions,"
            " has_license, max_daily_hours, available_days, min_day_rate, work_locations)"
            " VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
            rows,
        )
        conn.commit()
        cur.execute("SELECT COUNT(*) FROM crew_directory;")
        print(f"crew_directory: {cur.fetchone()[0]} rows")
    except Exception:
        conn.rollback()
        raise
    finally:
        cur.close()
        conn.close()


if __name__ == "__main__":
    main()
