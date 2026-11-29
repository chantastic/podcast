// People (hosts, guests) and sponsors from D1 (migrations/0002_entities.sql). Everything is scoped to a show
// through the episode relations, so a person only appears on the sites of shows they were on.

const EP = 'e.number, e.title, e.slug, e.published_at AS publishedAt, e.duration';

async function linksFor(db, slugs) {
  if (!slugs.length) return {};
  const { results } = await db.prepare(`SELECT person_slug, kind, url FROM person_links WHERE person_slug IN (${slugs.map(() => '?').join(',')})`).bind(...slugs).all();
  const out = {};
  for (const r of results) (out[r.person_slug] ||= {})[r.kind] = r.url;
  return out;
}

// [{ slug, name, role, links }] in page order (hosts first)
export async function episodePeople(db, showId, guid) {
  const { results } = await db.prepare(
    `SELECT p.slug, p.name, ep.role FROM episode_people ep JOIN people p ON p.slug = ep.person_slug
     WHERE ep.show_id = ? AND ep.episode_guid = ? ORDER BY ep.position, p.name`).bind(showId, guid).all();
  return results;
}

export async function episodeSponsors(db, showId, guid) {
  const { results } = await db.prepare(
    `SELECT s.slug, s.name, s.url FROM episode_sponsors es JOIN sponsors s ON s.slug = es.sponsor_slug
     WHERE es.show_id = ? AND es.episode_guid = ? ORDER BY es.position, s.name`).bind(showId, guid).all();
  return results;
}

// [{ slug, name, hostCount, guestCount, lastAt }] for everyone on this show
export async function listPeople(db, showId) {
  const { results } = await db.prepare(
    `SELECT p.slug, p.name, SUM(ep.role = 'host') AS hostCount, SUM(ep.role = 'guest') AS guestCount, MAX(e.published_at) AS lastAt
     FROM episode_people ep JOIN people p ON p.slug = ep.person_slug
     JOIN episodes e ON e.show_id = ep.show_id AND e.guid = ep.episode_guid
     WHERE ep.show_id = ? GROUP BY p.slug, p.name ORDER BY p.name COLLATE NOCASE`).bind(showId).all();
  return results.map((r) => ({ ...r, hostCount: Number(r.hostCount), guestCount: Number(r.guestCount) }));
}

// { slug, name, links, episodes: [{ number, title, slug, publishedAt, duration, role }] } or null
export async function getPerson(db, showId, slug) {
  const p = await db.prepare('SELECT slug, name FROM people WHERE slug = ?').bind(slug).first();
  if (!p) return null;
  const { results } = await db.prepare(
    `SELECT ${EP}, ep.role FROM episode_people ep JOIN episodes e ON e.show_id = ep.show_id AND e.guid = ep.episode_guid
     WHERE ep.show_id = ? AND ep.person_slug = ? ORDER BY e.published_at DESC`).bind(showId, slug).all();
  if (!results.length) return null;
  return { ...p, links: (await linksFor(db, [slug]))[slug] || {}, episodes: results };
}

export async function listSponsors(db, showId) {
  const { results } = await db.prepare(
    `SELECT s.slug, s.name, COUNT(*) AS episodeCount, MIN(e.published_at) AS firstAt, MAX(e.published_at) AS lastAt
     FROM episode_sponsors es JOIN sponsors s ON s.slug = es.sponsor_slug
     JOIN episodes e ON e.show_id = es.show_id AND e.guid = es.episode_guid
     WHERE es.show_id = ? GROUP BY s.slug, s.name ORDER BY s.name COLLATE NOCASE`).bind(showId).all();
  return results.map((r) => ({ ...r, episodeCount: Number(r.episodeCount) }));
}

export async function getSponsor(db, showId, slug) {
  const s = await db.prepare('SELECT slug, name, url FROM sponsors WHERE slug = ?').bind(slug).first();
  if (!s) return null;
  const { results } = await db.prepare(
    `SELECT ${EP} FROM episode_sponsors es JOIN episodes e ON e.show_id = es.show_id AND e.guid = es.episode_guid
     WHERE es.show_id = ? AND es.sponsor_slug = ? ORDER BY e.published_at DESC`).bind(showId, slug).all();
  if (!results.length) return null;
  return { ...s, episodes: results };
}
