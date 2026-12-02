import { resolveRequestHost } from './host.js';
import { buildFeed, feedBuiltAt } from './feed.js';
import { sitemap, robots, llmsTxt, securityTxt } from './seo.js';
import { serveMedia } from './media.js';
import { legacyQueryRedirect } from './redirects.js';
import { listEpisodes, getEpisode, getTranscript } from './db.js';
import { episodePath, mediaUrl } from './urls.js';
import { hasTimedSegments, renderWebVtt, renderSrt, transcriptMediaPath } from './transcripts.js';
import { usableChapters, renderChaptersJson, CHAPTERS_TYPE } from './chapters.js';
import { listPeople, listSponsors, notesEntities } from './entities.js';
import { notesFromEntities } from './notes.js';
import { handleJobRequest } from './jobs/http.js';
import { handleAssemblyAiWebhook } from './jobs/transcribe.js';

const redirect = (location, status = 301) => new Response(null, { status, headers: { location, 'cache-control': 'public, max-age=86400' } });

// Everything that is not an HTML page: host resolution, https, apex redirect, R2 media, method check,
// ?p=N redirects, the RSS feed, robots.txt and sitemap.xml. Returns a Response, or null when the request
// is for an HTML route, which the Worker entry (src/worker.js) then hands to Astro.
// This is the pre-Astro src/index.js with only the HTML branches removed; the code paths are unchanged.
export async function handleEdge(request, bindings, ctx) {
  const url = new URL(request.url);
  const host = resolveRequestHost(url);
  if (!host) return new Response('Unknown host', { status: 404 });
  const { show, env, role } = host;

  if (url.protocol === 'http:' && !env.allowHttp) { url.protocol = 'https:'; return redirect(url.toString()); }
  if (role === 'redirect-apex') return redirect(`${env.siteOrigin}${url.pathname}${url.search}`);

  const isMediaHost = role === 'media';
  const mediaPrefix = new URL(env.mediaOrigin).pathname.replace(/\/$/, '');
  if (isMediaHost || (role === 'site+media' && mediaPrefix && url.pathname.startsWith(mediaPrefix + '/'))) {
    const key = decodeURIComponent(url.pathname.slice(isMediaHost ? 1 : mediaPrefix.length + 1));
    if (!key.startsWith(show.r2Prefix)) return new Response('Not found', { status: 404 });
    const trFile = key.slice(show.r2Prefix.length).match(/^transcripts\/([^/]+)\.(vtt|srt)$/);
    if (trFile) return serveGeneratedTranscript(request, bindings, show.id, decodeURIComponent(trFile[1]), trFile[2]);
    const chFile = key.slice(show.r2Prefix.length).match(/^chapters\/([^/]+)\.json$/);
    if (chFile) return serveChapters(request, bindings, show.id, decodeURIComponent(chFile[1]));
    // Local dev and the preview Worker: their R2 is empty, so a missing object redirects to the production copy.
    if (env.mediaFallback && !(await bindings.MEDIA.head(key))) {
      return new Response(null, { status: 302, headers: { location: mediaUrl(show.environments.production, key), 'cache-control': 'no-store' } });
    }
    return serveMedia(request, bindings, ctx, key);
  }
  // On-demand jobs (src/jobs/http.js): 404 unless the JOBS_TOKEN secret is set.
  if (url.pathname === '/_jobs' || url.pathname.startsWith('/_jobs/')) return handleJobRequest(request, bindings);
  // Transcription webhook (src/jobs/transcribe.js): 404 unless the TRANSCRIBE_WEBHOOK_SECRET secret is set.
  if (url.pathname === '/_hooks/assemblyai') return handleAssemblyAiWebhook(request, bindings);
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405 });

  const p = url.pathname;
  const q = legacyQueryRedirect(url);
  if (q) return redirect(q.location, q.status);

  if (p === show.feedPath) {
    const eps = await listEpisodes(bindings.DB, show.id, { full: true });
    // lastBuildDate / Last-Modified follow the latest content change (never the deploy time); ETag is a hash of the body.
    const built = feedBuiltAt(show, eps);
    const entities = notesFromEntities(show) ? await notesEntities(bindings.DB, show.id) : undefined;
    const xml = new TextEncoder().encode(buildFeed(show, env, eps, { lastBuildDate: built.rfc2822, entities }));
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
  const trPage = p.match(/^\/episodes\/([^/]+)\/transcript$/);
  if (trPage) {
    const e = await getEpisode(bindings.DB, show.id, decodeURIComponent(trPage[1]));
    if (e) return redirect(`${episodePath(e)}#transcript`);
  }
  const oldVtt = p.match(/^\/episodes\/([^/]+)\/transcript\.vtt$/);
  if (oldVtt) {
    const slug = decodeURIComponent(oldVtt[1]);
    const row = await getTranscript(bindings.DB, show.id, slug);
    if (!hasTimedSegments(row)) return new Response('Not found', { status: 404 });
    return redirect(transcriptMediaPath(show, slug, 'vtt'));
  }

  if (p === '/robots.txt') return new Response(robots(show, env), { headers: { 'content-type': 'text/plain' } });

  if (p === '/llms.txt') {
    const eps = await listEpisodes(bindings.DB, show.id, { full: true });
    return new Response(llmsTxt(show, env, eps), { headers: { 'content-type': 'text/markdown; charset=utf-8', 'cache-control': 'public, max-age=3600, must-revalidate' } });
  }
  if (p === '/.well-known/security.txt' || p === '/security.txt') {
    return new Response(securityTxt(show, env), { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' } });
  }

  if (p === '/sitemap.xml') {
    const [eps, people, sponsors] = await Promise.all([listEpisodes(bindings.DB, show.id), listPeople(bindings.DB, show.id), listSponsors(bindings.DB, show.id)]);
    return new Response(sitemap(show, env, eps, { people, sponsors }), { headers: { 'content-type': 'application/xml; charset=utf-8' } });
  }
  return null;
}

// <media>/<prefix>chapters/<slug>.json: the live transcript's chapters as a Podcasting 2.0 chapters file.
async function serveChapters(request, bindings, showId, slug) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
  const row = await getTranscript(bindings.DB, showId, slug);
  const chapters = usableChapters(row?.chapters);
  if (!chapters.length) return new Response('Not found', { status: 404 });
  const bytes = new TextEncoder().encode(renderChaptersJson(chapters));
  const headers = { 'content-type': `${CHAPTERS_TYPE}; charset=utf-8`, 'cache-control': 'public, max-age=86400, must-revalidate', 'x-robots-tag': 'noindex', 'access-control-allow-origin': '*', 'content-length': String(bytes.byteLength) };
  return new Response(request.method === 'HEAD' ? null : bytes, { headers });
}

async function serveGeneratedTranscript(request, bindings, showId, slug, format) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
  const row = await getTranscript(bindings.DB, showId, slug);
  if (!hasTimedSegments(row)) return new Response('Not found', { status: 404 });
  const body = format === 'srt' ? renderSrt(row.segments) : renderWebVtt(row.segments);
  const bytes = new TextEncoder().encode(body);
  const type = format === 'srt' ? 'application/x-subrip; charset=utf-8' : 'text/vtt; charset=utf-8';
  const headers = {
    'content-type': type,
    'cache-control': 'public, max-age=86400, must-revalidate',
    'x-robots-tag': 'noindex',
    'access-control-allow-origin': '*',
    'content-length': String(bytes.byteLength),
  };
  return new Response(request.method === 'HEAD' ? null : bytes, { status: 200, headers });
}
