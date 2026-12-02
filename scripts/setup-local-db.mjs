// Builds the local D1 database that `npm run dev` reads (.wrangler/state): applies every migrations/*.sql in order,
// then seeds episodes and entities from data/<show>/. Usage: npm run db:local [-- <show>] (default reactpodcast).
// Pass --reset to delete the local D1 state first; --if-missing (run by `predev`) does nothing when a local database
// already exists. Never touches the remote database (every command passes --local).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const show = args.find((a) => !a.startsWith('--')) || 'reactpodcast';
if (!/^[a-z0-9-]+$/.test(show)) throw new Error(`bad show id: ${show}`);
const STATE = '.wrangler/state/v3/d1';
if (args.includes('--reset')) rmSync(STATE, { recursive: true, force: true });
if (args.includes('--if-missing') && existsSync(STATE)) process.exit(0);
if (args.includes('--if-missing')) console.log('No local D1 yet: building it once (npm run db:local -- --reset rebuilds it).');

const d1 = (file) => execFileSync('npx', ['wrangler', 'd1', 'execute', 'podcast-host', '--local', '--file', file], { stdio: ['ignore', 'ignore', 'inherit'] });
for (const f of readdirSync('migrations').filter((f) => f.endsWith('.sql')).sort()) { console.log(`migrate ${f}`); d1(join('migrations', f)); }

const dir = mkdtempSync(join(tmpdir(), 'podcast-seed-'));
try {
  for (const script of ['seed-d1.py', 'seed-entities.py']) {
    const file = join(dir, script.replace('.py', '.sql'));
    writeFileSync(file, execFileSync('python3', [join('scripts', script), show], { maxBuffer: 1 << 28 }));
    console.log(`seed ${script} ${show}`); d1(file);
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log('local D1 ready: npm run dev, then open http://localhost:4321');
