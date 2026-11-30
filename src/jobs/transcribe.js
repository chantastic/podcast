// Transcript re-runs as on-demand jobs (no cron). Both write only transcript_versions rows and
// <prefix>transcripts/versions/... in R2; the live transcript (transcripts table, served pages, VTT) is never touched.
//   POST /_jobs/transcribe       { "episodes": [61, 51], "dryRun"?: true, "force"?: true, "maxRunUsd"?: 1, "show"?: "reactpodcast" }
//     -> stage A: plans each episode (lean key terms, no prompt + fingerprint + cost), skips fingerprints already done or in flight,
//        refuses the whole run if the run cap or the month cap would be exceeded, then submits to AssemblyAI.
//   POST /_jobs/transcribe-sync  { "episodes"?: [...] }  -> collects finished results into draft versions.
// If the Worker has TRANSCRIBE_WEBHOOK_SECRET, submissions carry a webhook to /_hooks/assemblyai, which runs the sync
// for that transcript as soon as it is done; transcribe-sync is the fallback (and what the CLI uses).
// Needs the Worker secret ASSEMBLYAI_API_KEY (also the LLM Gateway key for stage B, src/transcription/correct.js, which
// runs from the CLI in this step). Switch off with JOB_TRANSCRIBE_DISABLED=1.
import { submitRun, syncRun } from '../transcription/run.js';
import { workerIo } from '../transcription/io.js';

// Loaded lazily: shows/index.js imports JSON, which the bundler handles but plain Node (test/jobs.test.mjs) does not.
export async function showContext(id) {
  const { SHOWS, TRANSCRIPTION } = await import('../../shows/index.js');
  id ??= SHOWS[0].id;
  const show = SHOWS.find((s) => s.id === id);
  const config = TRANSCRIPTION[id];
  if (!show || !config) throw new Error(`no transcription settings for show ${id}`);
  return { show, config };
}

export const webhookFor = (env, show) => (env.TRANSCRIBE_WEBHOOK_SECRET
  ? { url: `${show.environments.production.siteOrigin}/_hooks/assemblyai`, headerName: 'x-webhook-secret', headerValue: env.TRANSCRIBE_WEBHOOK_SECRET }
  : undefined);

export const transcribe = {
  name: 'transcribe',
  description: 'Re-transcribe episodes with per-episode key terms into NEW draft versions (never replaces live). Params: { episodes, dryRun?, force?, maxRunUsd? }',
  async run(env, params = {}) {
    const ctx = await showContext(params.show);
    return submitRun(workerIo(env), ctx, { episodes: params.episodes, dryRun: !!params.dryRun, force: !!params.force, maxRunUsd: params.maxRunUsd, webhook: webhookFor(env, ctx.show) });
  },
};

export const transcribeSync = {
  name: 'transcribe-sync',
  description: 'Collect finished transcriptions into draft versions. Params: { episodes? }',
  async run(env, params = {}) {
    return syncRun(workerIo(env), await showContext(params.show), { episodes: params.episodes });
  },
};

const sameText = async (a, b) => {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s)))));
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let d = 0; for (let i = 0; i < u.length; i++) d |= u[i] ^ v[i];
  return d === 0;
};

// POST /_hooks/assemblyai (AssemblyAI webhook: { transcript_id, status }). 404 unless TRANSCRIBE_WEBHOOK_SECRET is set.
export async function handleAssemblyAiWebhook(request, env) {
  if (!env.TRANSCRIBE_WEBHOOK_SECRET) return new Response('Not found', { status: 404 });
  if (request.method !== 'POST') return new Response('POST only', { status: 405 });
  if (!(await sameText(request.headers.get('x-webhook-secret') || '', env.TRANSCRIBE_WEBHOOK_SECRET))) return new Response('unauthorized', { status: 401 });
  let body; try { body = JSON.parse(await request.text()); } catch { return new Response('bad json', { status: 400 }); }
  if (!body?.transcript_id) return new Response('no transcript_id', { status: 400 });
  const result = await syncRun(workerIo(env), await showContext(), { providerId: body.transcript_id });
  console.log(JSON.stringify({ hook: 'assemblyai', transcript_id: body.transcript_id, status: body.status, ...result }));
  return new Response(JSON.stringify(result), { status: 200, headers: { 'content-type': 'application/json' } });
}
