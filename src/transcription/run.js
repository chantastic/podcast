// The transcript re-run, show-agnostic. Callers pass `io` (src/transcription/io.js: the Worker bindings, or the
// wrangler CLI for scripts/transcribe.mjs) so the same code runs in both places:
//   io = { db: { all(sql, params), run(sql, params), chunk? }, media: { head(key), get(key), put(key, body, type) },
//          fetch, apiKey, now(), log(obj) }
//
// submitRun: for each episode -> seeds + prompt -> fingerprint -> skip if a completed/in-flight version matches ->
//   estimate cost -> (all episodes) check run + month caps -> insert a 'submitted' version -> send to the provider.
//   Nothing is sent if any cap would be exceeded. Never touches the live `transcripts` row.
// syncRun: for each submitted version, ask the provider; when done, name speakers from the episode's people (never
//   from a previous transcript), write <prefix>transcripts/versions/<slug>/<v>.{json,vtt,md} (stage A output: the raw
//   AssemblyAI JSON + uncorrected captions) to R2 and complete the D1 row (or mark it failed).
// Stage A is cached by audio hash + seeds + model (the fingerprint). Stages B and C: src/transcription/correct.js.
import { buildSeeds, fingerprint, estimateUsd } from './seeds.js';
import { loadInputsD1 } from './inputs.js';
import { requestBody, submit, getTranscript } from './assemblyai.js';
import { toSegments, nameSpeakersFromPeople, renderMarkdown, renderVtt } from './result.js';
import { isGroupEpisode, speakerIdentificationRequest, shouldFollowUpSpeakerId, speakerIdFromTranscript, diarizedSpeaker, applySpeakerIdMapping, identifySpeakers } from './speaker-id.js';
import * as store from './store.js';
import { wordSegments, toCues } from './cues.js';

const round = (n) => Math.round(n * 10000) / 10000;
const mediaUrl = (show, key) => `${show.environments.production.mediaOrigin}/${key.split('/').map(encodeURIComponent).join('/')}`;

