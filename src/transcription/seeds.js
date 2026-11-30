// Per-episode transcription hints, kept lean (Chan's brief, 2026-11-29: "We don't want to over-seed AssemblyAI").
// Built from data only; nothing show-specific here (the show config supplies the glossary, extra seeds and limits).
//
// Sources, and only these (highest priority first; a case-insensitive duplicate keeps the first, except that the
// glossary decides casing: the host is "chantastic", lower case, in the glossary and the people record; every conflict is logged):
//   a. person         guests and hosts (episode_people): display name + aliases marked spoken/former_name
//   b/c. link         VISIBLE link text on the episode page that is a proper noun: people, products, libraries,
//                     companies (stored notes + sponsor CTAs rendered by src/notes.js composeNotes). Never an href.
//   d. sponsor        the episode's sponsors' names
//   e. glossary       show config transcription.glossary (incl. spec.fm and "chantastic")
//   f. episode-seed   per-episode extra seeds (D1 episode_terms; fixes: `transcribe fix seed`)
// Rules: proper nouns only (no ordinary words such as "Reducers"); no URLs or domains unless the domain is a glossary
// term or the guest's own site as shown in link text; nothing from the title or description; no context prompt.
// The seed count is logged per episode and flagged when over config.seedLimit.
import { COMMON_WORDS } from './common-words.js';
import { composeNotes } from '../notes.js';

export const SOURCES = ['person', 'link', 'sponsor', 'glossary', 'episode-seed'];
export const SEEDED_ALIAS_KINDS = new Set(['spoken', 'former_name']);
export const ALIAS_KINDS = ['spoken', 'former_name', 'typo', 'variant'];

