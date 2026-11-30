// Helpers shared by the Astro pages. Everything show-specific comes from shows/<id>.json.
import { mediaUrl, episodePath, feedUrl, imageUrl, canonicalizeLinks } from './urls.js';
import { legacyRedirect } from './redirects.js';

export const isoDuration = (s) => `PT${Math.floor(s / 3600) ? Math.floor(s / 3600) + 'H' : ''}${Math.floor((s % 3600) / 60)}M${s % 60}S`;
export const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
export const jsonLd = (o) => JSON.stringify(o).replace(/</g, '\\u003c');

// Canonical URLs always use the production origin so staging never competes with it.
export const canonicalOrigin = (show) => show.environments.production.siteOrigin;

// Page <meta name="description"> / og:description. Trim at a word boundary so a 300-character
// cap never cuts mid-word (e.g. episode 123's "what sk").
export function metaDescription(s, max = 300) {
  if (!s || s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), 200)).replace(/[\s,.;:]+$/, '') + '…';
}

// JSON-LD lives in src/structured-data.js.

export const redirect = (location, status = 301) => new Response(null, { status, headers: { location, 'cache-control': 'public, max-age=86400' } });

// The HTML routes match exactly what the pre-Astro Worker matched (raw pathname, no trailing slash),
// so legacy URLs such as /episodes/114/ or /episodes/123-XHRPTLZZ still fall through to the redirect table.
export function matchRoute(pathname) {
  if (pathname === '/') return { page: 'home' };
  if (pathname === '/episodes') return { page: 'episodes' };
  const m = pathname.match(/^\/episodes\/([^/]+)(\/transcript)?$/);
  if (m) return { page: m[2] ? 'transcript' : 'episode', slug: m[1] };
  if (pathname === '/people') return { page: 'people' };
  if (pathname === '/sponsors') return { page: 'sponsors' };
  const e = pathname.match(/^\/(people|sponsors)\/([a-z0-9-]+)$/);
  if (e) return { page: e[1] === 'people' ? 'person' : 'sponsor', slug: e[2] };
  return { page: null };
}

// Unknown path: a legacy redirect Response if one applies, otherwise null (render the 404 page).
export function legacyOrNull(show, pathname, episodes) {
  const r = legacyRedirect(show, pathname, new Set(episodes.map((e) => e.number)));
  return r ? redirect(r.location, r.status) : null;
}

export const personPath = (p) => `/people/${p.slug}`;
export const sponsorPath = (s) => `/sponsors/${s.slug}`;
export const LINK_LABELS = { x: 'X', github: 'GitHub', website: 'Website' };

export { mediaUrl, episodePath, feedUrl, imageUrl, canonicalizeLinks };
