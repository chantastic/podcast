// Same shape as notesEntities (src/entities.js), built from data/<show>/entities.json instead of D1:
// Map guid -> { people: [{ slug, name, role, links, imageUrl, imageKey }], sponsors: [{ slug, name, url, cta, cta_url }] }.
// For offline feed builds (scripts/build-feed.mjs) and tests.
export function entitiesFromJson(ent) {
  const people = new Map(ent.people.map((p) => [p.slug, p]));
  const sponsors = new Map(ent.sponsors.map((s) => [s.slug, s]));
  const out = new Map();
  const at = (g) => out.get(g) || out.set(g, { people: [], sponsors: [] }).get(g);
  for (const r of [...ent.episodePeople].sort((a, b) => a.position - b.position)) {
    const p = people.get(r.person);
    at(r.guid).people.push({ slug: p.slug, name: p.name, role: r.role, links: p.links || {}, imageUrl: p.image?.url ?? null, imageKey: p.image?.key ?? null });
  }
  for (const r of [...ent.episodeSponsors].sort((a, b) => a.position - b.position)) {
    const s = sponsors.get(r.sponsor);
    at(r.guid).sponsors.push({ slug: s.slug, name: s.name, url: s.url ?? null, cta: s.cta ?? null, cta_url: s.cta_url ?? null });
  }
  return out;
}
