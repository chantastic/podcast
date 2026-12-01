// Promotion: put one episode's staged transcript (the stage C result) live, and take it back.
//
// promote  1. skip an episode whose live transcript is already this render
//          2. new row in transcript_promotions holding a copy of the live row as it is now (copied inside D1)
//          3. write the new text, cues and speakers into that row (large values arrive in chunks)
//          4. one statement copies them into the live `transcripts` row: a reader sees the old transcript or the new
//             one, never half of each
//          5. mark the promotion and stamp promoted_at on the transcript version
// undo     one statement writes the saved copy back (or removes the live row if there was none before)
//
// What goes live is the caption cues (sentences). The page joins them by speaker; the caption routes serve them as
// they are. Nothing here calls a model or the recogniser.
const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');
const LIVE = ['assemblyai_id', 'speech_model', 'text', 'segments', 'speakers', 'speaker_map', 'audio_duration_seconds', 'r2_json_key', 'r2_md_key', 'r2_vtt_key', 'chapters', 'topics', 'summary'];
const PREV = [...LIVE, 'updated_at'];

async function setLarge(db, id, col, value) {
  const size = db.chunk || 40000;
  await db.run(`UPDATE transcript_promotions SET ${col} = ? WHERE id = ?`, [value.slice(0, size), id]);
  for (let i = size; i < value.length; i += size) await db.run(`UPDATE transcript_promotions SET ${col} = ${col} || ? WHERE id = ?`, [value.slice(i, i + size), id]);
}

export const liveCues = (cues) => (cues || []).map(({ start_ms, end_ms, speaker, speaker_name, text }) => ({ start_ms, end_ms, speaker, speaker_name, text }));

export async function lastPromotion(db, showId, slug) {
  const [r] = await db.all("SELECT id, version, model, render_key, status, who, had_live, created_at, promoted_at FROM transcript_promotions WHERE show_id = ? AND slug = ? AND status = 'promoted' ORDER BY id DESC LIMIT 1", [showId, slug]);
  return r || null;
}

