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
// Entities before episodes: the 0005 triggers touch episodes.updated_at on entity inserts, and seeding them first keeps
// the fixture's updated_at at the column default (deterministic Last-Modified) exactly as before 0005.
for (const script of ['seed-entities.py', 'seed-d1.py']) db.exec(execFileSync('python3', [`scripts/${script}`, 'reactpodcast'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }));
db.exec(readFileSync(`${root}test/fixtures/d1/transcripts.sql`, 'utf8'));

const plain = (r) => (r ? { ...r } : null);
function statement(sql, params = []) {
  return {
    bind: (...p) => statement(sql, p),
    async all() { return { results: db.prepare(sql).all(...params).map(plain), success: true }; },
    async first(col) { const r = plain(db.prepare(sql).get(...params)); return col ? (r?.[col] ?? null) : r; },
    async run() { db.prepare(sql).run(...params); return { success: true }; },
  };
}

const vttBody = new TextEncoder().encode('WEBVTT\n\n1\n00:00:06.660 --> 00:00:20.510\nSponsor: This episode of React Podcast is brought to you by ReactTraining.com.\n');
const mediaObject = (key, body) => ({
  body, size: body.byteLength, httpEtag: '"fixture-vtt"', uploaded: new Date('2026-11-29T00:00:00Z'),
  writeHttpMetadata(h) { h.set('content-type', key.endsWith('.vtt') ? 'text/vtt; charset=utf-8' : 'application/octet-stream'); },
});
const objects = new Map([
  ['transcripts/18.vtt', vttBody],
  ['transcripts/14.vtt', vttBody],
  ['reactpodcast/transcripts/versions/51/2.vtt', vttBody],
  ['reactpodcast/test/art.jpg', new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], // a plain media object (edge cache tests)
]);
export const env = {
  DB: { prepare: (sql) => statement(sql) },
  MEDIA: {
    async head(key) { const body = objects.get(key); return body ? mediaObject(key, body) : null; },
    async get(key) { const body = objects.get(key); return body ? mediaObject(key, body) : null; },
  },
};
