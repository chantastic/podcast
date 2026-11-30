// The facts a transcription needs for one episode, in one shape whether they come from D1 (the job) or from the
// committed JSON (scripts/transcribe.mjs seeds --from data, for review before seeding):
//   { episode: { number, slug, guid, title, summary, notesHtml, audioKey, audioBytes, durationSeconds },
//     people: [{ slug, name, role, aliases: [{ alias, kind }], links: { x, github, website } }],
//     sponsors: [{ slug, name, url, cta, cta_url }], episodeTerms: [string] }
// `db` is anything with all(sql, params) -> rows (src/transcription/io.js wraps D1 and the wrangler CLI).

const EPISODE_COLS = 'number, slug, guid, title, summary, content_html, audio_key, audio_bytes, duration_seconds';
const mapEpisode = (r) => ({ number: r.number, slug: r.slug, guid: r.guid, title: r.title, summary: r.summary, notesHtml: r.content_html, audioKey: r.audio_key, audioBytes: r.audio_bytes, durationSeconds: r.duration_seconds });

const inList = (xs) => xs.map(() => '?').join(', ');

// numbers: episode numbers (or slugs). Returns inputs in the order given; missing episodes are reported, not thrown.
export async function loadInputsD1(db, showId, numbers) {
  const want = numbers.map(String);
  const eps = await db.all(`SELECT ${EPISODE_COLS} FROM episodes WHERE show_id = ? AND (CAST(number AS TEXT) IN (${inList(want)}) OR slug IN (${inList(want)}))`, [showId, ...want, ...want]);
  if (!eps.length) return { inputs: [], missing: want };
  const guids = eps.map((e) => e.guid);
  const people = await db.all(
    `SELECT ep.episode_guid, ep.role, ep.position, p.slug, p.name FROM episode_people ep JOIN people p ON p.slug = ep.person_slug
      WHERE ep.show_id = ? AND ep.episode_guid IN (${inList(guids)}) ORDER BY ep.position, p.slug`, [showId, ...guids]);
  const slugs = [...new Set(people.map((p) => p.slug))];
  const aliases = slugs.length ? await db.all(`SELECT person_slug, alias, kind FROM person_aliases WHERE person_slug IN (${inList(slugs)}) ORDER BY alias`, slugs) : [];
  const links = slugs.length ? await db.all(`SELECT person_slug, kind, url FROM person_links WHERE person_slug IN (${inList(slugs)})`, slugs) : [];
  const sponsors = await db.all(
    `SELECT es.episode_guid, s.slug, s.name, s.url, s.cta, s.cta_url FROM episode_sponsors es JOIN sponsors s ON s.slug = es.sponsor_slug
      WHERE es.show_id = ? AND es.episode_guid IN (${inList(guids)}) ORDER BY es.position, s.slug`, [showId, ...guids]);
  const terms = await db.all(`SELECT episode_guid, term FROM episode_terms WHERE show_id = ? AND episode_guid IN (${inList(guids)}) ORDER BY term`, [showId, ...guids]);

  const person = (r) => ({
    slug: r.slug, name: r.name, role: r.role,
    aliases: aliases.filter((a) => a.person_slug === r.slug).map((a) => ({ alias: a.alias, kind: a.kind || null })),
    links: Object.fromEntries(links.filter((l) => l.person_slug === r.slug).map((l) => [l.kind, l.url])),
  });
  const byKey = new Map(eps.map((e) => [String(e.number), e]).concat(eps.map((e) => [e.slug, e])));
  const inputs = [], missing = [];
  for (const n of want) {
    const e = byKey.get(n);
    if (!e) { missing.push(n); continue; }
    if (inputs.some((i) => i.episode.guid === e.guid)) continue;
    inputs.push({
      episode: mapEpisode(e),
      people: people.filter((p) => p.episode_guid === e.guid).map(person),
      sponsors: sponsors.filter((s) => s.episode_guid === e.guid).map(({ slug, name, url, cta, cta_url }) => ({ slug, name, url, cta, cta_url })),
      episodeTerms: terms.filter((t) => t.episode_guid === e.guid).map((t) => t.term),
    });
  }
  return { inputs, missing };
}

// From data/<show>/entities.json + episodes.json (same result as D1 once seeded).
export function inputsFromData(entities, episodes, number) {
  const e = episodes.find((x) => x.number === Number(number) || x.slug === String(number));
  if (!e) return null;
  const people = new Map(entities.people.map((p) => [p.slug, p]));
  const sponsors = new Map(entities.sponsors.map((s) => [s.slug, s]));
  return {
    episode: { number: e.number, slug: e.slug, guid: e.guid, title: e.title, summary: e.summary, notesHtml: e.contentHtml, audioKey: e.audioKey, audioBytes: e.audioBytes, durationSeconds: e.durationSeconds },
    people: entities.episodePeople.filter((x) => x.guid === e.guid).sort((a, b) => a.position - b.position).map((x) => {
      const p = people.get(x.person);
      return { slug: p.slug, name: p.name, role: x.role, aliases: (p.aliases || []).map((a) => ({ alias: a, kind: p.aliasKinds?.[a] || null })), links: p.links || {} };
    }),
    sponsors: entities.episodeSponsors.filter((x) => x.guid === e.guid).sort((a, b) => a.position - b.position).map((x) => {
      const s = sponsors.get(x.sponsor);
      return { slug: s.slug, name: s.name, url: s.url || null, cta: s.cta || null, cta_url: s.cta_url || null };
    }),
    episodeTerms: (entities.episodeTerms || []).filter((x) => x.guid === e.guid).map((x) => x.term),
  };
}
