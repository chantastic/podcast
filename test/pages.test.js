import { describe, test, expect, beforeAll } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { readFileSync } from 'node:fs';
import { resolveHost } from '../shows/index.js';
import { matchRoute } from '../src/site.js';
import HomePage from '../src/pages/index.astro';
import EpisodesPage from '../src/pages/episodes/index.astro';
import EpisodePage from '../src/pages/episodes/[slug].astro';
import TranscriptPage from '../src/pages/episodes/[slug]/transcript.astro';
import CatchAllPage from '../src/pages/[...path].astro';
import { onRequest } from '../src/middleware.js';

// Golden files in test/fixtures/pages were rendered by the pre-Astro src/render.js from the same data.
// Astro writes <!DOCTYPE html> and escapes ' as &#39;; both are the same HTML, so they are normalized.
const golden = (name) => readFileSync(new URL(`./fixtures/pages/${name}.html`, import.meta.url), 'utf8');
const norm = (s) => s.replace(/^<!DOCTYPE html>\n?/i, '<!doctype html>\n').replace(/&#39;/g, "'");

const ORIGINS = { staging: 'https://podcast-host.chantastic.workers.dev', production: 'https://reactpodcast.com' };
let container;
beforeAll(async () => { container = await AstroContainer.create(); });

async function render(Page, envName, path) {
  const url = ORIGINS[envName] + path;
  const host = resolveHost(new URL(url).hostname);
  return container.renderToResponse(Page, { request: new Request(url), locals: { host }, partial: false });
}

for (const envName of ['staging', 'production']) {
  describe(`${envName} pages match the pre-Astro output`, () => {
    test.each([
      ['home', HomePage, '/'],
      ['episodes', EpisodesPage, '/episodes'],
      ['episode-1', EpisodePage, '/episodes/1'],
      ['episode-112', EpisodePage, '/episodes/112'],
      ['episode-123', EpisodePage, '/episodes/123'],
      ['transcript-112', TranscriptPage, '/episodes/112/transcript'],
    ])('%s', async (name, Page, path) => {
      const res = await render(Page, envName, path);
      expect(res.status).toBe(200);
      expect(norm(await res.text())).toBe(golden(`${envName}-${name}`));
    });

    test('404 page', async () => {
      const res = await render(CatchAllPage, envName, '/no-such-page');
      expect(res.status).toBe(404);
      expect(norm(await res.text())).toBe(golden(`${envName}-404`));
    });
  });
}

describe('robots: staging is noindex, production is indexable', () => {
  test('meta robots', async () => {
    expect(await (await render(HomePage, 'staging', '/')).text()).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(await (await render(HomePage, 'production', '/')).text()).not.toContain('name="robots"');
  });
});

describe('fallbacks keep the pre-Astro routing', () => {
  const cases = [
    [EpisodePage, '/episodes/123-XHRPTLZZ', 301, '/episodes/123'],
    [EpisodePage, '/episodes/114/', 301, '/episodes/114'],
    [TranscriptPage, '/episodes/123-XHRPTLZZ/transcript', 301, '/episodes/123/transcript'],
    [TranscriptPage, '/episodes/1/transcript', 301, '/episodes/1'],
    [EpisodesPage, '/episodes/', 301, '/episodes'],
    [CatchAllPage, '/42', 301, '/episodes/42'],
    [CatchAllPage, '/rss', 301, '/feed.xml'],
    [CatchAllPage, '/2015/03/some-post/', 301, '/episodes'],
    [EpisodePage, '/episodes/999', 404, null],
    [CatchAllPage, '/999', 404, null],
  ];
  test.each(cases)('%#: %s', async (Page, path, status, location) => {
    const res = await render(Page, 'staging', path);
    expect(res.status).toBe(status);
    if (location) {
      expect(res.headers.get('location')).toBe(location);
      expect(res.headers.get('cache-control')).toBe('public, max-age=86400');
    }
  });
});

describe('matchRoute mirrors the old Worker regexes', () => {
  test('routes', () => {
    expect(matchRoute('/')).toEqual({ page: 'home' });
    expect(matchRoute('/episodes')).toEqual({ page: 'episodes' });
    expect(matchRoute('/episodes/')).toEqual({ page: null });
    expect(matchRoute('/episodes/12')).toEqual({ page: 'episode', slug: '12' });
    expect(matchRoute('/episodes/12/transcript')).toEqual({ page: 'transcript', slug: '12' });
    expect(matchRoute('/episodes/12/')).toEqual({ page: null });
  });
});

describe('middleware', () => {
  const ctx = (url) => ({ request: new Request(url), locals: {} });
  const page = async () => new Response('<p>hi</p>', { status: 200, headers: { 'content-type': 'text/html' } });
  test('staging HTML gets charset, 5-minute cache and x-robots-tag: noindex', async () => {
    const c = ctx('https://podcast-host.chantastic.workers.dev/');
    const res = await onRequest(c, page);
    expect(c.locals.host.show.id).toBe('reactpodcast');
    expect(Object.fromEntries(res.headers)).toEqual({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300', 'x-robots-tag': 'noindex' });
  });
  test('production HTML has no x-robots-tag', async () => {
    const res = await onRequest(ctx('https://reactpodcast.com/'), page);
    expect(res.headers.get('x-robots-tag')).toBeNull();
  });
  test('redirects pass through untouched', async () => {
    const res = await onRequest(ctx('https://reactpodcast.com/42'), async () => new Response(null, { status: 301, headers: { location: '/episodes/42' } }));
    expect(res.status).toBe(301);
    expect(res.headers.get('content-type')).toBeNull();
  });
  test('unknown hostnames are rejected', async () => {
    const res = await onRequest(ctx('https://example.com/'), page);
    expect(res.status).toBe(404);
  });
});
