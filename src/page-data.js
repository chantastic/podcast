// Data loading for the Astro pages: show + environment come from the hostname (src/middleware.js),
// episodes from D1. Returns props for <Page>, or a Response (legacy redirect / transcript fallback).
import { env as bindings } from 'cloudflare:workers';
import { listEpisodes, getEpisode, getTranscript } from './db.js';
import { episodePeople, episodeSponsors, episodeRelated, listPeople, getPerson, listSponsors, getSponsor, notesEntities } from './entities.js';
import { notesFromEntities } from './notes.js';
import { matchRoute, legacyOrNull, redirect, episodePath } from './site.js';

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
        if (expected === 'transcript') return redirect(`${episodePath(e)}#transcript`);
        const [people, sponsors, transcript, related] = await Promise.all([
          episodePeople(db, show.id, e.guid),
          episodeSponsors(db, show.id, e.guid),
          getTranscript(db, show.id, e.slug),
          episodeRelated(db, show.id, e.guid),
        ]);
        // Notes rendered from entities need each person's links and each sponsor's CTA (src/notes.js).
        const rich = notesFromEntities(show) ? (await notesEntities(db, show.id, e.guid)).get(e.guid) : null;
        return { view: 'episode', show, env, e, people: rich?.people ?? people, sponsors: rich?.sponsors ?? sponsors, transcript, related };
      }
    }
  }
  const r = legacyOrNull(show, p, episodes);
  if (r) return r;
  Astro.response.status = 404;
  return { view: 'notFound', show, env };
}
