// schema.org JSON-LD for every page. Each page emits one {"@context", "@graph"} block whose nodes are
// linked by stable @id values on the canonical (production) origin, so staging pages describe the same
// entities as production. See docs/structured-data.md for the @id scheme and the property choices.
import { topicsLd, chaptersLd } from './chapters.js';
import { mediaUrl, episodePath, feedUrl, imageUrl, personImageUrl } from './urls.js';
import { canonicalOrigin, isoDuration, metaDescription } from './site.js';

const LINK_ORDER = ['website', 'x', 'github'];

export const ids = (show) => {
  const o = canonicalOrigin(show);
  return {
    origin: o,
    website: `${o}/#website`,
    series: `${o}/#series`,
    page: (path) => `${o}${path}`,
    breadcrumb: (path) => `${o}${path}#breadcrumb`,
    list: (path) => `${o}${path}#list`,
    episode: (e) => `${o}${episodePath(e)}#episode`,
    audio: (e) => `${o}${episodePath(e)}#audio`,
    transcript: (e) => `${o}${episodePath(e)}/transcript`,
    person: (p) => `${o}/people/${p.slug}#person`,
    organization: (s) => `${o}/sponsors/${s.slug}#organization`,
  };
};

const ref = (id) => ({ '@id': id });
const graph = (...nodes) => ({ '@context': 'https://schema.org', '@graph': nodes.flat().filter(Boolean) });

function websiteNode(show) {
  const I = ids(show);
  return { '@type': 'WebSite', '@id': I.website, url: `${I.origin}/`, name: show.title, description: show.description, inLanguage: show.language, about: ref(I.series) };
}

// Short Person / Organization nodes so a page that mentions someone names them without loading their page.
const personNode = (show, p) => ({ '@type': 'Person', '@id': ids(show).person(p), name: p.name, url: `${ids(show).origin}/people/${p.slug}` });
// Person with their own profiles (sameAs) and photo, for pages that carry the person's details.
const personDetailNode = (show, p) => {
  const sameAs = [...LINK_ORDER.map((k) => p.links?.[k]), ...(p.profileLinks || []).map((l) => l.url)].filter(Boolean);
  const image = personImageUrl(show.environments.production, p);
  return { ...personNode(show, p), ...(sameAs.length ? { sameAs } : {}), ...(image ? { image } : {}) };
};
const orgNode = (show, s) => ({ '@type': 'Organization', '@id': ids(show).organization(s), name: s.name, url: `${ids(show).origin}/sponsors/${s.slug}` });

export function seriesNode(show, hosts = []) {
  const I = ids(show);
  const prod = show.environments.production;
  const sameAs = [show.links?.applePodcasts, show.links?.overcast, show.links?.twitter].filter(Boolean);
  // The feed's itunes:author stays show.author; JSON-LD links it to the person entity (show.authorPerson = slug).
  const author = hosts.find((h) => h.slug === show.authorPerson) || hosts.find((h) => h.name === show.author);
  return {
    '@type': 'PodcastSeries',
    '@id': I.series,
    name: show.title,
    description: show.description,
    url: `${I.origin}/`,
    image: imageUrl(show, prod),
    webFeed: feedUrl(show, prod),
    inLanguage: show.language,
    author: author ? ref(I.person(author)) : { '@type': 'Person', name: show.author },
    ...(hosts.length ? { actor: hosts.map((h) => ref(I.person(h))) } : {}),
    ...(sameAs.length ? { sameAs } : {}),
  };
}

// crumbs: [[name, path], ...] from the home page down to the current page
function breadcrumbs(show, path, crumbs) {
  const I = ids(show);
  return {
    '@type': 'BreadcrumbList',
    '@id': I.breadcrumb(path),
    itemListElement: [['Home', '/'], ...crumbs].map(([name, p], i) => ({ '@type': 'ListItem', position: i + 1, name, item: I.page(p) })),
  };
}

function pageNode(show, type, path, name, crumbs, extra = {}) {
  const I = ids(show);
  return { '@type': type, '@id': I.page(path), url: I.page(path), name, isPartOf: ref(I.website), inLanguage: show.language, ...(crumbs ? { breadcrumb: ref(I.breadcrumb(path)) } : {}), ...extra };
}

export function homeLd(show, { hosts = [] } = {}) {
  const I = ids(show);
  return graph(websiteNode(show), seriesNode(show, hosts), hosts.map((h) => personNode(show, h)),
    pageNode(show, 'WebPage', '/', show.title, null, { about: ref(I.series), mainEntity: ref(I.series) }));
}

function itemList(show, path, items, order) {
  return { '@type': 'ItemList', '@id': ids(show).list(path), numberOfItems: items.length, itemListOrder: order, itemListElement: items.map((item, i) => ({ '@type': 'ListItem', position: i + 1, item })) };
}

export function episodesLd(show, episodes) {
  const I = ids(show);
  const items = episodes.map((e) => ({ '@type': 'PodcastEpisode', '@id': I.episode(e), name: e.title, url: I.page(episodePath(e)) }));
  return graph(
    pageNode(show, 'CollectionPage', '/episodes', `Episodes | ${show.title}`, [['Episodes', '/episodes']], { about: ref(I.series), mainEntity: ref(I.list('/episodes')) }),
    itemList(show, '/episodes', items, 'https://schema.org/ItemListOrderDescending'),
    breadcrumbs(show, '/episodes', [['Episodes', '/episodes']]),
  );
}

