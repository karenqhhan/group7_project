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
