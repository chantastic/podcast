import { describe, test, expect, beforeAll } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { readFileSync } from 'node:fs';
import { resolveHost } from '../shows/index.js';
import { lint, extractJsonLd } from '../scripts/lint-jsonld.mjs';
import { episodeLd } from '../src/structured-data.js';
import { metaDescription } from '../src/site.js';
import HomePage from '../src/pages/index.astro';
import EpisodesPage from '../src/pages/episodes/index.astro';
import EpisodePage from '../src/pages/episodes/[slug].astro';
import PeoplePage from '../src/pages/people/index.astro';
import PersonPage from '../src/pages/people/[slug].astro';
import SponsorsPage from '../src/pages/sponsors/index.astro';
import SponsorPage from '../src/pages/sponsors/[slug].astro';

// JSON-LD on every page type: valid against the schema.org vocabulary (scripts/lint-jsonld.mjs), linked by
// stable @ids that are defined on some page of the site, identical on staging and production.
const ORIGINS = { staging: 'https://podcast-host.chantastic.workers.dev', production: 'https://chantastic.fm' };
const O = ORIGINS.production;
const episodes = JSON.parse(readFileSync(new URL('../data/reactpodcast/episodes.json', import.meta.url)));
const show = JSON.parse(readFileSync(new URL('../shows/reactpodcast.json', import.meta.url)));
const ents = JSON.parse(readFileSync(new URL('../data/reactpodcast/entities.json', import.meta.url)));
let container;
beforeAll(async () => { container = await AstroContainer.create(); });

async function ld(Page, path, envName = 'production') {
  const url = ORIGINS[envName] + path;
  const res = await container.renderToResponse(Page, { request: new Request(url), locals: { host: resolveHost(new URL(url).hostname) }, partial: false });
  expect(res.status, path).toBe(200);
  const blocks = extractJsonLd(await res.text());
  expect(blocks, path).toHaveLength(1);
  return blocks[0];
}
const node = (block, type, id) => block['@graph'].find((n) => [].concat(n['@type']).includes(type) && (!id || n['@id'] === id));

const PAGES = [
  [HomePage, '/'], [EpisodesPage, '/episodes'], [EpisodePage, '/episodes/123'], [EpisodePage, '/episodes/1'], [EpisodePage, '/episodes/27'],
  [EpisodePage, '/episodes/18'], [EpisodePage, '/episodes/14'], [EpisodePage, '/episodes/112'],
  [PeoplePage, '/people'], [PersonPage, '/people/chantastic'], [PersonPage, '/people/kitze'],
  [SponsorsPage, '/sponsors'], [SponsorPage, '/sponsors/infinite-red'],
];

describe('every page type has valid schema.org JSON-LD', () => {
  test.each(PAGES.map(([P, p]) => [p, P]))('%s', async (path, Page) => {
    const r = lint(await ld(Page, path));
    expect(r.errors).toEqual([]);
  });
  test.each(PAGES.map(([P, p]) => [p, P]))('%s: same graph on staging and production (stable @ids)', async (path, Page) => {
    expect(await ld(Page, path, 'staging')).toEqual(await ld(Page, path));
  });
});

