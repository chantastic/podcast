// Data loading for the Astro pages: show + environment come from the hostname (src/middleware.js),
// episodes from D1. Returns props for <Page>, or a Response (legacy redirect / transcript fallback).
import { env as bindings } from 'cloudflare:workers';
import { listEpisodes, getEpisode } from './db.js';
import { matchRoute, legacyOrNull, redirect } from './site.js';

export async function loadPage(Astro, expected) {
  const { show, env } = Astro.locals.host;
  const p = new URL(Astro.request.url).pathname;
  const route = matchRoute(p);
  const episodes = await listEpisodes(bindings.DB, show.id);
  if (route.page === expected) {
    if (expected === 'home' || expected === 'episodes') return { view: expected, show, env, episodes };
    const e = await getEpisode(bindings.DB, show.id, route.slug);
    if (e) {
      if (expected === 'transcript') return e.transcriptHtml ? { view: 'transcript', show, env, e } : redirect(`/episodes/${e.slug}`);
      return { view: 'episode', show, env, e };
    }
  }
  const r = legacyOrNull(show, p, episodes);
  if (r) return r;
  Astro.response.status = 404;
  return { view: 'notFound', show, env };
}
