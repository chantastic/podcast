// Person photos refresh. Every person with a reviewed photo (people.image_key) is served from our R2 copy
// (<show>/people/<slug>.jpg, 400x400 JPEG); this job re-fetches it from the person's OWN linked profiles:
//   1. X (person_links kind 'x') via unavatar.io/x/<handle>?fallback=false   (Chan: X avatars change more often)
//   2. GitHub (kind 'github') via github.com/<login>.png?size=400
// skipping any kind listed in people.image_exclude (a human ruled it out, e.g. a reused X handle), and skipping
// default/blank/generated avatars (X's default silhouette, GitHub identicons, flat fills). If no candidate is good the
// current R2 object is kept: a photo is never replaced by a blank one. People without a reviewed photo are not touched
// (new photos go through scripts/fetch-person-photos.py and a contact-sheet review).
// The job never writes D1 (that would move every episode's updated_at and so the feed): what it fetched, when, and
// the source hash are recorded in the R2 object's customMetadata.
// unavatar's free tier allows 25 lookups a day, so each daily run refreshes the BATCH least-recently-checked people
// (every person about every 5 days); set the secret UNAVATAR_API_KEY and PERSON_PHOTOS_BATCH to do more per run.
import { decodePng } from './png.js';

const UA = 'chantastic.fm podcast-host person-photos job (+https://chantastic.fm)';
// SHA-256 of known default avatars as served (X default_profile_400x400.png).
const KNOWN_BLANK = new Set(['6d34bedb72ec3f2dc15085747d365fbb3f34319d5b549a8776438b92853344b6']);
const MIN_SIDE = 96;

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (bytes) => hex(await crypto.subtle.digest('SHA-256', bytes));
const handle = (url, re) => (url && url.match(re)?.[1]) || null;

