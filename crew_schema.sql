-- v2: pseudonymized UGFTV crew directory (people CrewCall recommends).
-- Loaded by load_crew.py from a CSV that is NOT committed to this public repo.
DROP TABLE IF EXISTS crew_directory;

CREATE TABLE crew_directory (
    crew_id              VARCHAR(10) PRIMARY KEY,   -- e.g. C0042
    first_name           VARCHAR(100) NOT NULL,     -- fake name
    last_name            VARCHAR(100) NOT NULL,     -- fake name
    email                VARCHAR(255),              -- fake, @example.edu
    grad_year            INT,                       -- expected graduation year (availability filter)
    year_in_school       VARCHAR(20),               -- Freshman..Senior, at sign-up
    safety_status        VARCHAR(30),               -- FMTV-UT 101: Completed / Incomplete / ...
    portfolio_seen       SMALLINT NOT NULL DEFAULT 0,  -- regression x (0/1)
    prior_set_experience SMALLINT NOT NULL DEFAULT 0,  -- regression x (0/1)
    positions            TEXT NOT NULL,             -- ';'-separated pos_* columns they want
    -- Filled in from profiles over time. NULL = not answered yet (the filter keeps them).
    has_license          BOOLEAN,                   -- driver's license, for Driver posts
    max_daily_hours      NUMERIC(4, 1),             -- most hours a day they will work
    available_days       TEXT,                      -- ';'-separated weekdays, e.g. Fri;Sat;Sun
    min_day_rate         NUMERIC(8, 2),             -- lowest pay per day they accept (0 = will work unpaid)
    work_locations       TEXT                       -- ';'-separated places they can work, e.g. NYC;Brooklyn or Anywhere
);
