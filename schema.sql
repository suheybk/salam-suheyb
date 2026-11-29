-- Damlaya Damlaya: D1 schema for database "salam-db".
-- Apply with:  npx wrangler d1 execute salam-db --remote --file=./schema.sql
-- (use --local for the local dev database). Every statement is idempotent.
--
-- Privacy rules from the brief: no fingerprinting, no IP-based identification,
-- no cookie tracking. Contacts, pledges and interests are linked ONLY through the
-- random per-visit session_id the page generates. IP addresses are never stored;
-- rate_limits holds an HMAC of (endpoint, time window, IP) that rotates every
-- window and is deleted after it expires. It is never joined to anything.

-- People who chose to leave contact details (with explicit consent).
CREATE TABLE IF NOT EXISTS contacts (
  id            INTEGER PRIMARY KEY,
  session_id    TEXT    NOT NULL UNIQUE,
  name          TEXT,
  city          TEXT,
  phone         TEXT,
  email         TEXT,
  instagram     TEXT,                                -- stored without the leading @
  lang          TEXT    NOT NULL,
  caught_count  INTEGER NOT NULL DEFAULT 0,
  caught_ids    TEXT    NOT NULL DEFAULT '[]',       -- JSON array of drop ids
  consent_at    TEXT    NOT NULL,                    -- ISO 8601 UTC
  created_at    TEXT    NOT NULL,                    -- ISO 8601 UTC
  updated_at    TEXT,                                -- set when the same session resubmits
  CHECK (city IS NOT NULL OR phone IS NOT NULL OR email IS NOT NULL OR instagram IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_contacts_created ON contacts (created_at);

-- Web Summit Doha support intents. One row per (session, item); "undo" deletes it.
CREATE TABLE IF NOT EXISTS pledges (
  id          INTEGER PRIMARY KEY,
  session_id  TEXT NOT NULL,
  item        TEXT NOT NULL CHECK (item IN ('flight', 'hotel', 'tour', 'gift')),
  lang        TEXT NOT NULL,
  country     TEXT,                                  -- request.cf.country (2 letters) or NULL
  created_at  TEXT NOT NULL,
  UNIQUE (session_id, item)
);

-- Istanbul treasure hunt / tour interest. One row per (session, kind).
CREATE TABLE IF NOT EXISTS interests (
  id          INTEGER PRIMARY KEY,
  session_id  TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('hunt', 'private_tour', 'bursa_tour')),
  lang        TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  UNIQUE (session_id, kind)
);

-- Anonymous counters (games_started, games_finished, caught_sum, contacts_created,
-- pledge_taps, pledge_undos, interest_taps). Average caught = caught_sum / games_finished.
CREATE TABLE IF NOT EXISTS counters (
  name   TEXT PRIMARY KEY,
  value  INTEGER NOT NULL DEFAULT 0
);

-- Anonymous per-drop catch counts (only from finished games).
CREATE TABLE IF NOT EXISTS drop_catches (
  drop_id  TEXT PRIMARY KEY,
  catches  INTEGER NOT NULL DEFAULT 0
);

-- Short-lived de-duplication of start/finish events, so a replayed request does
-- not inflate the counters. key = HMAC(secret, type|session|day); rows expire after 2 days.
CREATE TABLE IF NOT EXISTS event_dedupe (
  key         TEXT    PRIMARY KEY,
  expires_at  INTEGER NOT NULL                       -- unix seconds
);
CREATE INDEX IF NOT EXISTS idx_event_dedupe_expires ON event_dedupe (expires_at);

-- Fixed-window rate limit buckets. bucket = HMAC(secret, endpoint|window|ip), truncated.
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket      TEXT    PRIMARY KEY,
  hits        INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL                       -- unix seconds
);
CREATE INDEX IF NOT EXISTS idx_rate_limits_expires ON rate_limits (expires_at);
