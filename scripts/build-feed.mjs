// Render a show's feed offline from data/<show>/episodes.json (same code path as the Worker).
// usage: node scripts/build-feed.mjs <show-id> <production|staging>
import { readFileSync } from 'node:fs';
import { buildFeed } from '../src/feed.js';
import { entitiesFromJson } from '../src/entities-json.js';
const [showId, envName = 'production'] = process.argv.slice(2);
const show = JSON.parse(readFileSync(new URL(`../shows/${showId}.json`, import.meta.url)));
const eps = JSON.parse(readFileSync(new URL(`../data/${showId}/episodes.json`, import.meta.url)));
const env = { ...show.environments[envName], name: envName, block: !show.environments[envName].indexable };
const entities = entitiesFromJson(JSON.parse(readFileSync(new URL(`../data/${showId}/entities.json`, import.meta.url))));
process.stdout.write(buildFeed(show, env, eps, { lastBuildDate: show.feedUpdatedAt, entities }));
