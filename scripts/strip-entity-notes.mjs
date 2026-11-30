#!/usr/bin/env node
// Removes credits and sponsor reads from the stored notes in data/<show>/episodes.json (they render from
// entities now, src/notes.js) and writes a log. Idempotent: notes that already carry a slot are skipped.
// Run after any re-import / normalize of episodes.json, then seed D1.
//   node scripts/strip-entity-notes.mjs reactpodcast [--check]
import { readFileSync, writeFileSync } from 'node:fs';
import { stripStoredNotes } from '../src/notes-strip.js';

const show = process.argv[2] || 'reactpodcast';
const check = process.argv.includes('--check');
const dir = new URL(`../data/${show}/`, import.meta.url);
const episodes = JSON.parse(readFileSync(new URL('episodes.json', dir), 'utf8'));
const ent = JSON.parse(readFileSync(new URL('entities.json', dir), 'utf8'));
const people = Object.fromEntries(ent.people.map((p) => [p.slug, p]));
const sponsors = Object.fromEntries(ent.sponsors.map((s) => [s.slug, s]));

const log = [];
let changed = 0;
for (const e of episodes) {
  const ctx = {
    people: ent.episodePeople.filter((r) => r.guid === e.guid).map((r) => people[r.person]),
    sponsors: ent.episodeSponsors.filter((r) => r.guid === e.guid).map((r) => sponsors[r.sponsor]),
  };
  for (const f of ['contentHtml', 'descriptionHtml']) {
    const r = stripStoredNotes(e[f], ctx);
    if (r.already) continue;
    if (f === 'contentHtml') for (const l of r.log) log.push({ episode: e.number, ...l });
    if (r.html !== e[f]) { e[f] = r.html; changed++; }
  }
}
if (check) { if (changed) { console.error(`${changed} notes still carry credits or sponsor reads`); process.exit(1); } process.exit(0); }
writeFileSync(new URL('episodes.json', dir), JSON.stringify(episodes, null, 1) + '\n');
writeFileSync(new URL('notes-strip-log.json', dir), JSON.stringify(log, null, 2) + '\n');
const by = {}; for (const l of log) by[l.kind] = (by[l.kind] || 0) + 1;
console.log(`${changed} notes fields changed`, by);
