-- MVP feature tables (created automatically by features.py; safe to run again).
CREATE TABLE IF NOT EXISTS app_users (
    email             VARCHAR(255) PRIMARY KEY,
    code              VARCHAR(6),
    email_verified    BOOLEAN NOT NULL DEFAULT FALSE,
    producer_verified BOOLEAN NOT NULL DEFAULT FALSE,
    production_name   VARCHAR(255),
    course            VARCHAR(255)
);
CREATE TABLE IF NOT EXISTS crew_profiles (
    email         VARCHAR(255) PRIMARY KEY REFERENCES app_users(email),
    display_name  VARCHAR(255),
    roles_wanted  TEXT,
    skills        TEXT,
    has_license   BOOLEAN NOT NULL DEFAULT FALSE,
    portfolio_url TEXT,
    min_rate      NUMERIC(8,2) NOT NULL DEFAULT 0,
    availability  TEXT
);
CREATE TABLE IF NOT EXISTS postings (
    id                SERIAL PRIMARY KEY,
    producer_email    VARCHAR(255) REFERENCES app_users(email),
    role_text         VARCHAR(255),
    project_text      VARCHAR(255),
    hours_per_day     NUMERIC(5,2),
    days              INT,
    crew_size         INT,
    pay_per_day       NUMERIC(8,2) NOT NULL DEFAULT 0,
    required_hours    NUMERIC(6,2) NOT NULL DEFAULT 0,
    description       TEXT,
    screening_status  VARCHAR(20),
    screening_flags   TEXT,
    cancellation_fee  NUMERIC(8,2),
    created_at        TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS bookings (
    posting_id  INT REFERENCES postings(id) ON DELETE CASCADE,
    crew_id     VARCHAR(10),
    status      VARCHAR(20) NOT NULL DEFAULT 'booked',
    fee_charged NUMERIC(8,2) NOT NULL DEFAULT 0,
    PRIMARY KEY (posting_id, crew_id)
);
CREATE TABLE IF NOT EXISTS messages (
    id         SERIAL PRIMARY KEY,
    posting_id INT REFERENCES postings(id) ON DELETE CASCADE,
    author     VARCHAR(100),
    text       TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS reviews (
    id         SERIAL PRIMARY KEY,
    crew_id    VARCHAR(10),
    reviewer   VARCHAR(100),
    rating     INT CHECK (rating BETWEEN 1 AND 10),
    skill      VARCHAR(60),
    comment    TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Onboarding (sign up -> profile -> find work / post roles / both). Safe on existing databases.
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS display_name   VARCHAR(255);
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS year_in_school VARCHAR(20);
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS wants_work     BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS wants_post     BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS production_role VARCHAR(60);
ALTER TABLE crew_profiles ADD COLUMN IF NOT EXISTS safety_completed BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE IF NOT EXISTS interests (
    posting_id INT REFERENCES postings(id) ON DELETE CASCADE,
    email      VARCHAR(255) REFERENCES app_users(email),
    note       TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    PRIMARY KEY (posting_id, email)
);
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS grad_year INT;
ALTER TABLE crew_profiles ADD COLUMN IF NOT EXISTS past_experience TEXT;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS phone VARCHAR(30);
ALTER TABLE crew_profiles ADD COLUMN IF NOT EXISTS bio TEXT;
ALTER TABLE crew_profiles ADD COLUMN IF NOT EXISTS safety_status VARCHAR(20);
ALTER TABLE crew_profiles ADD COLUMN IF NOT EXISTS contact_link TEXT;
-- Crew-call details (same questions as the UGFTV crew-call form).
ALTER TABLE postings ADD COLUMN IF NOT EXISTS project_title   VARCHAR(255);
ALTER TABLE postings ADD COLUMN IF NOT EXISTS logline         TEXT;
ALTER TABLE postings ADD COLUMN IF NOT EXISTS director_name   VARCHAR(255);
ALTER TABLE postings ADD COLUMN IF NOT EXISTS production_role VARCHAR(100);
ALTER TABLE postings ADD COLUMN IF NOT EXISTS other_contact   VARCHAR(255);
ALTER TABLE postings ADD COLUMN IF NOT EXISTS start_date      DATE;
ALTER TABLE postings ADD COLUMN IF NOT EXISTS end_date        DATE;
ALTER TABLE postings ADD COLUMN IF NOT EXISTS location        VARCHAR(255);
ALTER TABLE postings ADD COLUMN IF NOT EXISTS details         TEXT;
ALTER TABLE crew_profiles ADD COLUMN IF NOT EXISTS photo TEXT;  -- small data: URL, resized in the browser
ALTER TABLE crew_profiles ADD COLUMN IF NOT EXISTS experiences TEXT;  -- JSON list of set credits (role, project, type, director, location, dates)
ALTER TABLE crew_profiles ADD COLUMN IF NOT EXISTS headline TEXT;  -- one line under the name, written by the person (like LinkedIn)
ALTER TABLE crew_profiles ADD COLUMN IF NOT EXISTS banner TEXT;    -- cover photo file name from frontend/public/banners
-- Messages inbox: who wrote each message, and how far each person has read.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS author_email VARCHAR(255);
CREATE TABLE IF NOT EXISTS message_reads (
    email        VARCHAR(255),
    posting_id   INT REFERENCES postings(id) ON DELETE CASCADE,
    last_read_id INT NOT NULL DEFAULT 0,
    PRIMARY KEY (email, posting_id)
);

-- Direct messages between two people (optionally about one crew call).
CREATE TABLE IF NOT EXISTS dms (
    id         SERIAL PRIMARY KEY,
    sender     VARCHAR(255),
    recipient  VARCHAR(255),
    posting_id INT REFERENCES postings(id) ON DELETE SET NULL,
    text       TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    read_at    TIMESTAMP
);
CREATE INDEX IF NOT EXISTS dms_people ON dms (sender, recipient);

-- Applications: Applied until the poster books them.
ALTER TABLE interests ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'Applied';
ALTER TABLE interests ADD COLUMN IF NOT EXISTS status_at TIMESTAMP;   -- when the poster last changed the status (for notifications)

-- Producer can require a driver's license on any post (Driver posts always require one).
ALTER TABLE postings ADD COLUMN IF NOT EXISTS needs_license BOOLEAN NOT NULL DEFAULT FALSE;
-- Feasibility answers the ranker filters on (copied into crew_directory by features.sync_directory).
ALTER TABLE crew_profiles ADD COLUMN IF NOT EXISTS max_daily_hours NUMERIC(4, 1);   -- most hours a day they will work
ALTER TABLE crew_profiles ADD COLUMN IF NOT EXISTS available_days  TEXT;            -- e.g. Fri;Sat;Sun
ALTER TABLE crew_profiles ADD COLUMN IF NOT EXISTS work_locations  TEXT;            -- e.g. Manhattan;Brooklyn or Anywhere
-- Older databases: make sure the directory has the profile columns the ranker reads.
DO $$ BEGIN
  IF to_regclass('public.crew_directory') IS NOT NULL THEN
    ALTER TABLE crew_directory ADD COLUMN IF NOT EXISTS has_license     BOOLEAN;
    ALTER TABLE crew_directory ADD COLUMN IF NOT EXISTS max_daily_hours NUMERIC(4, 1);
    ALTER TABLE crew_directory ADD COLUMN IF NOT EXISTS available_days  TEXT;
    ALTER TABLE crew_directory ADD COLUMN IF NOT EXISTS min_day_rate    NUMERIC(8, 2);
    ALTER TABLE crew_directory ADD COLUMN IF NOT EXISTS work_locations  TEXT;
  END IF;
END $$;
-- Recommendations one member writes for another (LinkedIn-style), one per author per person.
CREATE TABLE IF NOT EXISTS recommendations (
    about_email  VARCHAR(255) REFERENCES app_users(email) ON DELETE CASCADE,
    author_email VARCHAR(255) REFERENCES app_users(email) ON DELETE CASCADE,
    relationship VARCHAR(255),   -- e.g. "Worked together on Night Swim (Gaffer)"
    text         TEXT NOT NULL,
    created_at   TIMESTAMP NOT NULL DEFAULT NOW(),
    PRIMARY KEY (about_email, author_email)
);
-- Gear gets its own section on the profile; skills can be endorsed by other members.
ALTER TABLE crew_profiles ADD COLUMN IF NOT EXISTS gear TEXT;
CREATE TABLE IF NOT EXISTS skill_endorsements (
    about_email    VARCHAR(255) REFERENCES app_users(email) ON DELETE CASCADE,
    skill          VARCHAR(80) NOT NULL,
    endorser_email VARCHAR(255) REFERENCES app_users(email) ON DELETE CASCADE,
    created_at     TIMESTAMP NOT NULL DEFAULT NOW(),
    PRIMARY KEY (about_email, skill, endorser_email)
);
ALTER TABLE crew_profiles ADD COLUMN IF NOT EXISTS social TEXT;
-- "Costume Designer / Wardrobe" is now just "Costume Designer" (same crew position for matching).
UPDATE crew_profiles SET roles_wanted = replace(roles_wanted, 'Costume Designer / Wardrobe', 'Costume Designer')
  WHERE roles_wanted LIKE '%Costume Designer / Wardrobe%';
UPDATE postings SET role_text = 'Costume Designer' WHERE role_text = 'Costume Designer / Wardrobe';
-- "Photo / BTS" is now "BTS Photo".
UPDATE crew_profiles SET roles_wanted = replace(roles_wanted, 'Photo / BTS', 'BTS Photo') WHERE roles_wanted LIKE '%Photo / BTS%';
UPDATE postings SET role_text = 'BTS Photo' WHERE role_text = 'Photo / BTS';

-- Role requests: a poster asks someone to join a crew call. Stored as an interests row
-- with requested = TRUE and status 'Requested'; the person accepts (-> 'Booked') or declines (-> 'Declined').
ALTER TABLE interests ADD COLUMN IF NOT EXISTS requested BOOLEAN NOT NULL DEFAULT FALSE;

-- Application tracker: when the poster first saw the application, and when they sent a role request.
ALTER TABLE interests ADD COLUMN IF NOT EXISTS viewed_at TIMESTAMP;
ALTER TABLE interests ADD COLUMN IF NOT EXISTS request_sent_at TIMESTAMP;
UPDATE interests SET request_sent_at = status_at WHERE requested AND request_sent_at IS NULL;
