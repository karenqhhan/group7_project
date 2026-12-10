-- v2: pseudonymized UGFTV crew directory (people CrewCall recommends).
-- Loaded by load_crew.py from a CSV that is NOT committed to this public repo.
DROP TABLE IF EXISTS crew_directory;

CREATE TABLE crew_directory (
    crew_id              VARCHAR(10) PRIMARY KEY,   -- e.g. C0042
    first_name           VARCHAR(100) NOT NULL,     -- fake name
    last_name            VARCHAR(100) NOT NULL,     -- fake name
    email                VARCHAR(255),              -- fake, @example.edu
    year_in_school       VARCHAR(20),               -- Freshman..Senior, at sign-up
    safety_status        VARCHAR(30),               -- FMTV-UT 101: Completed / Incomplete / ...
    portfolio_seen       SMALLINT NOT NULL DEFAULT 0,  -- regression x (0/1)
    prior_set_experience SMALLINT NOT NULL DEFAULT 0,  -- regression x (0/1)
    positions            TEXT NOT NULL              -- ';'-separated pos_* columns they want
);
