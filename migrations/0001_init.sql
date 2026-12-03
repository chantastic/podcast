-- The whole D1 schema, as production has it (from `wrangler d1 export podcast-host --remote --no-data`, Dec 2 2026).
-- Migrations 0002-0012 were squashed into this file. Production already records 0001_init.sql as applied, so this
-- file never runs there again; add later changes as new files (0002_*.sql, ...).
--
-- Episodes are keyed by (show_id, guid). People and sponsors are shared across shows; the episode_* relations carry
-- show_id. Any change to an episode or to an entity it renders moves episodes.updated_at (triggers at the end), and
-- that is what moves the feed's lastBuildDate / Last-Modified. The transcript_* workflow tables belong to the
-- ingest pipeline (docs/backend-catalog.md); the client reads only transcripts.

CREATE TABLE episodes (
  show_id TEXT NOT NULL,
  number INTEGER NOT NULL,
  guid TEXT NOT NULL,
  guid_is_permalink INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  itunes_title TEXT,
  pub_date TEXT NOT NULL,          -- RFC 2822, verbatim from the source feed
  published_at TEXT NOT NULL,      -- ISO 8601 UTC, for sorting
  duration TEXT NOT NULL,          -- verbatim itunes:duration (HH:MM:SS)
  duration_seconds INTEGER NOT NULL,
  episode_type TEXT NOT NULL DEFAULT 'full',
  explicit TEXT NOT NULL DEFAULT 'no',
  author TEXT,
  rss_author TEXT,
  summary TEXT,
  subtitle TEXT,
  keywords TEXT,
  description_html TEXT,
  content_html TEXT,
  transcript_html TEXT,
  audio_key TEXT NOT NULL,         -- R2 object key
  audio_bytes INTEGER NOT NULL,
  audio_type TEXT NOT NULL,
  image_key TEXT,                  -- R2 object key, NULL = use show artwork
  slug TEXT NOT NULL,
  legacy_token TEXT,               -- Simplecast short token used in /episodes/N-TOKEN URLs
  updated_at TEXT NOT NULL DEFAULT '2026-11-29T19:00:00Z',  -- moved by the triggers below; drives the feed's Last-Modified
  PRIMARY KEY (show_id, guid)
);
CREATE TABLE transcripts (
  show_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  guid TEXT NOT NULL,
  assemblyai_id TEXT NOT NULL,
  speech_model TEXT,
  text TEXT NOT NULL,
  segments TEXT NOT NULL,  -- JSON array: [{start_ms, end_ms, speaker, speaker_name, text}]
  speakers TEXT NOT NULL,  -- JSON array: [{label, name, slug, talk_time_ms, turns}]
  speaker_map TEXT,        -- JSON object: {"A": "Sponsor", "B": "Michael Chan", ...}
  audio_duration_seconds REAL,
  r2_json_key TEXT,
  r2_md_key TEXT,
  r2_vtt_key TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  chapters TEXT,           -- JSON array: [{start_ms, title}]
  topics TEXT,             -- JSON array: [{name, kind, mentions}]
  summary TEXT,
  PRIMARY KEY (show_id, slug)
);
CREATE TABLE people (
  slug TEXT PRIMARY KEY,                -- stable speaker id; never changes
  name TEXT NOT NULL,                   -- display name
  image_key TEXT,                       -- R2 copy of their photo (<prefix>people/<slug>.jpg)
  image_source TEXT,
  image_exclude TEXT                    -- photo sources a human ruled out (e.g. a reused X handle)
);
CREATE TABLE person_aliases (
  alias TEXT NOT NULL COLLATE NOCASE,
  person_slug TEXT NOT NULL REFERENCES people (slug),
  kind TEXT CHECK (kind IS NULL OR kind IN ('spoken', 'former_name', 'typo', 'variant')),
  PRIMARY KEY (alias, person_slug)
);
CREATE TABLE person_links (
  person_slug TEXT NOT NULL REFERENCES people (slug),
  kind TEXT NOT NULL CHECK (kind IN ('x', 'github', 'website')),
  url TEXT NOT NULL,
  PRIMARY KEY (person_slug, kind)
);
CREATE TABLE episode_people (
  show_id TEXT NOT NULL,
  episode_guid TEXT NOT NULL,
  person_slug TEXT NOT NULL REFERENCES people (slug),
  role TEXT NOT NULL CHECK (role IN ('host', 'guest')),
  position INTEGER NOT NULL DEFAULT 0,  -- order on the episode page (hosts first)
  PRIMARY KEY (show_id, episode_guid, person_slug)
);
CREATE TABLE sponsors (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT,                             -- homepage from the show notes (tracking parameters removed)
  cta TEXT,                             -- the sponsor block rendered into notes
  cta_url TEXT
);
CREATE TABLE episode_sponsors (
  show_id TEXT NOT NULL,
  episode_guid TEXT NOT NULL,
  sponsor_slug TEXT NOT NULL REFERENCES sponsors (slug),
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (show_id, episode_guid, sponsor_slug)
);
CREATE TABLE person_profile_links (
  person_slug TEXT NOT NULL REFERENCES people (slug),
  url TEXT NOT NULL,
  label TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (person_slug, url)
);
CREATE TABLE episode_terms (
  show_id TEXT NOT NULL,
  episode_guid TEXT NOT NULL,
  term TEXT NOT NULL COLLATE NOCASE,
  note TEXT,
  PRIMARY KEY (show_id, episode_guid, term)
);
CREATE TABLE transcript_versions (
  show_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  version INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('submitted', 'completed', 'failed')),
  fingerprint TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'assemblyai',
  provider_id TEXT,
  speech_model TEXT,
  params TEXT NOT NULL,
  cost_estimate_usd REAL NOT NULL,
  cost_usd REAL,
  audio_duration_seconds REAL,
  text TEXT,
  segments TEXT,           -- JSON, same shape as transcripts.segments
  speakers TEXT,           -- JSON, same shape as transcripts.speakers
  speaker_map TEXT,        -- JSON, same shape as transcripts.speaker_map
  r2_json_key TEXT,
  r2_vtt_key TEXT,
  r2_md_key TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT,
  promoted_at TEXT,
  PRIMARY KEY (show_id, slug, version)
);
CREATE TABLE transcript_fixes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  show_id TEXT NOT NULL,
  slug TEXT,                 -- NULL for show-scope fixes (glossary seeds)
  kind TEXT NOT NULL CHECK (kind IN ('seed', 'note', 'pin', 'listen')),
  payload TEXT NOT NULL,     -- JSON, shape by kind (above)
  who TEXT NOT NULL,
  why TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL
);
CREATE TABLE transcript_stale (
  show_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  since TEXT NOT NULL,
  reason TEXT NOT NULL,       -- which stage must re-run first: 'A' (seed), 'B' (note), 'C' (pin/listen)
  PRIMARY KEY (show_id, slug)
);
CREATE TABLE transcript_corrections (
  show_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  version INTEGER NOT NULL,   -- transcript_versions.version (stage A result)
  model TEXT NOT NULL,
  cache_key TEXT NOT NULL,    -- SHA-256 of stage A fingerprint + notes + model + prompt version + chunk size + threshold
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
  cost_estimate_usd REAL NOT NULL,
  cost_usd REAL,
  input_tokens INTEGER,
  output_tokens INTEGER,
  run_ms INTEGER,
  edits_applied INTEGER,
  edits_rejected INTEGER,
  listens INTEGER,
  r2_key TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (show_id, slug, version, model, cache_key)
);
CREATE TABLE transcript_promotions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  show_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  version INTEGER NOT NULL,          -- transcript_versions.version (stage A)
  model TEXT,                        -- correction model of the stage C render
  render_key TEXT NOT NULL,          -- stage C content hash (the file names carry it)
  status TEXT NOT NULL CHECK (status IN ('staging', 'promoted', 'undone', 'failed')),
  who TEXT,
  -- what goes live
  assemblyai_id TEXT NOT NULL,
  speech_model TEXT,
  text TEXT NOT NULL DEFAULT '',
  segments TEXT NOT NULL DEFAULT '',  -- JSON: the caption cues (sentences); the page joins them by speaker
  speakers TEXT,
  speaker_map TEXT,
  audio_duration_seconds REAL,
  r2_json_key TEXT,
  r2_md_key TEXT,
  r2_vtt_key TEXT,
  -- the live row before this promotion (had_live = 0: there was none)
  had_live INTEGER NOT NULL DEFAULT 0 CHECK (had_live IN (0, 1)),
  prev_assemblyai_id TEXT,
  prev_speech_model TEXT,
  prev_text TEXT,
  prev_segments TEXT,
  prev_speakers TEXT,
  prev_speaker_map TEXT,
  prev_audio_duration_seconds REAL,
  prev_r2_json_key TEXT,
  prev_r2_md_key TEXT,
  prev_r2_vtt_key TEXT,
  prev_updated_at TEXT,
  created_at TEXT NOT NULL,
  promoted_at TEXT,
  undone_at TEXT,
  chapters TEXT,
  topics TEXT,
  prev_chapters TEXT,
  prev_topics TEXT,
  summary TEXT,
  prev_summary TEXT
);
CREATE UNIQUE INDEX episodes_show_slug ON episodes (show_id, slug);
CREATE INDEX episodes_show_date ON episodes (show_id, published_at DESC);
CREATE UNIQUE INDEX transcripts_assemblyai_id ON transcripts (assemblyai_id);
CREATE UNIQUE INDEX transcripts_show_guid ON transcripts (show_id, guid);
CREATE INDEX episode_people_person ON episode_people (person_slug);
CREATE INDEX episode_sponsors_sponsor ON episode_sponsors (sponsor_slug);
CREATE INDEX transcript_versions_fingerprint ON transcript_versions (show_id, fingerprint);
CREATE UNIQUE INDEX transcript_versions_provider_id ON transcript_versions (provider_id) WHERE provider_id IS NOT NULL;
CREATE INDEX transcript_versions_created ON transcript_versions (created_at);
CREATE INDEX transcript_fixes_episode ON transcript_fixes (show_id, slug, kind);
CREATE INDEX transcript_corrections_created ON transcript_corrections (created_at);
CREATE INDEX transcript_promotions_episode ON transcript_promotions (show_id, slug, id);
CREATE TRIGGER episodes_touch_updated_at
AFTER UPDATE ON episodes
FOR EACH ROW
WHEN NEW.updated_at IS OLD.updated_at
BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
  WHERE show_id = NEW.show_id AND guid = NEW.guid;
