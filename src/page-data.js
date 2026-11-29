// Data loading for the Astro pages: show + environment come from the hostname (src/middleware.js),
// episodes from D1. Returns props for <Page>, or a Response (legacy redirect / transcript fallback).
import { env as bindings } from 'cloudflare:workers';
import { listEpisodes, getEpisode, getTranscript } from './db.js';
import { episodePeople, episodeSponsors, listPeople, getPerson, listSponsors, getSponsor } from './entities.js';
import { matchRoute, legacyOrNull, redirect } from './site.js';

export async function loadPage(Astro, expected) {
  const { show, env } = Astro.locals.host;
  const p = new URL(Astro.request.url).pathname;
  const route = matchRoute(p);
  const episodes = await listEpisodes(bindings.DB, show.id);
  if (route.page === expected) {
    const db = bindings.DB;
    if (expected === 'home') return { view: 'home', show, env, episodes, hosts: (await listPeople(db, show.id)).filter((p) => p.hostCount > 0) };
    if (expected === 'episodes') return { view: 'episodes', show, env, episodes };
    if (expected === 'people') return { view: 'people', show, env, people: await listPeople(db, show.id) };
    if (expected === 'sponsors') return { view: 'sponsors', show, env, sponsors: await listSponsors(db, show.id) };
    if (expected === 'person') {
      const person = await getPerson(db, show.id, route.slug);
      if (person) return { view: 'person', show, env, person };
    } else if (expected === 'sponsor') {
      const sponsor = await getSponsor(db, show.id, route.slug);
      if (sponsor) return { view: 'sponsor', show, env, sponsor };
    } else {
      const e = await getEpisode(db, show.id, route.slug);
      if (e) {
        if (expected === 'transcript') {
          const transcript = await getTranscript(db, show.id, e.slug);
          if (transcript) return { view: 'transcript', show, env, e, transcript };
          return e.transcriptHtml ? { view: 'transcript', show, env, e } : redirect(`/episodes/${e.slug}`);
        }
        const [people, sponsors] = await Promise.all([episodePeople(db, show.id, e.guid), episodeSponsors(db, show.id, e.guid)]);
        return { view: 'episode', show, env, e, people, sponsors };
      }
    }
  }
  const r = legacyOrNull(show, p, episodes);
  if (r) return r;
  Astro.response.status = 404;
  return { view: 'notFound', show, env };
}
