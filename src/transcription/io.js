// `io` adapters for src/transcription/run.js.
//   workerIo(env): D1 + R2 bindings (the transcribe jobs and the webhook).
//   cliIo(...) lives in scripts/transcribe-io.mjs (wrangler --remote), since it needs node:child_process.
export function workerIo(env) {
  return {
    db: {
      all: async (sql, params = []) => (await env.DB.prepare(sql).bind(...params).all()).results || [],
      run: (sql, params = []) => env.DB.prepare(sql).bind(...params).run(),
      chunk: 500000,
    },
    media: {
      head: async (key) => { const h = await env.MEDIA.head(key); return h ? { etag: h.etag, size: h.size } : null; },
      get: async (key) => { const o = await env.MEDIA.get(key); return o ? o.text() : null; },
      put: (key, body, type) => env.MEDIA.put(key, body, { httpMetadata: { contentType: type } }),
    },
    fetch: (...a) => fetch(...a),
    apiKey: env.ASSEMBLYAI_API_KEY,
    now: () => new Date(),
    log: (o) => console.log(JSON.stringify(o)),
  };
}
