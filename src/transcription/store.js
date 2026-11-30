// D1 rows for transcript versions (migrations/0007). Never writes the live `transcripts` table.
const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

export const versionKey = (show, slug, version, ext) => `${show.r2Prefix}transcripts/versions/${slug}/${version}.${ext}`;

export async function liveTranscript(db, showId, slug) {
  const [r] = await db.all('SELECT slug, assemblyai_id, speech_model, text, segments, speakers, speaker_map, audio_duration_seconds, r2_json_key FROM transcripts WHERE show_id = ? AND slug = ?', [showId, slug]);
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

// Spend this calendar month (UTC): transcription (stage A, including Speaker Identification when billed on that version) + LLM correction (stage B), one cap for both.
// Transcription: every attempt that reached the provider, at its actual cost when known; attempts the provider itself
// failed ('provider: ...', e.g. audio it could not download) are not billed and not counted. Correction: actual token
// cost, or the estimate while a run is in flight or failed mid-way (conservative).
export async function monthSpendUsd(db, now) {
  const month = iso(now).slice(0, 7);
  const [r] = await db.all("SELECT COALESCE(SUM(COALESCE(cost_usd, cost_estimate_usd)), 0) AS usd FROM transcript_versions WHERE provider_id IS NOT NULL AND NOT (status = 'failed' AND error LIKE 'provider: %') AND substr(created_at, 1, 7) = ?", [month]);
  const [c] = await db.all('SELECT COALESCE(SUM(COALESCE(cost_usd, cost_estimate_usd)), 0) AS usd FROM transcript_corrections WHERE substr(created_at, 1, 7) = ?', [month]);
  return Number(r?.usd || 0) + Number(c?.usd || 0);
}

// ---- fixes (migrations/0009). Fixes are inputs; any fix marks the episode stale. ----
export async function addFix(db, { showId, slug = null, kind, payload, who, why }, now) {
  if (!who || !why) throw new Error('a fix needs who and why');
  await db.run('INSERT INTO transcript_fixes (show_id, slug, kind, payload, who, why, active, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)', [showId, slug, kind, JSON.stringify(payload), who, why, iso(now)]);
  const [r] = await db.all('SELECT MAX(id) AS id FROM transcript_fixes WHERE show_id = ? AND kind = ?', [showId, kind]);
  return Number(r?.id);
}
export async function fixes(db, showId, slug, kind) {
  const rows = await db.all(`SELECT id, slug, kind, payload, who, why, active, created_at FROM transcript_fixes WHERE show_id = ? AND active = 1${slug ? ' AND slug = ?' : ''}${kind ? ' AND kind = ?' : ''} ORDER BY id`, [showId, ...(slug ? [slug] : []), ...(kind ? [kind] : [])]);
  return rows.map((r) => ({ ...r, payload: JSON.parse(r.payload) }));
}
export async function showSeedTerms(db, showId) {
  const rows = await db.all("SELECT payload FROM transcript_fixes WHERE show_id = ? AND slug IS NULL AND kind = 'seed' AND active = 1 ORDER BY id", [showId]);
  return rows.map((r) => JSON.parse(r.payload).term);
}
export async function deactivateFix(db, { showId, id }) {
  const [row] = await db.all('SELECT id, slug, kind, payload, who, why, active, created_at FROM transcript_fixes WHERE show_id = ? AND id = ?', [showId, id]);
  if (!row) throw new Error(`no such fix ${id}`);
  if (!row.active) throw new Error(`fix ${id} is already inactive`);
  await db.run('UPDATE transcript_fixes SET active = 0 WHERE show_id = ? AND id = ?', [showId, id]);
  return { ...row, payload: JSON.parse(row.payload), active: 0 };
}
const STAGE_ORDER = { A: 0, B: 1, C: 2 };
export async function markStale(db, showId, slug, stage, now) {
  const [cur] = await db.all('SELECT reason FROM transcript_stale WHERE show_id = ? AND slug = ?', [showId, slug]);
  // An earlier stage already has to re-run: keep that stage, but move `since` forward, so a transcription submitted
  // before this fix is not taken to cover it (stageADone).
  if (cur && STAGE_ORDER[cur.reason] <= STAGE_ORDER[stage]) return void await db.run('UPDATE transcript_stale SET since = ? WHERE show_id = ? AND slug = ?', [iso(now), showId, slug]);
  await db.run('INSERT INTO transcript_stale (show_id, slug, since, reason) VALUES (?, ?, ?, ?) ON CONFLICT (show_id, slug) DO UPDATE SET reason = excluded.reason', [showId, slug, iso(now), stage]);
}
export const stale = (db, showId) => db.all('SELECT slug, since, reason FROM transcript_stale WHERE show_id = ? ORDER BY CAST(slug AS INTEGER)', [showId]);
export const clearStale = (db, showId, slug) => db.run('DELETE FROM transcript_stale WHERE show_id = ? AND slug = ?', [showId, slug]);
// A transcription (stage A) finished. If the episode was waiting on stage A and this version was submitted after the
// flag was last raised, stage A is done: the episode now waits on stage B. Without this the flag stayed at A for good
// and the next run paid to transcribe the episode again.
export async function stageADone(db, showId, slug, versionCreatedAt) {
  const [cur] = await db.all('SELECT reason, since FROM transcript_stale WHERE show_id = ? AND slug = ?', [showId, slug]);
  if (!cur || cur.reason !== 'A' || !versionCreatedAt || String(versionCreatedAt) < String(cur.since)) return false;
  await db.run("UPDATE transcript_stale SET reason = 'B' WHERE show_id = ? AND slug = ?", [showId, slug]);
  return true;
}
// Only clear a stale flag if this run actually covered that stage (running B+C must not drop a pending A re-run).
// `stageACreatedAt`: when the transcription this run used was submitted. A flag waiting on stage A is also satisfied
// by a run from stage B on a transcription submitted after the flag was raised.
export async function clearStaleIfSatisfied(db, showId, slug, ranFrom, stageACreatedAt = null) {
  const [cur] = await db.all('SELECT reason, since FROM transcript_stale WHERE show_id = ? AND slug = ?', [showId, slug]);
  if (!cur) return false;
  const covered = cur.reason === 'A' && ranFrom === 'B' && stageACreatedAt && String(stageACreatedAt) >= String(cur.since);
  if (covered || STAGE_ORDER[ranFrom] <= STAGE_ORDER[cur.reason]) {
    await clearStale(db, showId, slug);
    return true;
  }
  return false;
}

// ---- stage B runs ----
// Everyone credited on any episode of the show. Evidence for the correction step on every episode (a past guest is
// often mentioned later); never sent to the recogniser.
export const showPeople = async (db, showId) => (await db.all('SELECT DISTINCT p.name FROM people p JOIN episode_people ep ON ep.person_slug = p.slug WHERE ep.show_id = ? ORDER BY p.name', [showId])).map((r) => r.name);
// What completed, paid corrections with this model actually used. For estimates.
export async function correctionUsage(db, showId, model) {
  const [r] = await db.all("SELECT COUNT(*) AS n, SUM(input_tokens) AS input, SUM(output_tokens) AS output FROM transcript_corrections WHERE show_id = ? AND model = ? AND status = 'completed' AND output_tokens > 0 AND input_tokens > 0", [showId, model]);
  return { n: r?.n || 0, input: r?.input || 0, output: r?.output || 0 };
}
export async function correctionRun(db, k) {
  const [r] = await db.all('SELECT * FROM transcript_corrections WHERE show_id = ? AND slug = ? AND version = ? AND model = ? AND cache_key = ?', [k.showId, k.slug, k.version, k.model, k.cacheKey]);
  return r || null;
}
export async function startCorrection(db, k, costEstimateUsd, now) {
  const t = iso(now);
  await db.run(`INSERT INTO transcript_corrections (show_id, slug, version, model, cache_key, status, cost_estimate_usd, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'running', ?, ?, ?)
    ON CONFLICT (show_id, slug, version, model, cache_key) DO UPDATE SET status = 'running', cost_estimate_usd = excluded.cost_estimate_usd, error = NULL, updated_at = excluded.updated_at`, [k.showId, k.slug, k.version, k.model, k.cacheKey, costEstimateUsd, t, t]);
}
export async function finishCorrection(db, k, r, now) {
  await db.run(`UPDATE transcript_corrections SET status = ?, cost_usd = ?, input_tokens = ?, output_tokens = ?, run_ms = ?, edits_applied = ?, edits_rejected = ?, listens = ?, r2_key = ?, error = ?, updated_at = ?
    WHERE show_id = ? AND slug = ? AND version = ? AND model = ? AND cache_key = ?`, [r.status, r.costUsd ?? null, r.inputTokens ?? null, r.outputTokens ?? null, r.runMs ?? null, r.applied ?? null, r.rejected ?? null, r.listens ?? null, r.r2Key ?? null, r.error ? String(r.error).slice(0, 2000) : null, iso(now), k.showId, k.slug, k.version, k.model, k.cacheKey]);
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
