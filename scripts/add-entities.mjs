#!/usr/bin/env node
// The step that adds people/episode credits to production D1, and then fetches photos for anyone new.
// Use it after adding an episode (or people) to data/<show>/entities.json (scripts/extract-entities.py):
//   node scripts/add-entities.mjs reactpodcast            # dry run: writes the SQL and shows what would happen
//   JOBS_TOKEN=... node scripts/add-entities.mjs reactpodcast --apply
// --apply: 1. scripts/seed-entities.py <show> (adds missing rows only; D1 edits win) -> wrangler d1 execute --remote
//          2. POST /_jobs/person-photos {missing:true}: every person on an episode with no photo gets one from their
//             linked X (else GitHub) avatar, uploaded to R2 at <show>/people/<slug>.jpg and set on people.image_key
//          3. records the new photos in data/<show>/person-photos.json so git matches production
//             (then re-run extract-entities.py and commit; review the new photo: it was picked automatically)
// Options: --origin (default https://chantastic.fm), --database (default podcast-host), --skip-photos.
import { parseArgs } from 'node:util';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runRemoteJob } from './run-job.mjs';

const { values: o, positionals: [show] } = parseArgs({ allowPositionals: true, options: {
  apply: { type: 'boolean' }, 'skip-photos': { type: 'boolean' },
  origin: { type: 'string', default: 'https://chantastic.fm' }, database: { type: 'string', default: 'podcast-host' } } });
if (!show) { console.error('usage: add-entities.mjs <show> [--apply] [--skip-photos]'); process.exit(2); }

const sqlFile = join(mkdtempSync(join(tmpdir(), 'entities-')), `${show}-entities.sql`);
writeFileSync(sqlFile, execFileSync('python3', ['scripts/seed-entities.py', show], { encoding: 'utf8' }));
console.log(`1. seed SQL: ${sqlFile}`);
if (!o.apply) {
  console.log(`   dry run: would run  npx wrangler d1 execute ${o.database} --remote --file ${sqlFile}`);
  if (!o['skip-photos']) console.log(`2. dry run: would POST ${o.origin}/_jobs/person-photos {"missing":true} and record new photos in data/${show}/person-photos.json`);
  process.exit(0);
}
execFileSync('npx', ['wrangler', 'd1', 'execute', o.database, '--remote', '--file', sqlFile], { stdio: 'inherit' });
if (o['skip-photos']) process.exit(0);

const results = await runRemoteJob('person-photos', { missing: true }, { origin: o.origin });
const added = results.flatMap((r) => r.added || []), none = results.flatMap((r) => r.none || []);
console.log(`2. photos: ${added.length} added${none.length ? `, ${none.length} without a usable photo: ${none.join(' | ')}` : ''}`);
const path = `data/${show}/person-photos.json`;
const doc = JSON.parse(readFileSync(path, 'utf8'));
for (const a of added) if (a.key.startsWith(`${show}/`)) doc.people[a.slug] = { ...(doc.people[a.slug] || {}), key: a.key, source: a.source };
doc.people = Object.fromEntries(Object.entries(doc.people).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(path, JSON.stringify(doc, null, 1) + '\n');
for (const a of added) console.log(`   ${a.slug}: ${a.source} -> ${o.origin}/media/${a.key}  (auto-picked: check it is really them)`);
console.log(`3. recorded in ${path}; now run scripts/extract-entities.py and commit.`);
