// Test stand-in for `cloudflare:workers`: env.DB is an in-memory SQLite database (node:sqlite) built the same
// way production D1 is: every migrations/*.sql file, then the SQL emitted by scripts/seed-d1.py and
// scripts/seed-entities.py. It implements the slice of the D1 API the app uses: prepare().bind().all()/first().
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON;');
for (const f of readdirSync(`${root}migrations`).filter((f) => f.endsWith('.sql')).sort()) db.exec(readFileSync(`${root}migrations/${f}`, 'utf8'));
for (const script of ['seed-d1.py', 'seed-entities.py']) db.exec(execFileSync('python3', [`scripts/${script}`, 'reactpodcast'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }));

const plain = (r) => (r ? { ...r } : null);
function statement(sql, params = []) {
  return {
    bind: (...p) => statement(sql, p),
    async all() { return { results: db.prepare(sql).all(...params).map(plain), success: true }; },
    async first(col) { const r = plain(db.prepare(sql).get(...params)); return col ? (r?.[col] ?? null) : r; },
    async run() { db.prepare(sql).run(...params); return { success: true }; },
  };
}

export const env = { DB: { prepare: (sql) => statement(sql) } };
