-- Transcript workflow (Chan's brief "LLM correction pass", 2026-11-29). Fixes are inputs; nobody edits a transcript.
-- 1. The hand-edited flag (0008) is removed: existing transcripts are kept only as the previous version, for rollback.
ALTER TABLE transcripts DROP COLUMN hand_edited;
ALTER TABLE transcripts DROP COLUMN hand_edit_note;

-- 2. Fixes, stored as data per show or episode. kind:
--      seed    {term, scope: 'episode'|'show'}            -> also written to episode_terms (episode scope)
--      note    {text, href?}                              -> evidence for the correction pass; queued for the episode's Links
--      pin     {at ('m:ss' or ms), segment?, old, new}   -> deterministic stage C replacement; stale when `old` no longer matches
--      listen  {listen_id, decision: 'dismissed'|'fixed', fix_id?}   -> resolves a "needs a listen" note
--    who/why are required. Rows are never edited; a fix is retired by inserting a newer row (status column for pins).
CREATE TABLE IF NOT EXISTS transcript_fixes (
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
CREATE INDEX IF NOT EXISTS transcript_fixes_episode ON transcript_fixes (show_id, slug, kind);

-- 3. Any fix marks the episode stale; the sweep or a manual run picks it up and clears it after stage C.
CREATE TABLE IF NOT EXISTS transcript_stale (
  show_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  since TEXT NOT NULL,
  reason TEXT NOT NULL,       -- which stage must re-run first: 'A' (seed), 'B' (note), 'C' (pin/listen)
  PRIMARY KEY (show_id, slug)
);

-- 4. Stage B (LLM correction) runs: one row per (episode, transcription version, model, cache key). Cost counts
--    against the same run/month caps as transcription. R2 keeps the edit list and log at r2_key.
CREATE TABLE IF NOT EXISTS transcript_corrections (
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
CREATE INDEX IF NOT EXISTS transcript_corrections_created ON transcript_corrections (created_at);
