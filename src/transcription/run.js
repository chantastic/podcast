// The transcript re-run, show-agnostic. Callers pass `io` (src/transcription/io.js: the Worker bindings, or the
// wrangler CLI for scripts/transcribe.mjs) so the same code runs in both places:
//   io = { db: { all(sql, params), run(sql, params), chunk? }, media: { head(key), get(key), put(key, body, type) },
//          fetch, apiKey, now(), log(obj) }
//
// submitRun: for each episode -> seeds + prompt -> fingerprint -> skip if a completed/in-flight version matches ->
//   estimate cost -> (all episodes) check run + month caps -> insert a 'submitted' version -> send to the provider.
//   Nothing is sent if any cap would be exceeded. Never touches the live `transcripts` row.
// syncRun: for each submitted version, ask the provider; when done, name speakers against the live transcript,
//   write <prefix>transcripts/versions/<slug>/<v>.{json,vtt,md} to R2 and complete the D1 row (or mark it failed).
import { buildSeeds, fingerprint, estimateUsd } from './seeds.js';
import { loadInputsD1 } from './inputs.js';
import { requestBody, submit, getTranscript } from './assemblyai.js';
import { toSegments, nameSpeakers, renderMarkdown, renderVtt } from './result.js';
import * as store from './store.js';

const round = (n) => Math.round(n * 10000) / 10000;
const mediaUrl = (show, key) => `${show.environments.production.mediaOrigin}/${key.split('/').map(encodeURIComponent).join('/')}`;

