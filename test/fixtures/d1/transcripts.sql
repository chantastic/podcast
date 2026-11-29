-- Compact fixture transcripts for tests (not a full production dump).
-- 18: named speakers with people slugs (including a Sponsor with slug null).
-- 14: pending / generic labels (Speaker A–C, no slugs).

INSERT INTO transcripts (
  show_id, slug, guid, assemblyai_id, speech_model, text, segments, speakers, speaker_map,
  audio_duration_seconds, r2_json_key, r2_md_key, r2_vtt_key, created_at, updated_at
) VALUES (
  'reactpodcast',
  '18',
  '834995c3-83b4-4743-94f1-17eb523b715d',
  '831264a7-57d0-43fa-99d9-143afc4b78bf',
  'assemblyai-stt-3-7',
  'This episode of React Podcast is brought to you by ReactTraining.com. This is React Podcast, and I''m Chantastic. So before Facebook, I was at Microsoft.',
  '[{"start_ms":6660,"end_ms":20510,"speaker":"A","speaker_name":"Sponsor","text":"This episode of React Podcast is brought to you by ReactTraining.com."},{"start_ms":20510,"end_ms":59370,"speaker":"B","speaker_name":"Michael Chan","text":"This is React Podcast, and I''m Chantastic."},{"start_ms":59370,"end_ms":90000,"speaker":"C","speaker_name":"Nikolai Tillmann","text":"So before Facebook, I was at Microsoft."}]',
  '[{"label":"A","name":"Sponsor","slug":null,"talk_time_ms":13850,"turns":1},{"label":"B","name":"Michael Chan","slug":"michael-chan","talk_time_ms":314770,"turns":26},{"label":"C","name":"Nikolai Tillmann","slug":"nikolai-tillmann","talk_time_ms":1031839,"turns":26}]',
  '{"A":"Sponsor","B":"Michael Chan","C":"Nikolai Tillmann"}',
  1387,
  'transcripts/18.json',
  'transcripts/18.md',
  'transcripts/18.vtt',
  '2026-11-29T19:25:28Z',
  '2026-11-29T20:26:35Z'
);

INSERT INTO transcripts (
  show_id, slug, guid, assemblyai_id, speech_model, text, segments, speakers, speaker_map,
  audio_duration_seconds, r2_json_key, r2_md_key, r2_vtt_key, created_at, updated_at
) VALUES (
  'reactpodcast',
  '14',
  '091eeb77-e18a-439a-b0e7-63f8b51800a9',
  '6866908c-0ac4-4ed2-8e6c-bb9cb02333ba',
  'assemblyai-stt-3-7',
  'This episode of the React Podcast is brought to you by reacttraining.com. How''s it going? That''s amazing.',
  '[{"start_ms":6740,"end_ms":25000,"speaker":"A","speaker_name":"Speaker A","text":"This episode of the React Podcast is brought to you by reacttraining.com."},{"start_ms":31690,"end_ms":50000,"speaker":"B","speaker_name":"Speaker B","text":"How''s it going?"},{"start_ms":357580,"end_ms":370000,"speaker":"C","speaker_name":"Speaker C","text":"That''s amazing."}]',
  '[{"label":"A","name":"Speaker A","slug":null,"talk_time_ms":776651,"turns":26},{"label":"B","name":"Speaker B","slug":null,"talk_time_ms":990280,"turns":36},{"label":"C","name":"Speaker C","slug":null,"talk_time_ms":207762,"turns":14}]',
  NULL,
  2009,
  'transcripts/14.json',
  'transcripts/14.md',
  'transcripts/14.vtt',
  '2026-11-29T19:34:34Z',
  '2026-11-29T19:34:34Z'
);
