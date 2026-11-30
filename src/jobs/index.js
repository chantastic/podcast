// Scheduled jobs. Each job is a module in src/jobs/ exporting { name, cron, description, run(env, ctx) } and is
// registered in JOBS below; wrangler.jsonc "triggers.crons" must list every job's cron (a test checks this).
// Jobs run inside the podcast-host Worker with its bindings (DB, MEDIA, ...). To switch one off without a deploy-time
// code change, set the var JOB_<NAME>_DISABLED=1 (e.g. JOB_PERSON_PHOTOS_DISABLED). Run one locally with
// `npx wrangler dev --test-scheduled` and `curl "http://localhost:8787/__scheduled?cron=<cron>"`.
import personPhotos from './person-photos.js';

export const JOBS = [personPhotos];

const disabledVar = (name) => `JOB_${name.toUpperCase().replace(/-/g, '_')}_DISABLED`;

export async function runScheduled(controller, env, ctx, jobs = JOBS) {
  const due = jobs.filter((j) => j.cron === controller.cron);
  const results = [];
  for (const job of due) {
    if (env[disabledVar(job.name)]) { console.log(JSON.stringify({ job: job.name, skipped: 'disabled' })); continue; }
    const started = Date.now();
    try {
      const summary = await job.run(env, { now: new Date(controller.scheduledTime ?? Date.now()), ctx });
      console.log(JSON.stringify({ job: job.name, ok: true, ms: Date.now() - started, ...summary }));
      results.push({ job: job.name, ok: true, ...summary });
    } catch (err) {
      console.error(JSON.stringify({ job: job.name, ok: false, ms: Date.now() - started, error: String(err?.stack || err) }));
      results.push({ job: job.name, ok: false, error: String(err) });
    }
  }
  if (results.some((r) => !r.ok)) throw new Error(`scheduled job failed: ${results.filter((r) => !r.ok).map((r) => r.job).join(', ')}`);
  return results;
}
