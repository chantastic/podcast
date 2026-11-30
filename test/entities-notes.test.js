import { test, expect } from 'vitest';
import { env } from 'cloudflare:workers'; // in-memory D1 built from migrations/ (incl. 0005) + seed scripts
import { notesEntities } from '../src/entities.js';

test('notesEntities loads credits with links and sponsors with their approved CTA from D1', async () => {
  const all = await notesEntities(env.DB, 'reactpodcast');
  const ep1 = (await env.DB.prepare("SELECT guid FROM episodes WHERE number = 1").first()).guid;
  const ep123 = (await env.DB.prepare("SELECT guid FROM episodes WHERE number = 123").first()).guid;
  expect(all.get(ep1).people.map((p) => [p.slug, p.role])).toEqual([['michael-jackson', 'host'], ['nicolas-gallagher', 'guest']]);
  expect(all.get(ep1).people[1].links).toEqual({ x: 'https://twitter.com/necolas', github: 'https://github.com/necolas', website: 'https://nicolasgallagher.com' });
  expect(all.get(ep123).sponsors.map((s) => [s.slug, !!s.cta, s.cta_url])).toEqual([['retool', true, null], ['honeybadger', true, null]]);
  const ep87 = (await env.DB.prepare("SELECT guid FROM episodes WHERE number = 87").first()).guid;
  expect(all.get(ep87).people.find((p) => p.slug === 'chantastic')).toEqual({ slug: 'chantastic', name: 'chantastic', role: 'host', links: { x: 'https://twitter.com/chantastic', github: 'https://github.com/chantastic', website: 'https://chan.dev' }, imageUrl: 'https://avatars.githubusercontent.com/u/658360?v=4', imageKey: null });
  const one = await notesEntities(env.DB, 'reactpodcast', ep123);
  expect([...one.keys()]).toEqual([ep123]);
  expect(one.get(ep123)).toEqual(all.get(ep123));
});
