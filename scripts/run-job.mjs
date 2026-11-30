#!/usr/bin/env node
// Run a job (src/jobs/) on the deployed Worker, on demand. Follows `next` for batched jobs.
//   JOBS_TOKEN=... node scripts/run-job.mjs person-photos --missing             # people on an episode without a photo
//   JOBS_TOKEN=... node scripts/run-job.mjs person-photos --slug jonathan-cutrell  # refresh one (repeat --slug for more)
//   JOBS_TOKEN=... node scripts/run-job.mjs person-photos --all                 # refresh everyone (needs UNAVATAR_API_KEY
//                                                                               #  on the Worker beyond ~25 X lookups/day)
//   options: --origin https://chantastic.fm (default; staging: https://podcast-host.chantastic.workers.dev) --batch N
//            --list (show jobs)   --json (print the raw results)
// The token is the Worker secret JOBS_TOKEN (`npx wrangler secret put JOBS_TOKEN`); keep it out of shell history/logs.
import { parseArgs } from 'node:util';

export async function runRemoteJob(name, params, { origin = 'https://chantastic.fm', token = process.env.JOBS_TOKEN, fetchImpl = fetch } = {}) {
  if (!token) throw new Error('set JOBS_TOKEN (the Worker secret) in the environment');
  const results = [];
  let offset = params.offset ?? 0;
  for (;;) {
    const res = await fetchImpl(`${origin}/_jobs/${name}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ ...params, offset }) });
    const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    results.push(body);
    if (!res.ok || !body.ok) throw Object.assign(new Error(`${name}: ${body.error || body.skipped || res.status}`), { results });
    if (body.next == null) return results;
    offset = body.next;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values: o, positionals: [name] } = parseArgs({ allowPositionals: true, options: {
    missing: { type: 'boolean' }, all: { type: 'boolean' }, slug: { type: 'string', multiple: true }, batch: { type: 'string' },
    origin: { type: 'string', default: 'https://chantastic.fm' }, list: { type: 'boolean' }, json: { type: 'boolean' } } });
  if (o.list) {
    const r = await fetch(`${o.origin}/_jobs`, { headers: { authorization: `Bearer ${process.env.JOBS_TOKEN}` } });
    console.log(await r.text()); process.exit(r.ok ? 0 : 1);
  }
  if (!name) { console.error('usage: run-job.mjs <job> [--missing | --slug <slug>... | --all] [--batch N] [--origin URL]'); process.exit(2); }
  const params = { ...(o.missing ? { missing: true } : {}), ...(o.all ? { all: true } : {}), ...(o.slug ? { slugs: o.slug } : {}), ...(o.batch ? { batch: Number(o.batch) } : {}) };
  try {
    const results = await runRemoteJob(name, params, { origin: o.origin });
    console.log(o.json ? JSON.stringify(results, null, 1) : results.map((r) => JSON.stringify(r)).join('\n'));
  } catch (e) { console.error(e.message); if (e.results) console.error(JSON.stringify(e.results, null, 1)); process.exit(1); }
}
