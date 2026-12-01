-- Promotions: putting a staged transcript (stage C) live, and taking it back.
-- One row per promotion. It is built up here first (large columns arrive in chunks), then copied into the live
-- `transcripts` row in a single statement, so a reader never sees a half-written transcript. prev_* is the live row as
-- it was just before, copied inside D1; undo writes it back.
CREATE TABLE IF NOT EXISTS transcript_promotions (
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
  undone_at TEXT
);
CREATE INDEX IF NOT EXISTS transcript_promotions_episode ON transcript_promotions (show_id, slug, id);
