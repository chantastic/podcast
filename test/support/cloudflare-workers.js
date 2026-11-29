// Test stand-in for `cloudflare:workers`: env.DB answers the two queries src/db.js makes,
// from data/reactpodcast/episodes.json, in the same row shape D1 returns.
import { readFileSync } from 'node:fs';

const eps = JSON.parse(readFileSync(new URL('../../data/reactpodcast/episodes.json', import.meta.url)));
const snake = (k) => (k === 'guidIsPermaLink' ? 'guid_is_permalink' : k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase()));
const row = (e) => Object.fromEntries(Object.entries(e).map(([k, v]) => [snake(k), k === 'guidIsPermaLink' ? (v ? 1 : 0) : v]));
const rows = eps.map(row).sort((a, b) => b.published_at.localeCompare(a.published_at));

export const env = {
  DB: {
    prepare(sql) {
      return {
        bind(showId, slug) {
          const mine = showId === 'reactpodcast' ? rows : [];
          return {
            async all() { return { results: mine.map((r) => ({ ...r, has_transcript: r.transcript_html ? 1 : 0 })) }; },
            async first() { return mine.find((r) => r.slug === slug) ?? null; },
          };
        },
      };
    },
  },
};
