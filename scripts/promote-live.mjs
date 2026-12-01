// One-off: promote latest stage C R2 objects into live D1 transcripts.
// Does not write anything to git. Prints a per-episode report.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { cliIo } from '/workspace/podcast-host/scripts/transcribe-io.mjs';

const SHOW = 'reactpodcast';
const BACKUP = '/workspace/reactpodcast-archive/promote-backup';
const manifest = JSON.parse(readFileSync('/tmp/promote-manifest.json', 'utf8'));
const io = cliIo({ database: 'podcast-host', bucket: 'reactpodcast-media' });

async function setLarge(slug, col, value) {
  const size = io.db.chunk || 40000;
  await io.db.run(`UPDATE transcripts SET ${col} = ? WHERE show_id = ? AND slug = ?`, [value.slice(0, size), SHOW, slug]);
  for (let i = size; i < value.length; i += size) {
    await io.db.run(`UPDATE transcripts SET ${col} = ${col} || ? WHERE show_id = ? AND slug = ?`, [value.slice(i, i + size), SHOW, slug]);
  }
}

async function backup() {
  mkdirSync(`${BACKUP}/live-rows`, { recursive: true });
  for (const row of manifest) {
    const slug = String(row.ep);
    const [r] = await io.db.all(
      'SELECT show_id, slug, guid, assemblyai_id, speech_model, text, segments, speakers, speaker_map, audio_duration_seconds, r2_json_key, r2_md_key, r2_vtt_key, created_at, updated_at FROM transcripts WHERE show_id = ? AND slug = ?',
      [SHOW, slug],
    );
    if (!r) throw new Error(`no live row for ${slug}`);
    writeFileSync(`${BACKUP}/live-rows/${slug}.json`, JSON.stringify(r));
    console.error(JSON.stringify({ backup: slug, text: r.text?.length, segments: r.segments?.length, r2_json_key: r.r2_json_key }));
  }
}

async function promoteOne(row) {
  const slug = String(row.ep);
  const raw = await io.media.get(row.json);
  if (!raw) throw new Error(`missing R2 object ${row.json}`);
  const doc = JSON.parse(raw);
  if (doc.stage !== 'C') throw new Error(`${row.json} is not stage C (stage=${doc.stage})`);
  if (String(doc.slug) !== slug) throw new Error(`slug mismatch ${doc.slug} vs ${slug}`);
  if (Number(doc.version) !== Number(row.version)) throw new Error(`version mismatch ${doc.version} vs ${row.version}`);
  if (!Array.isArray(doc.cues) || !doc.cues.length) throw new Error(`no cues in ${row.json}`);
  if (!Array.isArray(doc.speakers) || !doc.speakers.length) throw new Error(`no speakers in ${row.json}`);
  const vtt = await io.media.get(row.vtt);
  const md = await io.media.get(row.md);
  if (!vtt) throw new Error(`missing R2 VTT ${row.vtt}`);
  if (!md) throw new Error(`missing R2 markdown ${row.md}`);

  const cues = doc.cues.map(({ start_ms, end_ms, speaker, speaker_name, text }) => ({ start_ms, end_ms, speaker, speaker_name, text }));
  const speakers = doc.speakers;
  const speakerMap = Object.fromEntries(speakers.map((s) => [s.label, s.name]));
  const text = (doc.segments || []).map((s) => s.text).join(' ');
  const now = io.now().toISOString();

  await setLarge(slug, 'segments', JSON.stringify(cues));
  await setLarge(slug, 'text', text);
  await io.db.run(
    'UPDATE transcripts SET speakers = ?, speaker_map = ?, r2_json_key = ?, r2_vtt_key = ?, r2_md_key = ?, updated_at = ? WHERE show_id = ? AND slug = ?',
    [JSON.stringify(speakers), JSON.stringify(speakerMap), row.json, row.vtt, row.md, now, SHOW, slug],
  );
  await io.db.run(
    'UPDATE transcript_versions SET promoted_at = ? WHERE show_id = ? AND slug = ? AND version = ?',
    [now, SHOW, slug, row.version],
  );

  const [v] = await io.db.all(
    `SELECT length(text) AS text_len, length(segments) AS seg_len, json_array_length(segments) AS cues,
            r2_json_key, r2_vtt_key, r2_md_key, speaker_map, updated_at
       FROM transcripts WHERE show_id = ? AND slug = ?`,
    [SHOW, slug],
  );
  const [pv] = await io.db.all(
    'SELECT promoted_at FROM transcript_versions WHERE show_id = ? AND slug = ? AND version = ?',
    [SHOW, slug, row.version],
  );
  if (v.cues !== cues.length) throw new Error(`${slug}: cue count ${v.cues} != ${cues.length}`);
  if (v.text_len !== text.length) throw new Error(`${slug}: text length ${v.text_len} != ${text.length}`);
  if (v.r2_json_key !== row.json) throw new Error(`${slug}: r2_json_key not updated`);
  if (!pv?.promoted_at) throw new Error(`${slug}: promoted_at not set`);
  const out = { slug, version: row.version, cues: v.cues, turns: (doc.segments || []).length, text_len: v.text_len, seg_len: v.seg_len, speaker_map: JSON.parse(v.speaker_map), r2_json_key: v.r2_json_key, r2_vtt_key: v.r2_vtt_key, r2_md_key: v.r2_md_key, promoted_at: pv.promoted_at, doubts: doc.doubts || [] };
  console.log(JSON.stringify(out));
  return out;
}

const mode = process.argv[2] || 'all';
if (mode === 'backup') {
  await backup();
} else if (mode === 'promote') {
  const results = [];
  for (const row of manifest) results.push(await promoteOne(row));
  writeFileSync(`${BACKUP}/promote-result.json`, JSON.stringify(results, null, 2));
  console.error(JSON.stringify({ promoted: results.length }));
} else {
  throw new Error(`usage: node promote-live.mjs backup|promote`);
}