export function candidates(person, env = {}) {
  const ex = new Set((person.image_exclude || '').split(',').map((s) => s.trim()).filter(Boolean));
  const out = [];
  const x = handle(person.x, /^https?:\/\/(?:www\.)?(?:twitter|x)\.com\/([A-Za-z0-9_]{1,15})(?:[/?#]|$)/);
  if (x && !ex.has('x')) out.push({ kind: 'x', profile: `https://x.com/${x}`, url: `https://unavatar.io/x/${x}?fallback=false`, headers: env.UNAVATAR_API_KEY ? { 'x-api-key': env.UNAVATAR_API_KEY } : {} });
  const gh = handle(person.github, /^https?:\/\/github\.com\/([A-Za-z0-9-]+)(?:[/?#]|$)/);
  if (gh && !ex.has('github')) out.push({ kind: 'github', profile: `https://github.com/${gh}`, url: `https://github.com/${gh}.png?size=400`, headers: {} });
  return out;
}

// Blank/generated: in a 32x32 thumbnail quantised to 3 bits per channel, at most 2 colours hold >= 3% of the pixels
// and the top 3 colours cover >= 94% (identicons, X's default silhouette, flat fills). Same rule as fetch-person-photos.py.
export function isBlank({ width, height, channels, pixels }) {
  const counts = new Map(), n = width * height;
  for (let i = 0; i < n; i++) {
    const o = i * channels, g = channels < 3;
    const k = ((pixels[o] >> 5) << 6) | ((pixels[g ? o : o + 1] >> 5) << 3) | (pixels[g ? o : o + 2] >> 5);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  const sorted = [...counts.values()].sort((a, b) => b - a);
  const significant = sorted.filter((c) => c >= Math.ceil(n * 0.03)).length;
  return significant <= 2 && (sorted[0] + (sorted[1] || 0) + (sorted[2] || 0)) / n >= 0.94;
}

const stream = (bytes) => new Blob([bytes]).stream();

// Fetch one candidate and return { bytes (400x400 JPEG), sourceSha256 } or { reject: reason }.
async function fetchCandidate(env, c, prev) {
  const res = await fetch(c.url, { headers: { 'User-Agent': UA, ...c.headers }, redirect: 'follow' });
  if (res.status !== 200) return { reject: `HTTP ${res.status}` };
  if (!(res.headers.get('content-type') || '').startsWith('image/')) return { reject: `not an image (${res.headers.get('content-type')})` };
  const src = new Uint8Array(await res.arrayBuffer());
  const sourceSha256 = await sha256(src);
  if (KNOWN_BLANK.has(sourceSha256)) return { reject: 'default avatar' };
  if (prev?.sourceSha256 === sourceSha256 && prev?.source === c.profile) return { unchanged: true, sourceSha256 };
  const info = await env.IMAGES.info(stream(src));
  if (!info.width || Math.min(info.width, info.height) < MIN_SIDE) return { reject: `too small (${info.width}x${info.height})` };
  const thumb = await (await env.IMAGES.input(stream(src)).transform({ width: 32, height: 32, fit: 'cover' }).output({ format: 'image/png' })).response().arrayBuffer();
  if (isBlank(await decodePng(thumb))) return { reject: 'blank or generated avatar' };
  const out = await (await env.IMAGES.input(stream(src)).transform({ width: 400, height: 400, fit: 'cover' }).output({ format: 'image/jpeg', quality: 85 })).response().arrayBuffer();
  return { bytes: new Uint8Array(out), sourceSha256 };
}

async function listMeta(env, prefix) {
  const meta = new Map(); let cursor;
  do {
    const page = await env.MEDIA.list({ prefix, cursor, include: ['customMetadata', 'httpMetadata'] });
    for (const o of page.objects) meta.set(o.key, o.customMetadata || {});
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return meta;
}

async function touch(env, key, customMetadata) {
  // R2 has no metadata-only update: rewrite the current object with new customMetadata.
  const cur = await env.MEDIA.get(key);
  if (!cur) return false;
  await env.MEDIA.put(key, await cur.arrayBuffer(), { httpMetadata: cur.httpMetadata, customMetadata: { ...cur.customMetadata, ...customMetadata } });
  return true;
}

export async function refreshPersonPhotos(env, { now = new Date(), batch } = {}) {
  const size = Number(batch ?? env.PERSON_PHOTOS_BATCH ?? 20);
  const { results: people } = await env.DB.prepare(
    `SELECT p.slug, p.image_key, p.image_exclude, x.url AS x, g.url AS github FROM people p
       LEFT JOIN person_links x ON x.person_slug = p.slug AND x.kind = 'x'
       LEFT JOIN person_links g ON g.person_slug = p.slug AND g.kind = 'github'
      WHERE p.image_key IS NOT NULL ORDER BY p.slug`).all();
  const prefixes = [...new Set(people.map((p) => p.image_key.replace(/[^/]+$/, '')))];
  const meta = new Map();
  for (const pre of prefixes) for (const [k, v] of await listMeta(env, pre)) meta.set(k, v);
  // Missing objects first, then least recently checked.
  const due = people.sort((a, b) => (meta.get(a.image_key)?.checkedAt || '').localeCompare(meta.get(b.image_key)?.checkedAt || '')).slice(0, size);
  const checkedAt = now.toISOString(), summary = { people: people.length, checked: 0, updated: [], unchanged: 0, kept: [], missing: [] };
  for (const p of due) {
    const prev = meta.get(p.image_key), tried = [];
    let done = false;
    for (const c of candidates(p, env)) {
      let r;
      try { r = await fetchCandidate(env, c, prev); } catch (e) { r = { reject: `error ${e.message}` }; }
      if (r.reject) { tried.push(`${c.kind}: ${r.reject}`); continue; }
      if (r.unchanged) { await touch(env, p.image_key, { checkedAt, lastError: '' }); summary.unchanged++; done = true; break; }
      await env.MEDIA.put(p.image_key, r.bytes, {
        httpMetadata: { contentType: 'image/jpeg', cacheControl: 'public, max-age=86400' },
        customMetadata: { source: c.profile, fetched: c.url.replace(/\?.*$/, ''), sourceSha256: r.sourceSha256, checkedAt, updatedAt: checkedAt, lastError: '' },
      });
      summary.updated.push(`${p.slug} (${c.kind})`); done = true; break;
    }
    if (!done) {
      // Nothing usable: keep the current photo; record why so the next review can look.
      if (await touch(env, p.image_key, { checkedAt, lastError: tried.join('; ').slice(0, 500) || 'no linked profile' })) summary.kept.push(`${p.slug}: ${tried.join('; ')}`);
      else summary.missing.push(`${p.slug}: ${tried.join('; ')}`);
    }
    summary.checked++;
  }
  return summary;
}

export default {
  name: 'person-photos',
  cron: '17 11 * * *', // daily 11:17 UTC (3:17 AM PT); BATCH people per run -> everyone about every 5 days
  description: 'Refresh person photos in R2 from their linked X (first) or GitHub avatar; never replace with a blank.',
  run: (env, ctx) => refreshPersonPhotos(env, ctx),
};
