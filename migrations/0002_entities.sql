-- People (hosts, guests/speakers) and sponsors. D1 is the source of truth; data/<show>/entities.json is the
-- reviewed import that seeds it (scripts/seed-entities.py).
-- People and sponsors are global (a person can appear on several shows); episode relations carry show_id.
-- people.slug is permanent: it is the speaker id used by transcripts (AssemblyAI label -> person). Never rename
-- a slug; fix the display name instead. Only durable data is stored: no employer, company, job title or role.
-- No foreign key to episodes: scripts/seed-d1.py rewrites episode rows with INSERT OR REPLACE.

CREATE TABLE IF NOT EXISTS people (
  slug TEXT PRIMARY KEY,                -- stable speaker id, e.g. 'michael-chan'
  name TEXT NOT NULL                    -- display name
);

-- Other spellings/handles seen in show notes or transcripts, for matching (e.g. 'chantastic' -> michael-chan).
CREATE TABLE IF NOT EXISTS person_aliases (
  alias TEXT NOT NULL COLLATE NOCASE,
  person_slug TEXT NOT NULL REFERENCES people (slug),
  PRIMARY KEY (alias, person_slug)
);

-- Personal links only.
CREATE TABLE IF NOT EXISTS person_links (
  person_slug TEXT NOT NULL REFERENCES people (slug),
  kind TEXT NOT NULL CHECK (kind IN ('x', 'github', 'website')),
  url TEXT NOT NULL,
  PRIMARY KEY (person_slug, kind)
);

CREATE TABLE IF NOT EXISTS episode_people (
  show_id TEXT NOT NULL,
  episode_guid TEXT NOT NULL,
  person_slug TEXT NOT NULL REFERENCES people (slug),
  role TEXT NOT NULL CHECK (role IN ('host', 'guest')),
  position INTEGER NOT NULL DEFAULT 0,  -- order on the episode page (hosts first)
  PRIMARY KEY (show_id, episode_guid, person_slug)
);
CREATE INDEX IF NOT EXISTS episode_people_person ON episode_people (person_slug);

CREATE TABLE IF NOT EXISTS sponsors (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT                              -- homepage from the show notes (tracking parameters removed)
);

CREATE TABLE IF NOT EXISTS episode_sponsors (
  show_id TEXT NOT NULL,
  episode_guid TEXT NOT NULL,
  sponsor_slug TEXT NOT NULL REFERENCES sponsors (slug),
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (show_id, episode_guid, sponsor_slug)
);
CREATE INDEX IF NOT EXISTS episode_sponsors_sponsor ON episode_sponsors (sponsor_slug);
