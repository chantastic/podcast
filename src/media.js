// Serves R2 objects with byte-range support and edge caching (Cache API).
// Note: the Cache API is a no-op on *.workers.dev; caching only takes effect on a custom domain.
// Feed and HTML pages do not use caches.default — they rely on Cache-Control + content-derived ETag
// (feed) and short max-age with must-revalidate (pages) so a deploy or D1 change is not pinned by IMS.
function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec((header || '').trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start, end;
  if (m[1] === '') { const n = +m[2]; start = Math.max(0, size - n); end = size - 1; }
  else { start = +m[1]; end = m[2] === '' ? size - 1 : Math.min(+m[2], size - 1); }
  if (start > end || start >= size) return 'unsatisfiable';
  return { offset: start, length: end - start + 1 };
}

function baseHeaders(obj) {
  const h = new Headers();
  obj.writeHttpMetadata(h);
  h.set('etag', obj.httpEtag);
  h.set('accept-ranges', 'bytes');
  h.set('last-modified', obj.uploaded.toUTCString());
  if (!h.has('cache-control')) h.set('cache-control', 'public, max-age=31536000, immutable');
  h.set('access-control-allow-origin', '*');
  h.set('timing-allow-origin', '*');
  return h;
}

export async function serveMedia(request, envBindings, ctx, key) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
  const cache = caches.default;
  const cacheKey = new Request(new URL(request.url).toString(), { method: 'GET' });
  const cached = await cache.match(new Request(cacheKey, { headers: request.headers }));
  if (cached) { const r = new Response(request.method === 'HEAD' ? null : cached.body, cached); r.headers.set('x-media-cache', 'HIT'); return r; }

  const head = await envBindings.MEDIA.head(key);
  if (!head) return new Response('Not found', { status: 404 });
  const range = parseRange(request.headers.get('range'), head.size);
  if (range === 'unsatisfiable') return new Response(null, { status: 416, headers: { 'content-range': `bytes */${head.size}` } });

  const inm = request.headers.get('if-none-match');
  if (inm && inm === head.httpEtag) return new Response(null, { status: 304, headers: baseHeaders(head) });

  if (request.method === 'HEAD') {
    const h = baseHeaders(head); h.set('content-length', String(head.size)); h.set('x-media-cache', 'MISS');
    return new Response(null, { status: 200, headers: h });
  }

  // Populate the cache with the full object in the background; Cache API serves later ranges from it.
  ctx.waitUntil((async () => {
    const full = await envBindings.MEDIA.get(key);
    if (!full) return;
    const h = baseHeaders(full); h.set('content-length', String(full.size));
    await cache.put(cacheKey, new Response(full.body, { status: 200, headers: h }));
  })().catch(() => {}));

  const obj = await envBindings.MEDIA.get(key, range ? { range } : undefined);
  const h = baseHeaders(obj);
  h.set('x-media-cache', 'MISS');
  if (range) {
    h.set('content-range', `bytes ${range.offset}-${range.offset + range.length - 1}/${obj.size}`);
    h.set('content-length', String(range.length));
    return new Response(obj.body, { status: 206, headers: h });
  }
  h.set('content-length', String(obj.size));
  return new Response(obj.body, { status: 200, headers: h });
}
