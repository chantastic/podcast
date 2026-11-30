import { resolveHost } from '../shows/index.js';
import { buildFeed, feedBuiltAt } from './feed.js';
import { sitemap, robots } from './seo.js';
import { serveMedia } from './media.js';
import { legacyQueryRedirect } from './redirects.js';
import { listEpisodes, getTranscript } from './db.js';
import { listPeople, listSponsors } from './entities.js';

const redirect = (location, status = 301) => new Response(null, { status, headers: { location, 'cache-control': 'public, max-age=86400' } });

// Everything that is not an HTML page: host resolution, https, apex redirect, R2 media, method check,
// ?p=N redirects, the RSS feed, robots.txt and sitemap.xml. Returns a Response, or null when the request
// is for an HTML route, which the Worker entry (src/worker.js) then hands to Astro.
// This is the pre-Astro src/index.js with only the HTML branches removed; the code paths are unchanged.
export async function handleEdge(request, bindings, ctx) {
  const url = new URL(request.url);
  const host = resolveHost(url.hostname);
  if (!host) return new Response('Unknown host', { status: 404 });
  const { show, env, role } = host;

  if (url.protocol === 'http:') { url.protocol = 'https:'; return redirect(url.toString()); }
  if (role === 'redirect-apex') return redirect(`${env.siteOrigin}${url.pathname}${url.search}`);

  const isMediaHost = role === 'media';
  const mediaPrefix = new URL(env.mediaOrigin).pathname.replace(/\/$/, '');
  if (isMediaHost || (role === 'site+media' && mediaPrefix && url.pathname.startsWith(mediaPrefix + '/'))) {
    const key = decodeURIComponent(url.pathname.slice(isMediaHost ? 1 : mediaPrefix.length + 1));
    if (!key.startsWith(show.r2Prefix)) return new Response('Not found', { status: 404 });
    return serveMedia(request, bindings, ctx, key);
  }
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405 });

  const p = url.pathname;
  const q = legacyQueryRedirect(url);
  if (q) return redirect(q.location, q.status);

  if (p === show.feedPath) {
    const eps = await listEpisodes(bindings.DB, show.id, { full: true });
    // lastBuildDate / Last-Modified follow the latest D1 or deploy change; ETag stays a hash of the body.
    const built = feedBuiltAt(show, eps, bindings.CF_VERSION_METADATA?.timestamp);
    const xml = new TextEncoder().encode(buildFeed(show, env, eps, { lastBuildDate: built.rfc2822 }));
    const digest = await crypto.subtle.digest('SHA-256', xml);
    const etag = '"' + [...new Uint8Array(digest)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('') + '"';
    const headers = { 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'public, max-age=900, must-revalidate', 'access-control-allow-origin': '*', etag, 'last-modified': built.httpDate, 'content-length': String(xml.byteLength) };
    const inmHeader = request.headers.get('if-none-match');
    const inm = (inmHeader || '').split(',').map((t) => t.trim().replace(/^W\//, '').replace(/-gz"$/, '"'));
    // If-None-Match takes precedence; If-Modified-Since is ignored when INM is present (RFC 9110).
    const ims = Date.parse(request.headers.get('if-modified-since') || '');
    const unmodified = inm.includes(etag) || (!inmHeader && !Number.isNaN(ims) && Date.parse(headers['last-modified']) <= ims);
    if (unmodified) {
      const { 'content-length': _cl, ...h304 } = headers;
      return new Response(null, { status: 304, headers: h304 });
    }
    headers.vary = 'Accept-Encoding';
    // Pre-compress so the response keeps an exact Content-Length (some podcast apps rely on it).
    if (/\bgzip\b/.test(request.headers.get('accept-encoding') || '')) {
      const gz = new Uint8Array(await new Response(new Blob([xml]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
      return new Response(request.method === 'HEAD' ? null : gz, { headers: { ...headers, etag: etag.replace(/"$/, '-gz"'), 'content-encoding': 'gzip', 'content-length': String(gz.byteLength) }, encodeBody: 'manual' });
    }
    return new Response(request.method === 'HEAD' ? null : xml, { headers });
  }
  const vtt = p.match(/^\/episodes\/([^/]+)\/transcript\.vtt$/);
  if (vtt) {
    if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
    const row = await getTranscript(bindings.DB, show.id, decodeURIComponent(vtt[1]));
    if (!row?.r2VttKey) return new Response('Not found', { status: 404 });
    const obj = await bindings.MEDIA.get(row.r2VttKey);
    if (!obj) return new Response('Not found', { status: 404 });
    const headers = { 'content-type': 'text/vtt; charset=utf-8', 'cache-control': 'public, max-age=86400', 'access-control-allow-origin': '*' };
    if (obj.size != null) headers['content-length'] = String(obj.size);
    return new Response(request.method === 'HEAD' ? null : obj.body, { status: 200, headers });
  }

  if (p === '/robots.txt') return new Response(robots(show, env), { headers: { 'content-type': 'text/plain' } });

  if (p === '/sitemap.xml') {
    const [eps, people, sponsors] = await Promise.all([listEpisodes(bindings.DB, show.id), listPeople(bindings.DB, show.id), listSponsors(bindings.DB, show.id)]);
    return new Response(sitemap(show, env, eps, { people, sponsors }), { headers: { 'content-type': 'application/xml; charset=utf-8' } });
  }
  return null;
}