// stageA: the transcript_versions row. c: what runStageC returned (cues, named, keys, cKey).
// d: the stage D record for this render ({ chapters, topics }), or null: the episode then goes live without chapters.
export async function promoteEpisode(io, ctx, { slug, guid, stageA, c, d = null, model = null, who = null, force = false, dryRun = false }) {
  const { show } = ctx;
  const db = io.db;
  if (!guid) throw new Error(`promote ${slug}: no episode guid`);
  const cues = liveCues(c.cues);
  if (!cues.length) throw new Error(`promote ${slug}: the staged transcript has no captions`);
  const chapters = d?.chapters?.length ? JSON.stringify(d.chapters.map(({ start_ms, title }) => ({ start_ms, title }))) : null;
  const topics = d?.topics?.length ? JSON.stringify(d.topics) : null;
  const summary = d?.summary || null;
  const [live] = await db.all('SELECT r2_json_key, chapters, topics, summary, updated_at FROM transcripts WHERE show_id = ? AND slug = ?', [show.id, slug]);
  const plan = { slug, version: stageA.version, model, renderKey: c.cKey, cues: cues.length, speakers: (c.named.speakers || []).map((s) => s.name), chapters: d?.chapters?.length || 0, topics: d?.topics?.length || 0, summary: !!d?.summary, replaces: live ? (live.r2_json_key || 'the current live transcript') : null };
  // Same render: nothing to do when its chapters and topics are the same too, or when none were passed in (a missing
  // stage D record never wipes chapters that are already live for this render).
  if (live?.r2_json_key === c.keys.json && !force && (!d || ((live.chapters ?? null) === chapters && (live.topics ?? null) === topics && (live.summary ?? null) === summary))) return { ...plan, status: 'already live' };
  if (dryRun) return { ...plan, status: 'would promote' };

  const t = iso(io.now());
  const [{ id }] = await db.all(`INSERT INTO transcript_promotions (show_id, slug, version, model, render_key, status, who, assemblyai_id, speech_model, speakers, speaker_map, audio_duration_seconds, r2_json_key, r2_md_key, r2_vtt_key, chapters, topics, summary, created_at)
    VALUES (?, ?, ?, ?, ?, 'staging', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [show.id, slug, stageA.version, model, c.cKey, who, stageA.provider_id, stageA.speech_model ?? null, JSON.stringify(c.named.speakers || []), JSON.stringify(c.named.speakerMap || null), stageA.audio_duration_seconds ?? null, c.keys.json, c.keys.md, c.keys.vtt, chapters, topics, summary, t]);
  try {
    await setLarge(db, id, 'text', cues.map((x) => x.text).join(' '));
    await setLarge(db, id, 'segments', JSON.stringify(cues));
    // The copy of the live row is taken last, right before the switch, so it is what the switch replaces.
    if (live) await db.run(`UPDATE transcript_promotions SET had_live = 1, ${PREV.map((col) => `prev_${col} = (SELECT ${col} FROM transcripts WHERE show_id = ? AND slug = ?)`).join(', ')} WHERE id = ?`, [...PREV.flatMap(() => [show.id, slug]), id]);
    // Marked first: if the connection drops right after the switch, undo still finds this promotion. If the switch
    // itself fails, the row is marked failed below and the live transcript is untouched.
    await db.run("UPDATE transcript_promotions SET status = 'promoted', promoted_at = ? WHERE id = ?", [t, id]);
    // The switch: one statement.
    await db.run(`INSERT INTO transcripts (show_id, slug, guid, ${LIVE.join(', ')}, created_at, updated_at)
      SELECT show_id, slug, ?, ${LIVE.join(', ')}, ?, ? FROM transcript_promotions WHERE id = ?
      ON CONFLICT (show_id, slug) DO UPDATE SET ${LIVE.map((col) => `${col} = excluded.${col}`).join(', ')}, updated_at = excluded.updated_at`, [guid, t, t, id]);
  } catch (err) {
    await db.run("UPDATE transcript_promotions SET status = 'failed' WHERE id = ?", [id]);
    throw err;
  }
  await db.run('UPDATE transcript_versions SET promoted_at = ?, updated_at = ? WHERE show_id = ? AND slug = ? AND version = ?', [t, t, show.id, slug, stageA.version]);
  io.log?.({ transcribe: 'promoted', slug, version: stageA.version, promotion: id });
  return { ...plan, status: 'promoted', promotion: id, at: t };
}

// Takes back the most recent promotion of an episode: the live row becomes what it was just before.
export async function undoPromotion(io, ctx, { slug, dryRun = false }) {
  const { show } = ctx;
  const db = io.db;
  const p = await lastPromotion(db, show.id, slug);
  if (!p) throw new Error(`undo ${slug}: nothing promoted through this command (promotions made by other scripts keep their own backups)`);
  const [live] = await db.all('SELECT r2_json_key, updated_at FROM transcripts WHERE show_id = ? AND slug = ?', [show.id, slug]);
  const [mine] = await db.all('SELECT r2_json_key FROM transcript_promotions WHERE id = ?', [p.id]);
  if (live?.r2_json_key !== mine.r2_json_key || live?.updated_at !== p.promoted_at) throw new Error(`undo ${slug}: the live transcript is no longer promotion ${p.id}; it was changed since, so it is left alone`);
  const plan = { slug, promotion: p.id, version: p.version, restores: p.had_live ? 'the transcript that was live before' : 'no transcript (there was none before)' };
  if (dryRun) return { ...plan, status: 'would undo' };
  const t = iso(io.now());
  if (p.had_live) await db.run(`UPDATE transcripts SET ${PREV.map((col) => `${col} = (SELECT prev_${col} FROM transcript_promotions WHERE id = ?)`).join(', ')} WHERE show_id = ? AND slug = ?`, [...PREV.map(() => p.id), show.id, slug]);
  else await db.run('DELETE FROM transcripts WHERE show_id = ? AND slug = ?', [show.id, slug]);
  await db.run("UPDATE transcript_promotions SET status = 'undone', undone_at = ? WHERE id = ?", [t, p.id]);
  // The version stays stamped only if an earlier promotion of it is still the live one.
  const earlier = await lastPromotion(db, show.id, slug);
  await db.run('UPDATE transcript_versions SET promoted_at = ?, updated_at = ? WHERE show_id = ? AND slug = ? AND version = ?', [earlier && earlier.version === p.version ? earlier.promoted_at : null, t, show.id, slug, p.version]);
  io.log?.({ transcribe: 'promotion-undone', slug, promotion: p.id });
  return { ...plan, status: 'undone', at: t };
}
