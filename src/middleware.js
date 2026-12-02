import { defineMiddleware } from 'astro:middleware';
import { resolveRequestHost } from './host.js';
import { pageHeaders } from './security.js';

// Resolves the show + environment from the request hostname (multi-tenant), and applies the HTML
// response headers the pre-Astro Worker sent: charset, 5-minute cache, and noindex on non-indexable envs, plus the
// page security headers (CSP and friends, src/security.js).
export const onRequest = defineMiddleware(async (context, next) => {
  const host = resolveRequestHost(new URL(context.request.url));
  if (!host) return new Response('Unknown host', { status: 404 });
  context.locals.host = host;
  // Astro injects an image endpoint at /_image even though no page uses astro:assets; keep it a plain 404.
  const res = new URL(context.request.url).pathname === '/_image' ? await next('/__not-found') : await next();
  if ((res.headers.get('content-type') || '').startsWith('text/html')) {
    const headers = new Headers({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300, must-revalidate', ...(await pageHeaders(host.show, host.env)) });
    if (!host.env.indexable) headers.set('x-robots-tag', 'noindex');
    return new Response(res.body, { status: res.status, headers });
  }
  return res;
});