describe('page shapes', () => {
  test('home: WebSite + PodcastSeries with hosts', async () => {
    const b = await ld(HomePage, '/');
    expect(node(b, 'WebSite', `${O}/#website`)).toMatchObject({ url: `${O}/`, name: 'chantastic.fm (previously React Podcast)', about: { '@id': `${O}/#series` } });
    const s = node(b, 'PodcastSeries', `${O}/#series`);
    expect(s).toMatchObject({ webFeed: `${O}/feed.xml`, author: { '@id': `${O}/people/chantastic#person` } });
    expect(s.actor).toEqual([{ '@id': `${O}/people/chantastic#person` }, { '@id': `${O}/people/michael-jackson#person` }]);
  });

  test('episode: PodcastEpisode with series, number, date, ISO duration, audio, hosts, guests, sponsors, transcript', async () => {
    const b = await ld(EpisodePage, '/episodes/123');
    const e = node(b, 'PodcastEpisode');
    expect(e).toMatchObject({
      '@id': `${O}/episodes/123#episode`, url: `${O}/episodes/123`, episodeNumber: 123, datePublished: '2020-12-17T13:00:00Z', duration: 'PT59M33S',
      image: `${O}/media/reactpodcast/artwork/123.jpg`, partOfSeries: { '@id': `${O}/#series` },
      associatedMedia: { '@type': 'AudioObject', contentUrl: `${O}/media/reactpodcast/audio/123.mp3`, encodingFormat: 'audio/mpeg', contentSize: '57483189' },
      actor: [{ '@id': `${O}/people/chantastic#person` }], contributor: [{ '@id': `${O}/people/cassidy-williams#person` }],
      sponsor: [{ '@id': `${O}/sponsors/retool#organization` }, { '@id': `${O}/sponsors/honeybadger#organization` }],
    });
    expect(e.subjectOf).toBeUndefined();
    expect(JSON.stringify(b)).not.toContain('/transcript');
    expect(node(b, 'Person', `${O}/people/cassidy-williams#person`)).toMatchObject({ name: 'Cassidy Williams' });
    expect(node(b, 'Organization', `${O}/sponsors/retool#organization`)).toMatchObject({ name: 'Retool' });
    expect(node(b, 'BreadcrumbList').itemListElement.map((i) => i.name)).toEqual(['Home', 'Episodes', '123: Cassidy Williams on Dreams and Disasters in 2020']);
  });

  test('panel episode 27: Michael Jackson and chantastic host the five core-team guests; no transcript link', async () => {
    const e = node(await ld(EpisodePage, '/episodes/27'), 'PodcastEpisode');
    expect(e.actor).toEqual([{ '@id': `${O}/people/michael-jackson#person` }, { '@id': `${O}/people/chantastic#person` }]);
    expect(e.contributor).toHaveLength(5);
    expect(e.subjectOf).toBeUndefined();
  });

  test('episode JSON-LD does not include transcript text or a transcript page', async () => {
    for (const path of ['/episodes/123', '/episodes/112', '/episodes/18', '/episodes/14']) {
      const b = await ld(EpisodePage, path);
      const ep = node(b, 'PodcastEpisode');
      expect(ep.subjectOf, path).toBeUndefined();
      const audio = ep.associatedMedia;
      expect(audio.transcript, path).toBeUndefined();
      const dumped = JSON.stringify(b);
      expect(dumped, path).not.toContain('/transcript');
      expect(dumped, path).not.toContain("I'm Chantastic");
    }
  });

  test('person: name, url, sameAs (website, X, GitHub, profile links); ProfilePage', async () => {
    const b = await ld(PersonPage, '/people/chantastic');
    expect(node(b, 'Person')).toEqual({
      '@type': 'Person', '@id': `${O}/people/chantastic#person`, name: 'chantastic', url: `${O}/people/chantastic`,
      sameAs: ['https://chan.dev', 'https://twitter.com/chantastic', 'https://github.com/chantastic', 'https://egghead.io/instructors/michael-chan?af=1x80ad'],
      image: 'https://chantastic.fm/media/reactpodcast/people/chantastic.jpg', mainEntityOfPage: { '@id': `${O}/people/chantastic` },
    });
    expect(node(b, 'ProfilePage')).toMatchObject({ mainEntity: { '@id': `${O}/people/chantastic#person` } });
  });

  test('episode: each credited person carries sameAs and their photo (always our R2 copy)', async () => {
    const g = (await ld(EpisodePage, '/episodes/52'))['@graph'].filter((n) => n['@type'] === 'Person');
    expect(g.find((p) => p.name === 'chantastic')).toEqual({ '@type': 'Person', '@id': `${O}/people/chantastic#person`, name: 'chantastic', url: `${O}/people/chantastic`,
      sameAs: ['https://chan.dev', 'https://twitter.com/chantastic', 'https://github.com/chantastic'], image: 'https://chantastic.fm/media/reactpodcast/people/chantastic.jpg' });
    expect(g.find((p) => p.name === 'Sophia Shoemaker')).toMatchObject({ sameAs: ['https://twitter.com/wisecobbler'], image: 'https://chantastic.fm/media/reactpodcast/people/sophia-shoemaker.jpg' });
    const none = (await ld(EpisodePage, '/episodes/54'))['@graph'].find((n) => n.name === 'Aaron Cannon');
    expect(none.image).toBeUndefined();
  });

  test('sponsor: Organization with name, url and sameAs', async () => {
    expect(node(await ld(SponsorPage, '/sponsors/retool'), 'Organization')).toMatchObject({ name: 'Retool', url: `${O}/sponsors/retool`, sameAs: ['https://retool.com/reactpodcast'] });
  });

  test.each([['/episodes', EpisodesPage, 123], ['/people', PeoplePage, 99], ['/sponsors', SponsorsPage, 12]])('%s: CollectionPage + ItemList + BreadcrumbList', async (path, Page, n) => {
    const b = await ld(Page, path);
    expect(node(b, 'CollectionPage')).toMatchObject({ mainEntity: { '@id': `${O}${path}#list` }, breadcrumb: { '@id': `${O}${path}#breadcrumb` } });
    const list = node(b, 'ItemList');
    expect(list.numberOfItems).toBe(n);
    expect(list.itemListElement.map((i) => i.position)).toEqual([...Array(n).keys()].map((i) => i + 1));
  });
});

