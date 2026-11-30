// On-demand jobs over HTTP: POST /_jobs/<name> with a JSON body of the job's params, e.g.
//   curl -X POST https://chantastic.fm/_jobs/person-photos -H "authorization: Bearer $JOBS_TOKEN" -d '{"missing":true}'
// (scripts/run-job.mjs wraps this and follows `next` for batched jobs). Requires the Worker secret JOBS_TOKEN; without
// it the route does not exist (404). Responses are never cached.
import { JOBS, findJob, runJob } from './index.js';

const json = (status, body) => new Response(JSON.stringify(body, null, 1) + '\n', { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

async function sameSecret(a, b) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let d = 0;
  for (let i = 0; i < u.length; i++) d |= u[i] ^ v[i];
  return d === 0;
}

export async function handleJobRequest(request, env, jobs = JOBS) {
  const url = new URL(request.url);
  if (!env.JOBS_TOKEN) return new Response('Not found', { status: 404 });
  const auth = request.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ') || !(await sameSecret(auth.slice(7), env.JOBS_TOKEN))) return json(401, { error: 'unauthorized' });
  const name = url.pathname.replace(/^\/_jobs\/?/, '');
  if (!name && request.method === 'GET') return json(200, { jobs: jobs.map((j) => ({ name: j.name, description: j.description, cron: j.cron || null })) });
  const job = findJob(name, jobs);
  if (!job) return json(404, { error: `no job ${name}` });
  if (request.method !== 'POST') return json(405, { error: 'POST only' });
  let params = {};
  try { const body = (await request.text()).trim(); params = body ? JSON.parse(body) : {}; } catch { return json(400, { error: 'body must be JSON' }); }
  if (typeof params !== 'object' || Array.isArray(params) || params === null) return json(400, { error: 'body must be a JSON object' });
  const result = await runJob(job, env, params);
  return json(result.ok ? 200 : result.skipped ? 409 : 500, result);
}
