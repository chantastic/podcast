-- Transcript re-runs (PR E). Additive only: nothing reads these from the site or the feed, and no trigger touches
-- episodes.updated_at, so applying this (or writing drafts) changes nothing that is served.
--
-- person_aliases.kind: how an alias is used. 'spoken' (a name people say, e.g. the real name behind a handle) and
-- 'former_name' (a previous name said on the episode) become transcription key terms; 'typo' (a misspelling seen in
-- notes) and 'variant' (formatting/casing) are kept for matching only. NULL = unclassified (not seeded).
ALTER TABLE person_aliases ADD COLUMN kind TEXT CHECK (kind IS NULL OR kind IN ('spoken', 'former_name', 'typo', 'variant'));

-- One row per transcription attempt of an episode. The live transcript stays in `transcripts` (one row per episode,
-- read by the site); a version only replaces it when a human promotes it (scripts/transcribe.mjs promote, which
-- prints SQL and never runs it). R2 copies live under <r2Prefix>/transcripts/versions/<slug>/<version>.{json,vtt,md}.
--   status:      submitted -> completed | failed   (skipped attempts are not stored: the job reports the version it matched)
--   fingerprint: SHA-256 of {audio etag, model, request params, keyterms, prompt}; a completed or in-flight version
--                with the same fingerprint makes the job skip (no provider call, no spend).
--   params:      JSON of exactly what was sent to the provider (minus audio_url credentials), incl. keyterms + prompt.
--   cost_estimate_usd is computed before submit from the show's pricing table and checked against the run/month caps;
--   cost_usd is recomputed from the provider's audio_duration when the result lands.
CREATE TABLE IF NOT EXISTS transcript_versions (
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
CREATE INDEX IF NOT EXISTS transcript_versions_fingerprint ON transcript_versions (show_id, fingerprint);
CREATE UNIQUE INDEX IF NOT EXISTS transcript_versions_provider_id ON transcript_versions (provider_id) WHERE provider_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS transcript_versions_created ON transcript_versions (created_at);