describe('across the site', () => {
  test('no employer, title or affiliation anywhere; every referenced @id is defined on some page', async () => {
    const pages = [
      ...PAGES,
      ...episodes.map((e) => [EpisodePage, `/episodes/${e.slug}`]),
      [EpisodePage, '/episodes/14'], [EpisodePage, '/episodes/18'], [EpisodePage, '/episodes/112'],
      ...ents.people.map((p) => [PersonPage, `/people/${p.slug}`]),
      ...ents.sponsors.map((s) => [SponsorPage, `/sponsors/${s.slug}`]),
    ];
    const defined = new Set(), referenced = new Map();
    for (const [Page, path] of pages) {
      const b = await ld(Page, path);
      expect(JSON.stringify(b), path).not.toMatch(/"(worksFor|jobTitle|affiliation|employee|memberOf|hasOccupation)"/);
      const r = lint(b);
      expect(r.errors, path).toEqual([]);
      r.ids.forEach((id) => defined.add(id));
      r.external.forEach((id) => referenced.set(id, path));
    }
    const missing = [...referenced].filter(([id]) => !defined.has(id));
    expect(missing).toEqual([]);
  }, 60000);
});

describe('JSON-LD descriptions: WebPage is word-boundary truncated, PodcastEpisode stays full', () => {
  test('every episode', () => {
    for (const e of episodes) {
      const graph = episodeLd(show, e)['@graph'];
      const page = graph.find((n) => n['@type'] === 'WebPage' && (n['@id']?.endsWith(`/episodes/${e.number}`) || n['@id']?.endsWith(`/episodes/${e.slug}`)));
      const ep = graph.find((n) => n['@type'] === 'PodcastEpisode');
      const full = e.summary || e.subtitle || '';
      const short = metaDescription(full);
      expect(ep.description, `episode ${e.number} PodcastEpisode`).toBe(full);
      if (short) expect(page?.description, `episode ${e.number} WebPage`).toBe(short);
      if (full.length > 300) {
        expect(short.endsWith('…')).toBe(true);
        expect(short.length).toBeLessThanOrEqual(300);
        expect(short).not.toBe(full.slice(0, 300));
      }
    }
  });
});
