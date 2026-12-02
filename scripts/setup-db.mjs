// Builds a D1 database from the repo: every migrations/*.sql in order, then the entities and episodes seed from
// data/<show>/ (the same order test/support uses). Two targets, each pinned to one database by name:
//
//   npm run db:local [-- <show>] [--reset | --if-missing]   local D1 that `npm run dev` reads (.wrangler/state)
//     --reset deletes the local state first; --if-missing (run by `predev`) does nothing when it already exists.
//   npm run db:preview                                       the REMOTE preview D1 (podcast-host-preview), rebuilt
//     from scratch: every table, view and trigger is dropped first. Run by the preview Worker's deploy commands.
//
// Production (podcast-host) is never a target: the remote mode only ever names podcast-host-preview with
// `--env preview`, and the local mode always passes --local. Both pass -c wrangler.jsonc so a built dist/ config
// (which `astro build` redirects wrangler to) can't change which database is meant.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const remotePreview = args.includes('--remote-preview');
const show = args.find((a) => !a.startsWith('--')) || 'reactpodcast';
if (!/^[a-z0-9-]+$/.test(show)) throw new Error(`bad show id: ${show}`);

const target = remotePreview
  ? ['podcast-host-preview', '--remote', '--env', 'preview', '-c', 'wrangler.jsonc']
  : ['podcast-host', '--local', '-c', 'wrangler.jsonc'];
const wrangler = (extra, opts = {}) => execFileSync('npx', ['wrangler', 'd1', 'execute', ...target, ...extra], { encoding: 'utf8', maxBuffer: 1 << 28, ...opts });
const d1 = (file) => wrangler(['--file', file, '--yes'], { stdio: ['ignore', 'ignore', 'inherit'] });

const STATE = '.wrangler/state/v3/d1';
if (!remotePreview) {
  if (args.includes('--reset')) rmSync(STATE, { recursive: true, force: true });
  if (args.includes('--if-missing') && existsSync(STATE)) process.exit(0);
  if (args.includes('--if-missing')) console.log('No local D1 yet: building it once (npm run db:local -- --reset rebuilds it).');
}

const dir = mkdtempSync(join(tmpdir(), 'podcast-db-'));
try {
  if (remotePreview) {
    // Drop everything the repo's migrations created (D1's own _cf_* tables stay). Triggers and views first, then
    // tables with foreign keys deferred, so the order between parent and child tables does not matter.
    const rows = JSON.parse(wrangler(['--json', '--command', "SELECT type, name FROM sqlite_master WHERE type IN ('trigger','view','table') AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"]))[0].results;
    const order = { trigger: 0, view: 1, table: 2 };
    const drops = rows.sort((a, b) => order[a.type] - order[b.type]).map((r) => `DROP ${r.type.toUpperCase()} IF EXISTS "${r.name.replace(/"/g, '""')}";`);
    console.log(`reset podcast-host-preview: dropping ${rows.length} objects`);
    if (drops.length) { const f = join(dir, 'drop.sql'); writeFileSync(f, ['PRAGMA defer_foreign_keys = on;', ...drops].join('\n')); d1(f); }
  }
  for (const f of readdirSync('migrations').filter((f) => f.endsWith('.sql')).sort()) { console.log(`migrate ${f}`); d1(join('migrations', f)); }
  for (const script of ['seed-entities.py', 'seed-d1.py']) {
    const file = join(dir, script.replace('.py', '.sql'));
    writeFileSync(file, execFileSync('python3', [join('scripts', script), show], { maxBuffer: 1 << 28 }));
    console.log(`seed ${script} ${show}`); d1(file);
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log(remotePreview ? 'podcast-host-preview D1 rebuilt from the repo' : 'local D1 ready: npm run dev, then open http://localhost:4321');
