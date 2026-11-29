-- Multi-tenant podcast metadata. One row per show; episodes keyed by (show_id, guid).
CREATE TABLE IF NOT EXISTS episodes (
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
  PRIMARY KEY (show_id, guid)
);
CREATE UNIQUE INDEX IF NOT EXISTS episodes_show_slug ON episodes (show_id, slug);
CREATE INDEX IF NOT EXISTS episodes_show_date ON episodes (show_id, published_at DESC);
