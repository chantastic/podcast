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
    `SELECT p.slug, p.name, ep.role, p.image_key AS imageKey FROM episode_people ep JOIN people p ON p.slug = ep.person_slug
     WHERE ep.show_id = ? AND ep.episode_guid = ? ORDER BY ep.position, p.name`).bind(showId, guid).all();
  const links = await linksFor(db, results.map((r) => r.slug));
  return results.map((r) => ({ ...r, links: links[r.slug] || {} }));
}

// Other episodes this episode's guests were guests on: [{ slug, name, episodes: [{ number, title, slug, publishedAt }] }],
// guests in page order, each one's episodes newest first. Guests with no other episode are left out. Hosts are not
// listed: "more with the host" is every episode.
export async function episodeRelated(db, showId, guid) {
  const { results } = await db.prepare(
    `SELECT p.slug AS personSlug, p.name AS personName, ${EP}
     FROM episode_people here JOIN episode_people other ON other.show_id = here.show_id AND other.person_slug = here.person_slug
       AND other.role = 'guest' AND other.episode_guid != here.episode_guid
     JOIN episodes e ON e.show_id = other.show_id AND e.guid = other.episode_guid
     JOIN people p ON p.slug = here.person_slug
     WHERE here.show_id = ? AND here.episode_guid = ? AND here.role = 'guest'
     ORDER BY here.position, p.name, e.published_at DESC`).bind(showId, guid).all();
  const out = [];
  for (const r of results) {
    let g = out.find((x) => x.slug === r.personSlug);
    if (!g) out.push(g = { slug: r.personSlug, name: r.personName, episodes: [] });
    g.episodes.push({ number: r.number, title: r.title, slug: r.slug, publishedAt: r.publishedAt, duration: r.duration });
  }
  return out;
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
    `SELECT p.slug, p.name, p.image_key AS imageKey, SUM(ep.role = 'host') AS hostCount, SUM(ep.role = 'guest') AS guestCount, MAX(e.published_at) AS lastAt
     FROM episode_people ep JOIN people p ON p.slug = ep.person_slug
     JOIN episodes e ON e.show_id = ep.show_id AND e.guid = ep.episode_guid
     WHERE ep.show_id = ? GROUP BY p.slug, p.name, p.image_key ORDER BY p.name COLLATE NOCASE`).bind(showId).all();
  return results.map((r) => ({ ...r, hostCount: Number(r.hostCount), guestCount: Number(r.guestCount) }));
}

// { slug, name, links, episodes: [{ number, title, slug, publishedAt, duration, role }] } or null
export async function getPerson(db, showId, slug) {
  const p = await db.prepare('SELECT slug, name, image_key AS imageKey FROM people WHERE slug = ?').bind(slug).first();
  if (!p) return null;
  const { results } = await db.prepare(
    `SELECT ${EP}, ep.role FROM episode_people ep JOIN episodes e ON e.show_id = ep.show_id AND e.guid = ep.episode_guid
     WHERE ep.show_id = ? AND ep.person_slug = ? ORDER BY e.published_at DESC`).bind(showId, slug).all();
  if (!results.length) return null;
  const { results: profileLinks } = await db.prepare(
    'SELECT url, label FROM person_profile_links WHERE person_slug = ? ORDER BY position, label').bind(slug).all();
  return { ...p, links: (await linksFor(db, [slug]))[slug] || {}, profileLinks, episodes: results };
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

// Map guid -> { people: [{ slug, name, role, links, imageKey }], sponsors: [{ slug, name, url, cta, cta_url }] }
// for rendering notes from entities (src/notes.js). One episode when `guid` is given, else the whole show (feed).
// Profile links are not part of episode credits; getPerson loads them for the person page.
export async function notesEntities(db, showId, guid = null) {
  const where = guid ? 'AND ep.episode_guid = ?' : '';
  const args = guid ? [showId, guid] : [showId];
  const [{ results: rel }, { results: links }, { results: spons }] = await Promise.all([
    db.prepare(`SELECT ep.episode_guid AS guid, p.slug, p.name, ep.role, p.image_key AS imageKey FROM episode_people ep JOIN people p ON p.slug = ep.person_slug
      WHERE ep.show_id = ? ${where} ORDER BY ep.episode_guid, ep.position, p.name`).bind(...args).all(),
    db.prepare(`SELECT l.person_slug, l.kind, l.url FROM person_links l WHERE l.person_slug IN
      (SELECT ep.person_slug FROM episode_people ep WHERE ep.show_id = ? ${where})`).bind(...args).all(),
    db.prepare(`SELECT es.episode_guid AS guid, s.slug, s.name, s.url, s.cta, s.cta_url FROM episode_sponsors es JOIN sponsors s ON s.slug = es.sponsor_slug
      WHERE es.show_id = ? ${where.replace('ep.', 'es.')} ORDER BY es.episode_guid, es.position, s.name`).bind(...args).all(),
  ]);
  const linkMap = {};
  for (const l of links) (linkMap[l.person_slug] ||= {})[l.kind] = l.url;
  const out = new Map();
  const at = (g) => out.get(g) || out.set(g, { people: [], sponsors: [] }).get(g);
  for (const r of rel) at(r.guid).people.push({ slug: r.slug, name: r.name, role: r.role, links: linkMap[r.slug] || {}, imageKey: r.imageKey });
  for (const s of spons) { const { guid: g, ...rest } = s; at(g).sponsors.push(rest); }
  return out;
}