export async function planEpisode(io, { show, config }, input) {
  const showTerms = await store.showSeedTerms(io.db, show.id);
  const seeds = buildSeeds({ config, ...input, showTerms, notesFromEntities: show.notesFromEntities === true });
  const head = await io.media.head(input.episode.audioKey);
  if (!head) throw new Error(`audio not found in R2: ${input.episode.audioKey}`);
  const seconds = Number(input.episode.durationSeconds);
  // No free-text prompt (brief section 1): key terms only.
  const params = { speech_models: [config.speechModel], speaker_labels: !!config.speakerLabels, punctuate: true, format_text: true, keyterms_prompt: seeds.keyterms };
  // Group episodes (more than one guest, a panel, or 3+ credited people) request Speaker Identification
  // on the original transcription. Effort is always low. Single-guest episodes skip it.
  const speakerId = !!(config.speakerLabels && isGroupEpisode(input.people));
  if (speakerId) params.speech_understanding = { request: { speaker_identification: speakerIdentificationRequest(input.people) } };
  const fp = await fingerprint({ provider: config.provider, audio: { key: input.episode.audioKey, etag: String(head.etag || '').replace(/"/g, ''), size: head.size ?? null }, params });
  const costUsd = estimateUsd(seconds, config.pricing, { keyterms: seeds.keyterms.length > 0, prompt: false, speakerLabels: !!config.speakerLabels, speakerId });
  if (seeds.overLimit) io.log?.({ transcribe: 'seed-limit', slug: input.episode.slug, count: seeds.count, limit: seeds.limit });
  return { slug: input.episode.slug, number: input.episode.number, title: input.episode.title, audioKey: input.episode.audioKey, seconds, params, fingerprint: fp, costUsd, seeds };
}

export async function submitRun(io, { show, config }, { episodes, dryRun = false, force = false, maxRunUsd, forceFailure, webhook } = {}) {
  const caps = config.caps || {};
  if (!Array.isArray(episodes) || !episodes.length) throw new Error('episodes: give a list of episode numbers');
  if (caps.maxEpisodesPerRun && episodes.length > caps.maxEpisodesPerRun) throw new Error(`${episodes.length} episodes is over caps.maxEpisodesPerRun (${caps.maxEpisodesPerRun})`);
  const { inputs, missing } = await loadInputsD1(io.db, show.id, episodes);
  if (missing.length) throw new Error(`no such episode: ${missing.join(', ')}`);

  const plans = [];
  for (const input of inputs) {
    const plan = await planEpisode(io, { show, config }, input);
    const match = force ? null : await store.findActive(io.db, show.id, plan.fingerprint);
    plans.push({ ...plan, skip: match ? { version: match.version, status: match.status, providerId: match.provider_id } : null });
  }
  const todo = plans.filter((p) => !p.skip);
  const runUsd = round(todo.reduce((a, p) => a + p.costUsd, 0));
  const runCap = Math.min(caps.runUsd ?? Infinity, maxRunUsd ?? Infinity);
  const monthUsd = round(await store.monthSpendUsd(io.db, io.now()));
  const summary = (extra) => ({
    episodes: plans.map((p) => ({ slug: p.slug, title: p.title, seconds: p.seconds, seeds: p.seeds.count, seedLimit: p.seeds.limit, overSeedLimit: p.seeds.overLimit || undefined, costUsd: p.costUsd, fingerprint: p.fingerprint.slice(0, 16), skipped: p.skip ? `same fingerprint as version ${p.skip.version} (${p.skip.status})` : undefined, ...(extra[p.slug] || {}) })),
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
      const body = requestBody({ audioUrl, model: config.speechModel, keyterms: p.params.keyterms_prompt, speakerLabels: config.speakerLabels, webhook, speechUnderstanding: p.params.speech_understanding });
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
  const [ep] = await io.db.all('SELECT title, guid FROM episodes WHERE show_id = ? AND slug = ?', [show.id, row.slug]);
  const people = ep ? await io.db.all('SELECT p.slug, p.name, ep.role FROM episode_people ep JOIN people p ON p.slug = ep.person_slug WHERE ep.show_id = ? AND ep.episode_guid = ? ORDER BY ep.position', [show.id, ep.guid]) : [];
  const params = typeof row.params === 'string' ? JSON.parse(row.params) : row.params || {};
  const alreadyRequested = !!params.speech_understanding?.request?.speaker_identification;
  let sidRaw = raw;
  let followedUp = false;
  const letterSegments = (doc) => {
    const mapping = speakerIdFromTranscript(doc)?.mapping;
    return (doc.utterances || []).map((u) => ({ start_ms: u.start, end_ms: u.end, speaker: diarizedSpeaker(u, mapping), text: String(u.text || '').trim() }));
  };
  // Fallback: metadata did not request it, but stage A found 3+ voices and no host introduction.
  if (shouldFollowUpSpeakerId(letterSegments(raw), people, { alreadyRequested }) && row.provider_id) {
    const extra = estimateUsd(raw.audio_duration, config.pricing, { keyterms: false, prompt: false, speakerLabels: false, speakerId: true });
    const month = round(await store.monthSpendUsd(io.db, io.now()));
    const caps = config.caps || {};
    if (caps.monthUsd != null && month + extra > caps.monthUsd) {
      io.log?.({ transcribe: 'speaker-id-skipped', slug: row.slug, version: row.version, why: 'month cap' });
    } else {
      const sid = await identifySpeakers(io.fetch, io.apiKey, { transcriptId: row.provider_id, people });
      sidRaw = { ...raw, speech_understanding: sid.speech_understanding || sid };
      followedUp = true;
      await io.media.put(`${show.r2Prefix}transcripts/versions/${row.slug}/${row.version}/speaker-id.json`, JSON.stringify({ transcript_id: row.provider_id, effort: 'low', response: sid }), 'application/json; charset=utf-8');
    }
  }
  const mapping = speakerIdFromTranscript(sidRaw)?.mapping;
  let named = nameSpeakersFromPeople(toSegments(sidRaw).length ? toSegments({ ...sidRaw, utterances: (sidRaw.utterances || []).map((u) => ({ ...u, speaker: diarizedSpeaker(u, mapping) })) }) : letterSegments(sidRaw), people, { speakerNames: config.speakerNames || {}, openingRead: config.openingRead || 'host' });
  if (mapping) named = applySpeakerIdMapping(named, mapping, people);
  const keys = { json: store.versionKey(show, row.slug, row.version, 'json'), vtt: store.versionKey(show, row.slug, row.version, 'vtt'), md: store.versionKey(show, row.slug, row.version, 'md') };
  if (forceFailure === 'store') throw new Error('forced failure before writing the draft (forceFailure: store)');
  await io.media.put(keys.json, JSON.stringify(sidRaw), 'application/json; charset=utf-8');
  // Captions are sentence-level cues from the word list; the stored segments stay speaker turns (the page shows turns).
  const cues = toCues(wordSegments(sidRaw).map((s, i) => ({ ...s, speaker_name: named.segments[i].speaker_name })), config.cues);
  await io.media.put(keys.vtt, renderVtt(cues), 'text/vtt; charset=utf-8');
  await io.media.put(keys.md, renderMarkdown({ title: ep?.title || row.slug, segments: named.segments }), 'text/markdown; charset=utf-8');
  const speakerIdBilled = alreadyRequested || followedUp;
  const costUsd = estimateUsd(raw.audio_duration, config.pricing, { keyterms: (params.keyterms_prompt || []).length > 0, prompt: !!params.prompt, speakerLabels: !!params.speaker_labels, speakerId: speakerIdBilled });
  await store.markCompleted(io.db, k, { text: raw.text || '', segments: named.segments, speakers: named.speakers, speakerMap: named.speakerMap, durationSeconds: raw.audio_duration, costUsd, speechModel: raw.speech_model_used || config.speechModel, keys }, io.now());
  await store.stageADone(io.db, show.id, row.slug, row.created_at);
  return { version: row.version, costUsd, speakers: named.matches, doubts: named.doubts, keys, speakerId: speakerIdBilled ? (followedUp ? 'follow-up' : 'inline') : undefined };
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
