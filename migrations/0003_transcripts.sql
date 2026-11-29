-- AssemblyAI transcripts. D1 is the source of truth for these rows; the JSON/Markdown/VTT
-- copies live in R2 (r2_*_key). Does not alter episodes.transcript_html, which still holds
-- the Simplecast HTML transcripts (episodes 112-121 and 123). Join to episodes on (show_id, slug).
-- speakers is JSON: [{label, name, slug, talk_time_ms, turns}] (slug is people.slug, or null
-- for a sponsor/promo read or an unidentified speaker). segments is JSON:
-- [{start_ms, end_ms, speaker, speaker_name, text}]. speaker_map is JSON: {"A": "Display Name", ...}.

CREATE TABLE IF NOT EXISTS transcripts (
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
  PRIMARY KEY (show_id, slug)
);
CREATE UNIQUE INDEX IF NOT EXISTS transcripts_assemblyai_id
  ON transcripts (assemblyai_id);
CREATE UNIQUE INDEX IF NOT EXISTS transcripts_show_guid
  ON transcripts (show_id, guid);