END;
CREATE TRIGGER episode_people_touch_ins AFTER INSERT ON episode_people FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE show_id = NEW.show_id AND guid = NEW.episode_guid;
END;
CREATE TRIGGER episode_people_touch_upd AFTER UPDATE ON episode_people FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE (show_id = OLD.show_id AND guid = OLD.episode_guid) OR (show_id = NEW.show_id AND guid = NEW.episode_guid);
END;
CREATE TRIGGER episode_people_touch_del AFTER DELETE ON episode_people FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE show_id = OLD.show_id AND guid = OLD.episode_guid;
END;
CREATE TRIGGER episode_sponsors_touch_ins AFTER INSERT ON episode_sponsors FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE show_id = NEW.show_id AND guid = NEW.episode_guid;
END;
CREATE TRIGGER episode_sponsors_touch_upd AFTER UPDATE ON episode_sponsors FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE (show_id = OLD.show_id AND guid = OLD.episode_guid) OR (show_id = NEW.show_id AND guid = NEW.episode_guid);
END;
CREATE TRIGGER episode_sponsors_touch_del AFTER DELETE ON episode_sponsors FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE show_id = OLD.show_id AND guid = OLD.episode_guid;
END;
CREATE TRIGGER people_touch_upd AFTER UPDATE ON people FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE EXISTS (SELECT 1 FROM episode_people ep WHERE ep.show_id = episodes.show_id AND ep.episode_guid = episodes.guid AND ep.person_slug IN (OLD.slug, NEW.slug));
END;
CREATE TRIGGER person_links_touch_ins AFTER INSERT ON person_links FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE EXISTS (SELECT 1 FROM episode_people ep WHERE ep.show_id = episodes.show_id AND ep.episode_guid = episodes.guid AND ep.person_slug = NEW.person_slug);
END;
CREATE TRIGGER person_links_touch_upd AFTER UPDATE ON person_links FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE EXISTS (SELECT 1 FROM episode_people ep WHERE ep.show_id = episodes.show_id AND ep.episode_guid = episodes.guid AND ep.person_slug IN (OLD.person_slug, NEW.person_slug));
END;
CREATE TRIGGER person_links_touch_del AFTER DELETE ON person_links FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE EXISTS (SELECT 1 FROM episode_people ep WHERE ep.show_id = episodes.show_id AND ep.episode_guid = episodes.guid AND ep.person_slug = OLD.person_slug);
END;
CREATE TRIGGER person_profile_links_touch_ins AFTER INSERT ON person_profile_links FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE EXISTS (SELECT 1 FROM episode_people ep WHERE ep.show_id = episodes.show_id AND ep.episode_guid = episodes.guid AND ep.person_slug = NEW.person_slug);
END;
CREATE TRIGGER person_profile_links_touch_upd AFTER UPDATE ON person_profile_links FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE EXISTS (SELECT 1 FROM episode_people ep WHERE ep.show_id = episodes.show_id AND ep.episode_guid = episodes.guid AND ep.person_slug IN (OLD.person_slug, NEW.person_slug));
END;
CREATE TRIGGER person_profile_links_touch_del AFTER DELETE ON person_profile_links FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE EXISTS (SELECT 1 FROM episode_people ep WHERE ep.show_id = episodes.show_id AND ep.episode_guid = episodes.guid AND ep.person_slug = OLD.person_slug);
END;
CREATE TRIGGER sponsors_touch_upd AFTER UPDATE ON sponsors FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE EXISTS (SELECT 1 FROM episode_sponsors es WHERE es.show_id = episodes.show_id AND es.episode_guid = episodes.guid AND es.sponsor_slug IN (OLD.slug, NEW.slug));
END;