export function episodeLd(show, e, { people = [], sponsors = [], chapters = [], topics = [], summary = null } = {}) {
  const I = ids(show);
  const prod = show.environments.production;
  const path = episodePath(e);
  const hosts = people.filter((p) => p.role === 'host');
  const guests = people.filter((p) => p.role === 'guest');
  const episode = {
    '@type': 'PodcastEpisode',
    '@id': I.episode(e),
    url: I.page(path),
    name: e.title,
    description: e.summary || e.subtitle || '',
    episodeNumber: e.number,
    datePublished: e.publishedAt,
    duration: isoDuration(e.durationSeconds),
    image: imageUrl(show, prod, e),
    inLanguage: show.language,
    partOfSeries: { '@type': 'PodcastSeries', '@id': I.series, name: show.title, url: `${I.origin}/` },
    associatedMedia: audioNode(show, e),
    ...(hosts.length ? { actor: hosts.map((p) => ref(I.person(p))) } : {}),
    ...(guests.length ? { contributor: guests.map((p) => ref(I.person(p))) } : {}),
    ...(sponsors.length ? { sponsor: sponsors.map((s) => ref(I.organization(s))) } : {}),
    mainEntityOfPage: ref(I.page(path)),
    ...(summary ? { abstract: summary } : {}),
    ...topicsLd(topics),
    ...chaptersLd(chapters, I.page(path), e.durationSeconds),
  };
  const crumbs = [['Episodes', '/episodes'], [e.title, path]];
  return graph(
    pageNode(show, 'WebPage', path, e.title, crumbs, { description: metaDescription(e.summary || e.subtitle || show.description) || undefined, mainEntity: ref(I.episode(e)), primaryImageOfPage: imageUrl(show, prod, e) }),
    episode,
    people.map((p) => personDetailNode(show, p)),
    sponsors.map((s) => orgNode(show, s)),
    breadcrumbs(show, path, crumbs),
  );
}

function audioNode(show, e, transcript) {
  const prod = show.environments.production;
  return {
    '@type': 'AudioObject',
    '@id': ids(show).audio(e),
    contentUrl: mediaUrl(prod, e.audioKey),
    encodingFormat: e.audioType,
    contentSize: String(e.audioBytes),
    duration: isoDuration(e.durationSeconds),
    ...(transcript ? { transcript } : {}),
  };
}

// HTML transcript -> plain text for AudioObject.transcript (schema.org: Text, on AudioObject/VideoObject only)
export const plainText = (html) => html
  .replace(/<(br|\/p|\/li|\/h\d)[^>]*>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
  .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

export function transcriptLd(show, e, transcriptText) {
  const I = ids(show);
  const path = `${episodePath(e)}/transcript`;
  const crumbs = [['Episodes', '/episodes'], [e.title, episodePath(e)], ['Transcript', path]];
  const text = transcriptText || (e.transcriptHtml ? plainText(e.transcriptHtml) : '');
  return graph(
    pageNode(show, 'WebPage', path, `Transcript: ${e.title}`, crumbs, { about: ref(I.episode(e)), mainEntity: ref(I.audio(e)) }),
    { '@type': 'PodcastEpisode', '@id': I.episode(e), name: e.title, url: I.page(episodePath(e)), associatedMedia: ref(I.audio(e)), subjectOf: ref(I.transcript(e)) },
    audioNode(show, e, text),
    breadcrumbs(show, path, crumbs),
  );
}

export function peopleLd(show, people) {
  const I = ids(show);
  const items = people.map((p) => personNode(show, p));
  return graph(
    pageNode(show, 'CollectionPage', '/people', `People | ${show.title}`, [['People', '/people']], { about: ref(I.series), mainEntity: ref(I.list('/people')) }),
    itemList(show, '/people', items, 'https://schema.org/ItemListOrderAscending'),
    breadcrumbs(show, '/people', [['People', '/people']]),
  );
}

export function personLd(show, person) {
  const I = ids(show);
  const path = `/people/${person.slug}`;
  const crumbs = [['People', '/people'], [person.name, path]];
  return graph(
    pageNode(show, 'ProfilePage', path, person.name, crumbs, { mainEntity: ref(I.person(person)) }),
    { ...personDetailNode(show, person), mainEntityOfPage: ref(I.page(path)) },
    breadcrumbs(show, path, crumbs),
  );
}

export function sponsorsLd(show, sponsors) {
  const I = ids(show);
  const items = sponsors.map((s) => orgNode(show, s));
  return graph(
    pageNode(show, 'CollectionPage', '/sponsors', `Sponsors | ${show.title}`, [['Sponsors', '/sponsors']], { about: ref(I.series), mainEntity: ref(I.list('/sponsors')) }),
    itemList(show, '/sponsors', items, 'https://schema.org/ItemListOrderAscending'),
    breadcrumbs(show, '/sponsors', [['Sponsors', '/sponsors']]),
  );
}

export function sponsorLd(show, sponsor) {
  const I = ids(show);
  const path = `/sponsors/${sponsor.slug}`;
  const crumbs = [['Sponsors', '/sponsors'], [sponsor.name, path]];
  return graph(
    pageNode(show, 'WebPage', path, sponsor.name, crumbs, { mainEntity: ref(I.organization(sponsor)) }),
    { ...orgNode(show, sponsor), ...(sponsor.url ? { sameAs: [sponsor.url] } : {}), mainEntityOfPage: ref(I.page(path)) },
    breadcrumbs(show, path, crumbs),
  );
}

export const notFoundLd = (show) => graph(pageNode(show, 'WebPage', '/404', `Not found | ${show.title}`, null, { isPartOf: ref(ids(show).website) }));
