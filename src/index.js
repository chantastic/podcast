import { resolveHost } from '../shows/index.js';
import { buildFeed } from './feed.js';
import { homePage, episodesPage, episodePage, transcriptPage, notFoundPage, sitemap, robots } from './render.js';
import { serveMedia } from './media.js';
import { legacyRedirect, legacyQueryRedirect } from './redirects.js';
import { listEpisodes, getEpisode } from './db.js';

const html = (body, status = 200, env) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300', ...(env && !env.indexable ? { 'x-robots-tag': 'noindex' } : {}) } });
const redirect = (location, status = 301) => new Response(null, { status, headers: { location, 'cache-control': 'public, max-age=86400' } });

export default {
  async fetch(request, bindings, ctx) {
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
      const xml = new TextEncoder().encode(buildFeed(show, env, eps, { lastBuildDate: show.feedUpdatedAt }));
      const digest = await crypto.subtle.digest('SHA-256', xml);
      const etag = '"' + [...new Uint8Array(digest)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('') + '"';
      const headers = { 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'public, max-age=900', 'access-control-allow-origin': '*', etag, 'last-modified': new Date(show.feedUpdatedAt).toUTCString(), 'content-length': String(xml.byteLength) };
      const inm = (request.headers.get('if-none-match') || '').split(',').map((t) => t.trim().replace(/^W\//, '').replace(/-gz"$/, '"'));
      if (inm.includes(etag)) {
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
    if (p === '/robots.txt') return new Response(robots(show, env), { headers: { 'content-type': 'text/plain' } });

    const eps = await listEpisodes(bindings.DB, show.id);
    if (p === '/sitemap.xml') return new Response(sitemap(show, env, eps), { headers: { 'content-type': 'application/xml; charset=utf-8' } });
    if (p === '/') return html(homePage(show, env, eps), 200, env);
    if (p === '/episodes') return html(episodesPage(show, env, eps), 200, env);

    let m;
    if ((m = p.match(/^\/episodes\/([^/]+)(\/transcript)?$/))) {
      const ep = await getEpisode(bindings.DB, show.id, m[1]);
      if (ep) {
        if (m[2]) return ep.transcriptHtml ? html(transcriptPage(show, env, ep), 200, env) : redirect(`/episodes/${ep.slug}`);
        return html(episodePage(show, env, ep), 200, env);
      }
    }
    const r = legacyRedirect(show, p, new Set(eps.map((e) => e.number)));
    if (r) return redirect(r.location, r.status);
    return html(notFoundPage(show, env), 404, env);
  },
};
