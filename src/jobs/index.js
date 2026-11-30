// Jobs. Each job is a module in src/jobs/ exporting { name, description, run(env, params), cron? } and is registered
// in JOBS below. Every job can be run on demand: POST /_jobs/<name> with a JSON body of params (src/jobs/http.js;
// scripts/run-job.mjs is the CLI). A job MAY also set `cron`; then wrangler.jsonc "triggers.crons" must list it
// (test/jobs.test.mjs checks both ways) and src/worker.js's scheduled() runs it. None has a cron today.
// To switch a job off without a code change, set the var JOB_<NAME>_DISABLED=1 (e.g. JOB_PERSON_PHOTOS_DISABLED).
import personPhotos from './person-photos.js';
import { transcribe, transcribeSync } from './transcribe.js';

export const JOBS = [personPhotos, transcribe, transcribeSync];

const disabledVar = (name) => `JOB_${name.toUpperCase().replace(/-/g, '_')}_DISABLED`;
export const findJob = (name, jobs = JOBS) => jobs.find((j) => j.name === name) || null;

// Run one job; logs one JSON line (Workers Logs are persisted) and returns { job, ok, ...summary | error }.
export async function runJob(job, env, params = {}) {
  if (env[disabledVar(job.name)]) {
    console.log(JSON.stringify({ job: job.name, skipped: 'disabled' }));
    return { job: job.name, ok: false, skipped: 'disabled' };
  }
  const started = Date.now();
  try {
    const summary = await job.run(env, params);
    console.log(JSON.stringify({ job: job.name, ok: true, ms: Date.now() - started, ...summary }));
    return { job: job.name, ok: true, ...summary };
  } catch (err) {
    console.error(JSON.stringify({ job: job.name, ok: false, ms: Date.now() - started, error: String(err?.stack || err) }));
    return { job: job.name, ok: false, error: String(err?.message || err) };
  }
}

// Cron entry (src/worker.js scheduled()): runs every job whose cron matches, and fails the invocation if one failed.
export async function runScheduled(controller, env, ctx, jobs = JOBS) {
  const results = [];
  for (const job of jobs.filter((j) => j.cron && j.cron === controller.cron)) {
    results.push(await runJob(job, env, { now: new Date(controller.scheduledTime ?? Date.now()), ctx }));
  }
  const failed = results.filter((r) => !r.ok && !r.skipped);
  if (failed.length) throw new Error(`scheduled job failed: ${failed.map((r) => r.job).join(', ')}`);
  return results;
}
