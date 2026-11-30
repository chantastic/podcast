// D1 rows for transcript versions (migrations/0007). Never writes the live `transcripts` table.
const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

export const versionKey = (show, slug, version, ext) => `${show.r2Prefix}transcripts/versions/${slug}/${version}.${ext}`;

export async function liveTranscript(db, showId, slug) {
  const [r] = await db.all('SELECT slug, assemblyai_id, speech_model, text, segments, speakers, speaker_map, audio_duration_seconds, r2_json_key, hand_edited, hand_edit_note FROM transcripts WHERE show_id = ? AND slug = ?', [showId, slug]);
  if (!r) return null;
  return { ...r, segments: JSON.parse(r.segments || '[]'), speakers: JSON.parse(r.speakers || '[]'), speaker_map: r.speaker_map ? JSON.parse(r.speaker_map) : null };
}

export async function findActive(db, showId, fingerprint) {
  const [r] = await db.all("SELECT slug, version, status, provider_id, created_at FROM transcript_versions WHERE show_id = ? AND fingerprint = ? AND status IN ('submitted', 'completed') ORDER BY version DESC LIMIT 1", [showId, fingerprint]);
  return r || null;
}

export async function nextVersion(db, showId, slug) {
  const [r] = await db.all('SELECT COALESCE(MAX(version), 0) + 1 AS v FROM transcript_versions WHERE show_id = ? AND slug = ?', [showId, slug]);
  return Number(r?.v || 1);
}

// Spend this calendar month (UTC): every attempt that reached the provider, at its actual cost when known. Attempts the
// provider itself failed ('provider: ...', e.g. audio it could not download) are not billed and not counted.
export async function monthSpendUsd(db, now) {
  const month = iso(now).slice(0, 7);
  const [r] = await db.all("SELECT COALESCE(SUM(COALESCE(cost_usd, cost_estimate_usd)), 0) AS usd FROM transcript_versions WHERE provider_id IS NOT NULL AND NOT (status = 'failed' AND error LIKE 'provider: %') AND substr(created_at, 1, 7) = ?", [month]);
  return Number(r?.usd || 0);
}

export async function insertSubmitted(db, row, now) {
  const t = iso(now);
  await db.run(
    `INSERT INTO transcript_versions (show_id, slug, version, status, fingerprint, provider, speech_model, params, cost_estimate_usd, audio_duration_seconds, created_at, updated_at)
     VALUES (?, ?, ?, 'submitted', ?, ?, ?, ?, ?, ?, ?, ?)`,
    [row.showId, row.slug, row.version, row.fingerprint, row.provider, row.speechModel, JSON.stringify(row.params), row.costEstimateUsd, row.durationSeconds ?? null, t, t]);
}

export const setProviderId = (db, k, id, now) =>
  db.run('UPDATE transcript_versions SET provider_id = ?, updated_at = ? WHERE show_id = ? AND slug = ? AND version = ?', [id, iso(now), k.showId, k.slug, k.version]);

export const markFailed = (db, k, error, now) =>
  db.run("UPDATE transcript_versions SET status = 'failed', error = ?, updated_at = ? WHERE show_id = ? AND slug = ? AND version = ?", [String(error).slice(0, 2000), iso(now), k.showId, k.slug, k.version]);

// Large JSON columns are written in chunks so each statement stays under D1's 100 KB statement limit when the
// client inlines parameters (the wrangler CLI path). db.chunk (chars) defaults to 40,000.
async function setLarge(db, k, col, value) {
  const size = db.chunk || 40000;
  await db.run(`UPDATE transcript_versions SET ${col} = ? WHERE show_id = ? AND slug = ? AND version = ?`, [value.slice(0, size), k.showId, k.slug, k.version]);
  for (let i = size; i < value.length; i += size) {
    await db.run(`UPDATE transcript_versions SET ${col} = ${col} || ? WHERE show_id = ? AND slug = ? AND version = ?`, [value.slice(i, i + size), k.showId, k.slug, k.version]);
  }
}

export async function markCompleted(db, k, r, now) {
  await setLarge(db, k, 'text', r.text);
  await setLarge(db, k, 'segments', JSON.stringify(r.segments));
  const t = iso(now);
  await db.run(
    `UPDATE transcript_versions SET status = 'completed', speech_model = ?, speakers = ?, speaker_map = ?, audio_duration_seconds = ?, cost_usd = ?,
       r2_json_key = ?, r2_vtt_key = ?, r2_md_key = ?, error = NULL, completed_at = ?, updated_at = ? WHERE show_id = ? AND slug = ? AND version = ?`,
    [r.speechModel, JSON.stringify(r.speakers), JSON.stringify(r.speakerMap), r.durationSeconds, r.costUsd, r.keys.json, r.keys.vtt, r.keys.md, t, t, k.showId, k.slug, k.version]);
}

export async function pending(db, showId, slugs) {
  const where = slugs?.length ? ` AND slug IN (${slugs.map(() => '?').join(', ')})` : '';
  return db.all(`SELECT slug, version, provider_id, params, created_at FROM transcript_versions WHERE show_id = ? AND status = 'submitted' AND provider_id IS NOT NULL${where} ORDER BY created_at`, [showId, ...(slugs || [])]);
}

export async function versions(db, showId, slugs) {
  const where = slugs?.length ? ` AND slug IN (${slugs.map(() => '?').join(', ')})` : '';
  return db.all(`SELECT slug, version, status, provider_id, speech_model, cost_estimate_usd, cost_usd, audio_duration_seconds, r2_json_key, error, created_at, completed_at, promoted_at FROM transcript_versions WHERE show_id = ?${where} ORDER BY CAST(slug AS INTEGER), version`, [showId, ...(slugs || [])]);
}

export async function getVersion(db, showId, slug, version) {
  const sql = version ? 'SELECT * FROM transcript_versions WHERE show_id = ? AND slug = ? AND version = ?' : "SELECT * FROM transcript_versions WHERE show_id = ? AND slug = ? AND status = 'completed' ORDER BY version DESC LIMIT 1";
  const [r] = await db.all(sql, version ? [showId, slug, version] : [showId, slug]);
  return r || null;
}