const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', '#39': "'", rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', mdash: '—', ndash: '–', hellip: '…' };
export const decode = (s) => String(s ?? '').replace(/&(#x?[0-9a-f]+|[a-z0-9]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
  return ENTITIES[e.toLowerCase()] ?? m;
});
const stripTags = (s) => decode(String(s ?? '').replace(/<[^>]+>/g, ' '));
const balanced = (s) => (s.match(/\(/g) || []).length === (s.match(/\)/g) || []).length;
const tidy = (s) => {
  let t = stripTags(s).replace(/\s+/g, ' ').trim().replace(/^[\s"'“”‘’\[{:;,.!?-]+|[\s"'“”‘’\]}:;,.!?-]+$/g, '');
  while (/^\(/.test(t) && !balanced(t)) t = t.slice(1);
  while (/\)$/.test(t) && !balanced(t)) t = t.slice(0, -1);
  return t.trim();
};
export const fold = (s) => tidy(s).toLowerCase();

export function host(url) {
  try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch { return null; }
}
const looksLikeDomain = (s) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(s);

// Links in notes HTML: [{ href, text }].
export function notesLinks(html) {
  const out = [];
  for (const m of String(html || '').matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) out.push({ href: decode(m[1]), text: tidy(m[2]) });
  return out;
}

// The episode page's visible links: stored notes, plus credits and sponsor CTAs when the show renders them from entities.
export function visibleLinks({ episode, people = [], sponsors = [], notesFromEntities = false }) {
  const html = notesFromEntities ? composeNotes({ notesFromEntities: true }, episode.notesHtml || '', { people, sponsors }) : episode.notesHtml;
  return notesLinks(html);
}

// Link texts that are page chrome, not mentions (credit labels rendered from entities).
const CHROME = new Set(['twitter', 'github', 'website', 'x', 'mastodon', 'bluesky', 'linkedin', 'youtube', 'instagram']);
const word = (w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
// A proper noun: 1-3 words, each capitalised or mixed-case (or a number), not all ordinary English words.
export function isProperNoun(text) {
  const ws = String(text).split(/\s+/).filter(Boolean);
  if (!ws.length || ws.length > 3) return false;
  if (/[|:;,!?"“”@]/.test(text)) return false;
  if (!ws.every((w) => /^[\p{Lu}\p{N}]/u.test(word(w)) || /\p{Ll}\p{Lu}/u.test(word(w)))) return false;
  return !ws.every((w) => isCommonWord(word(w)));
}
// A dictionary word, or an inflection of one ("Reducers" -> reducer -> reduce): capitalised, it is still not a name.
const STEMS = [[/ies$/, 'y'], [/ers$/, 'er'], [/ers$/, 'e'], [/ers$/, ''], [/es$/, ''], [/s$/, ''], [/er$/, 'e'], [/er$/, ''], [/ing$/, 'e'], [/ing$/, ''], [/ed$/, 'e'], [/ed$/, '']];
export function isCommonWord(w) {
  const l = String(w).toLowerCase();
  if (COMMON_WORDS.has(l)) return true;
  return l.length > 4 && STEMS.some(([re, to]) => re.test(l) && COMMON_WORDS.has(l.replace(re, to)));
}

export function buildSeeds({ config = {}, episode, people = [], sponsors = [], episodeTerms = [], showTerms = [], notesFromEntities = false }) {
  const terms = new Map(); // fold -> { term, sources: [] }
  const conflicts = [], dropped = [], aliases = [];
  const glossary = [...(config.glossary || []), ...showTerms];
  const glossaryFold = new Set(glossary.map((g) => tidy(g).toLowerCase()));
  const guestHosts = new Set(people.filter((p) => p.role !== 'host').map((p) => host(p.links?.website)).filter(Boolean));
  const add = (raw, source, { detail } = {}) => {
    const term = tidy(raw);
    if (!term) return;
    const k = term.toLowerCase();
    const why = term.length < 3 ? 'shorter than 3 characters' : term.split(/\s+/).length > 6 ? 'more than 6 words'
      : /https?:\/\/|\//i.test(term) ? 'URL' : looksLikeDomain(term) && !glossaryFold.has(k) && !guestHosts.has(k) ? 'domain (not a glossary term or the guest\'s own site)' : null;
    if (why) { dropped.push({ term, source, why }); return; }
    const cur = terms.get(k);
    const tag = detail ? `${source}:${detail}` : source;
    if (!cur) { terms.set(k, { term, sources: [tag] }); return; }
    if (!cur.sources.includes(tag)) cur.sources.push(tag);
    if (cur.term === term) return;
    if (source === 'glossary') { conflicts.push({ kept: term, keptFrom: 'glossary', other: cur.term, otherFrom: cur.sources[0] }); cur.term = term; }
    else conflicts.push({ kept: cur.term, keptFrom: cur.sources.includes('glossary') ? 'glossary' : cur.sources[0], other: term, otherFrom: tag });
  };

  for (const p of people) {
    add(p.name, 'person', { detail: p.slug });
    for (const a of p.aliases || []) {
      const alias = typeof a === 'string' ? { alias: a, kind: null } : a;
      const use = SEEDED_ALIAS_KINDS.has(alias.kind);
      aliases.push({ person: p.slug, alias: alias.alias, kind: alias.kind || 'unclassified', seeded: use });
      if (use) add(alias.alias, 'person', { detail: `${p.slug}:${alias.kind}` });
    }
  }
  for (const l of visibleLinks({ episode, people, sponsors, notesFromEntities })) {
    const t = tidy(l.text);
    if (!t || CHROME.has(t.toLowerCase())) continue;
    if (looksLikeDomain(t)) { add(t, 'link'); continue; } // kept only if glossary term / guest's own site (rule in add)
    if (!isProperNoun(t)) { dropped.push({ term: t, source: 'link', why: 'not a proper noun' }); continue; }
    add(t, 'link');
  }
  for (const s of sponsors) add(s.name, 'sponsor', { detail: s.slug });
  for (const g of glossary) add(g, 'glossary');
  for (const s of episodeTerms) add(s, 'episode-seed');

  const list = [...terms.values()];
  const limit = config.seedLimit ?? null;
  return { keyterms: list.map((t) => t.term), terms: list, count: list.length, limit, overLimit: limit != null && list.length > limit, conflicts, dropped, aliases };
}

// Stable JSON (sorted keys) and its SHA-256: the job fingerprint. Same inputs -> same fingerprint -> skip.
export function canonicalJson(v) {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
export async function fingerprint(input) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalJson(input)));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Provider cost for one episode from the show's pricing table (USD per hour of audio).
export function estimateUsd(seconds, pricing, { keyterms = true, prompt = false, speakerLabels = true, speakerId = false } = {}) {
  const r = pricing?.usdPerHour || {};
  const speakerIdRate = r.speakerIdUsdPerHour ?? pricing?.speakerIdUsdPerHour ?? 0;
  const rate = (r.model || 0) + (speakerLabels ? r.speakerLabels || 0 : 0) + (keyterms ? r.keyterms || 0 : 0) + (prompt ? r.prompt || 0 : 0) + (speakerId ? speakerIdRate : 0);
  return Math.round((Number(seconds) / 3600) * rate * 10000) / 10000;
}
