// Person photos. Every photo is our R2 copy (<show>/people/<slug>.jpg, 400x400 JPEG), fetched from the person's OWN
// linked profiles only:
//   1. X (person_links kind 'x') via unavatar.io/x/<handle>?fallback=false   (Chan: X avatars change more often)
//   2. GitHub (kind 'github') via github.com/<login>.png?size=400
// skipping any kind in people.image_exclude (a human ruled it out, e.g. a reused X handle) and default/blank/generated
// avatars (X's default silhouette, GitHub identicons, flat fills, tiny images).
// On demand only (no cron, Chan 2026-11-29): POST /_jobs/person-photos (src/jobs/http.js, scripts/run-job.mjs) with
//   { missing: true }          people who appear on an episode but have no photo yet -> fetch, upload, set people.image_key
//                              (scripts/add-entities.mjs runs this after seeding a new episode / new people)
//   { slugs: [...] } | { all } refresh those people's existing photos (never replaced by a blank one)
// Refreshing an existing photo writes only R2 (customMetadata: source, sourceSha256, checkedAt, updatedAt, lastError), so
// feed dates don't move. Adding a missing photo sets people.image_key/image_source, which (0005 triggers) moves that
// person's episodes' updated_at: their feed items gain an img.
// unavatar's free tier allows 25 lookups a day: fine for a new guest; a full refresh needs UNAVATAR_API_KEY. A 429 from
// unavatar never falls back to GitHub (that would swap an X photo for a GitHub one): the person is left as is.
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

async function objectMeta(env, key) {
  const head = await env.MEDIA.head(key);
  return head ? head.customMetadata || {} : null;
}

async function touch(env, key, customMetadata) {
  // R2 has no metadata-only update: rewrite the current object with new customMetadata.
  const cur = await env.MEDIA.get(key);
  if (!cur) return false;
  await env.MEDIA.put(key, await cur.arrayBuffer(), { httpMetadata: cur.httpMetadata, customMetadata: { ...cur.customMetadata, ...customMetadata } });
  return true;
}

const PEOPLE_SQL = `SELECT p.slug, p.image_key, p.image_exclude, x.url AS x, g.url AS github,
    (SELECT ep.show_id FROM episode_people ep WHERE ep.person_slug = p.slug ORDER BY ep.show_id LIMIT 1) AS show_id
  FROM people p
  LEFT JOIN person_links x ON x.person_slug = p.slug AND x.kind = 'x'
  LEFT JOIN person_links g ON g.person_slug = p.slug AND g.kind = 'github'`;

// opts: { missing?: true, slugs?: string[], all?: true, offset?: 0, batch?: 20, now?: Date }
// Returns a summary; `next` is the offset to pass for the following batch (null when done).
export async function personPhotos(env, { missing = false, slugs, all = false, offset = 0, batch, now = new Date() } = {}) {
  if (!missing && !all && !slugs?.length) throw new Error('person-photos: pass { missing: true }, { slugs: [...] } or { all: true }');
  const size = Math.max(1, Math.min(Number(batch ?? env.PERSON_PHOTOS_BATCH ?? 20), 50));
  const where = missing ? 'WHERE p.image_key IS NULL' : 'WHERE p.image_key IS NOT NULL';
  let { results: people } = await env.DB.prepare(`${PEOPLE_SQL} ${where} ORDER BY p.slug`).all();
  if (slugs?.length) {
    const want = new Set(slugs);
    people = people.filter((p) => want.has(p.slug));
  }
  if (missing) people = people.filter((p) => p.show_id && candidates(p, env).length);
  const due = people.slice(offset, offset + size);
  const checkedAt = now.toISOString();
  const summary = { mode: missing ? 'missing' : 'refresh', people: people.length, offset, checked: 0, added: [], updated: [], unchanged: 0, kept: [], none: [], next: null };
  let xLimited = false;
  for (const p of due) {
    const key = p.image_key || `${p.show_id}/people/${p.slug}.jpg`;
    const prev = missing ? null : await objectMeta(env, key);
    const tried = [];
    let done = false, limited = false;
    for (const c of candidates(p, env)) {
      if (c.kind === 'x' && xLimited) { limited = true; tried.push('x: rate limited'); break; }
      let r;
      try { r = await fetchCandidate(env, c, prev); } catch (e) { r = { reject: `error ${e.message}` }; }
      if (r.reject === 'HTTP 429' && c.kind === 'x') { xLimited = limited = true; tried.push('x: rate limited (unavatar 429)'); break; }
      if (r.reject) { tried.push(`${c.kind}: ${r.reject}`); continue; }
      if (r.unchanged) { await touch(env, key, { checkedAt, lastError: '' }); summary.unchanged++; done = true; break; }
      await env.MEDIA.put(key, r.bytes, {
        httpMetadata: { contentType: 'image/jpeg', cacheControl: 'public, max-age=86400' },
        customMetadata: { source: c.profile, fetched: c.url.replace(/\?.*$/, ''), sourceSha256: r.sourceSha256, checkedAt, updatedAt: checkedAt, lastError: '' },
      });
      if (missing) {
        await env.DB.prepare('UPDATE people SET image_key = ?, image_source = ? WHERE slug = ? AND image_key IS NULL').bind(key, c.profile, p.slug).run();
        summary.added.push({ slug: p.slug, source: c.profile, key, review: 'auto-added: check it is really them' });
      } else summary.updated.push(`${p.slug} (${c.kind})`);
      done = true; break;
    }
    if (!done) {
      const why = tried.join('; ') || 'no linked profile';
      if (missing) summary.none.push(`${p.slug}: ${why}`);
      else {
        // Nothing usable: keep the current photo and record why (a rate limit is not recorded as a check).
        if (!limited) await touch(env, key, { checkedAt, lastError: why.slice(0, 500) });
        summary.kept.push(`${p.slug}: ${why}`);
      }
    }
    summary.checked++;
  }
  if (offset + size < people.length) summary.next = offset + size;
  return summary;
}

export default {
  name: 'person-photos',
  // No cron: run on demand (POST /_jobs/person-photos) and after new episodes/people are seeded (scripts/add-entities.mjs).
  description: 'Fetch missing person photos, or refresh existing ones, into R2 from their linked X (first) or GitHub avatar; never a blank.',
  run: (env, ctx) => personPhotos(env, ctx),
};