export async function planEpisode(io, { show, config }, input) {
  const seeds = buildSeeds({ config, ...input, notesFromEntities: show.notesFromEntities === true });
  const head = await io.media.head(input.episode.audioKey);
  if (!head) throw new Error(`audio not found in R2: ${input.episode.audioKey}`);
  const live = await store.liveTranscript(io.db, show.id, input.episode.slug);
  const seconds = Number(live?.audio_duration_seconds || input.episode.durationSeconds);
  const params = { speech_models: [config.speechModel], speaker_labels: !!config.speakerLabels, punctuate: true, format_text: true, keyterms_prompt: seeds.keyterms, prompt: seeds.prompt };
  const fp = await fingerprint({ provider: config.provider, audio: { key: input.episode.audioKey, etag: String(head.etag || '').replace(/"/g, ''), size: head.size ?? null }, params });
  const costUsd = estimateUsd(seconds, config.pricing, { keyterms: seeds.keyterms.length > 0, prompt: !!seeds.prompt, speakerLabels: !!config.speakerLabels });
  return { slug: input.episode.slug, number: input.episode.number, title: input.episode.title, audioKey: input.episode.audioKey, seconds, params, fingerprint: fp, costUsd, seeds, hasLive: !!live, handEdited: !!live?.hand_edited, handEditNote: live?.hand_edit_note || null };
}

// approveHandEdited: episode numbers/slugs whose live transcript is hand-edited and may still be re-run (a human said so).
export async function submitRun(io, { show, config }, { episodes, dryRun = false, force = false, maxRunUsd, forceFailure, webhook, approveHandEdited = [] } = {}) {
  const caps = config.caps || {};
  if (!Array.isArray(episodes) || !episodes.length) throw new Error('episodes: give a list of episode numbers');
  if (caps.maxEpisodesPerRun && episodes.length > caps.maxEpisodesPerRun) throw new Error(`${episodes.length} episodes is over caps.maxEpisodesPerRun (${caps.maxEpisodesPerRun})`);
  const { inputs, missing } = await loadInputsD1(io.db, show.id, episodes);
  if (missing.length) throw new Error(`no such episode: ${missing.join(', ')}`);

  const plans = [];
  for (const input of inputs) {
    const plan = await planEpisode(io, { show, config }, input);
    const approved = approveHandEdited.map(String).some((a) => a === plan.slug || a === String(plan.number));
    if (plan.handEdited && !approved) { plans.push({ ...plan, skip: { handEdited: true } }); continue; }
    const match = force ? null : await store.findActive(io.db, show.id, plan.fingerprint);
    plans.push({ ...plan, skip: match ? { version: match.version, status: match.status, providerId: match.provider_id } : null, handEditApproved: plan.handEdited && approved });
  }
  const todo = plans.filter((p) => !p.skip);
  const runUsd = round(todo.reduce((a, p) => a + p.costUsd, 0));
  const runCap = Math.min(caps.runUsd ?? Infinity, maxRunUsd ?? Infinity);
  const monthUsd = round(await store.monthSpendUsd(io.db, io.now()));
  const summary = (extra) => ({
    episodes: plans.map((p) => ({ slug: p.slug, title: p.title, seconds: p.seconds, keyterms: p.seeds.keyterms.length, costUsd: p.costUsd, fingerprint: p.fingerprint.slice(0, 16), skipped: p.skip?.handEdited ? `live transcript is hand-edited (${p.handEditNote || 'no note'}); needs approval (approveHandEdited)` : p.skip ? `same fingerprint as version ${p.skip.version} (${p.skip.status})` : undefined, handEditApproved: p.handEditApproved || undefined, ...(extra[p.slug] || {}) })),
    runUsd, runCapUsd: runCap === Infinity ? null : runCap, monthSpentUsd: monthUsd, monthCapUsd: caps.monthUsd ?? null, dryRun,
  });
  if (runUsd > runCap) throw new Error(`estimated $${runUsd} is over the run cap $${runCap}; nothing submitted`);
  if (caps.monthUsd != null && monthUsd + runUsd > caps.monthUsd) throw new Error(`month spend $${monthUsd} + $${runUsd} is over the month cap $${caps.monthUsd}; nothing submitted`);
  if (dryRun || !todo.length) return summary({});

  const out = {};
  for (const p of todo) {
    const version = await store.nextVersion(io.db, show.id, p.slug);
    const k = { showId: show.id, slug: p.slug, version };
    await store.insertSubmitted(io.db, { ...k, fingerprint: p.fingerprint, provider: config.provider, speechModel: config.speechModel, params: p.params, costEstimateUsd: p.costUsd, durationSeconds: p.seconds }, io.now());
    try {
      // forceFailure 'audio' (demo/test): point the provider at a URL that 404s; it fails at download, at no charge.
      const audioUrl = forceFailure === 'audio' ? mediaUrl(show, `${show.r2Prefix}audio/does-not-exist-${version}.mp3`) : mediaUrl(show, p.audioKey);
      const body = requestBody({ audioUrl, model: config.speechModel, keyterms: p.params.keyterms_prompt, prompt: p.params.prompt, speakerLabels: config.speakerLabels, webhook });
      const res = await submit(io.fetch, io.apiKey, body);
      await store.setProviderId(io.db, k, res.id, io.now());
      out[p.slug] = { version, providerId: res.id, status: res.status };
      io.log?.({ transcribe: 'submitted', slug: p.slug, version, providerId: res.id, costUsd: p.costUsd });
    } catch (err) {
      await store.markFailed(io.db, k, err?.message || err, io.now());
      out[p.slug] = { version, failed: String(err?.message || err) };
    }
  }
  return summary(out);
}

// Process one completed provider result into a draft version.
export async function completeVersion(io, { show, config }, row, raw, { forceFailure } = {}) {
  const k = { showId: show.id, slug: row.slug, version: row.version };
  const live = await store.liveTranscript(io.db, show.id, row.slug);
  const [ep] = await io.db.all('SELECT title FROM episodes WHERE show_id = ? AND slug = ?', [show.id, row.slug]);
  const named = nameSpeakers(toSegments(raw), live);
  const keys = { json: store.versionKey(show, row.slug, row.version, 'json'), vtt: store.versionKey(show, row.slug, row.version, 'vtt'), md: store.versionKey(show, row.slug, row.version, 'md') };
  if (forceFailure === 'store') throw new Error('forced failure before writing the draft (forceFailure: store)');
  await io.media.put(keys.json, JSON.stringify(raw), 'application/json; charset=utf-8');
  await io.media.put(keys.vtt, renderVtt(named.segments), 'text/vtt; charset=utf-8');
  await io.media.put(keys.md, renderMarkdown({ title: ep?.title || row.slug, segments: named.segments }), 'text/markdown; charset=utf-8');
  const params = typeof row.params === 'string' ? JSON.parse(row.params) : row.params || {};
  const costUsd = estimateUsd(raw.audio_duration, config.pricing, { keyterms: (params.keyterms_prompt || []).length > 0, prompt: !!params.prompt, speakerLabels: !!params.speaker_labels });
  await store.markCompleted(io.db, k, { text: raw.text || '', segments: named.segments, speakers: named.speakers, speakerMap: named.speakerMap, durationSeconds: raw.audio_duration, costUsd, speechModel: raw.speech_model_used || config.speechModel, keys }, io.now());
  return { version: row.version, costUsd, speakers: named.matches, doubts: named.doubts, keys };
}

export async function syncRun(io, ctx, { episodes, providerId, forceFailure } = {}) {
  const { show } = ctx;
  let rows = await store.pending(io.db, show.id, episodes?.map(String));
  if (providerId) rows = rows.filter((r) => r.provider_id === providerId);
  const results = [];
  for (const row of rows) {
    const k = { showId: show.id, slug: row.slug, version: row.version };
    try {
      const raw = await getTranscript(io.fetch, io.apiKey, row.provider_id);
      if (raw.status === 'error') { await store.markFailed(io.db, k, `provider: ${raw.error}`, io.now()); results.push({ slug: row.slug, version: row.version, status: 'failed', error: raw.error }); continue; }
      if (raw.status !== 'completed') { results.push({ slug: row.slug, version: row.version, status: raw.status }); continue; }
      const done = await completeVersion(io, ctx, row, raw, { forceFailure });
      results.push({ slug: row.slug, status: 'completed', ...done });
    } catch (err) {
      await store.markFailed(io.db, k, err?.message || err, io.now());
      results.push({ slug: row.slug, version: row.version, status: 'failed', error: String(err?.message || err) });
    }
  }
  return { checked: rows.length, results, pending: results.filter((r) => !['completed', 'failed'].includes(r.status)).length };
}
