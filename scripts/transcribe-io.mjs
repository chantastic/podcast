// CLI `io` for src/transcription/run.js: remote D1 and R2 through wrangler (the logged-in account), provider calls
// from this machine with $ASSEMBLYAI_API_KEY. Parameters are inlined as SQL literals (wrangler has no binding flag),
// so large values are written in chunks (db.chunk) to stay under D1's 100 KB statement limit.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const lit = (v) => (v == null ? 'NULL' : typeof v === 'number' ? (Number.isFinite(v) ? String(v) : 'NULL') : typeof v === 'boolean' ? (v ? '1' : '0') : `'${String(v).replace(/'/g, "''")}'`);
export function inline(sql, params = []) {
  let i = 0;
  const out = sql.replace(/\?/g, () => { if (i >= params.length) throw new Error('too few params'); return lit(params[i++]); });
  if (i !== params.length) throw new Error('too many params');
  return out;
}

function wrangler(args, { input } = {}) {
  return execFileSync('npx', ['wrangler', ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, input, stdio: ['pipe', 'pipe', 'pipe'] });
}

export function cliIo({ database = 'podcast-host', bucket = 'reactpodcast-media', mediaOrigin, apiKey = process.env.ASSEMBLYAI_API_KEY, log = (o) => console.error(JSON.stringify(o)) } = {}) {
  // --command, not --file: remote --file goes through D1's import path and returns no rows.
  const d1 = (sql) => {
    const out = wrangler(['d1', 'execute', database, '--remote', '--json', '--command', sql]);
    const parsed = JSON.parse(out.slice(out.indexOf('[')));
    return parsed.flatMap((r) => r.results || []);
  };
  return {
    db: { all: async (sql, params) => d1(inline(sql, params)), run: async (sql, params) => { d1(inline(sql, params)); }, chunk: 40000 },
    media: {
      head: async (key) => {
        const res = await fetch(`${mediaOrigin}/${key.split('/').map(encodeURIComponent).join('/')}`, { method: 'HEAD' });
        return res.ok ? { etag: (res.headers.get('etag') || '').replace(/"/g, ''), size: Number(res.headers.get('content-length')) } : null;
      },
      get: async (key) => {
        const dir = mkdtempSync(join(tmpdir(), 'r2-'));
        try { const f = join(dir, 'o'); wrangler(['r2', 'object', 'get', `${bucket}/${key}`, '--remote', '--file', f]); return readFileSync(f, 'utf8'); }
        catch { return null; } finally { rmSync(dir, { recursive: true, force: true }); }
      },
      put: async (key, body, type) => {
        const dir = mkdtempSync(join(tmpdir(), 'r2-'));
        try { const f = join(dir, 'o'); writeFileSync(f, body); wrangler(['r2', 'object', 'put', `${bucket}/${key}`, '--remote', '--file', f, '--content-type', type]); }
        finally { rmSync(dir, { recursive: true, force: true }); }
      },
    },
    fetch: (...a) => fetch(...a),
    apiKey,
    now: () => new Date(),
    log,
  };
}
