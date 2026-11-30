// Per-episode transcription hints, built from data only (nothing show-specific here; the show's config supplies the
// glossary, extra seeds, prompt wording, caps and pricing).
//
// Key terms come from these sources, highest priority first. When two sources give the same term with different
// casing, the higher-priority casing wins and the conflict is logged.
//   a. episode-seed   the episode's D1 episode_terms rows (hand-picked per-episode terms: products, projects, places)
//   b. person         the episode's people: display name, aliases marked spoken/former_name (never typo/variant),
//                     and their website's domain (e.g. swizec.com)
//   c. sponsor        the episode's sponsors: name and website domain
//   d. glossary       show config transcription.glossary (show-wide terms)
//   e. link           the episode notes' link texts (<= 6 words) and domains written as link text
//   f. title          uncommon words from the episode title
// Then: drop terms under 3 characters, longer than 6 words, or URLs; drop ordinary English words mined from e/f;
// dedupe case-insensitively. The episode description is NOT a key-term source: it becomes the context prompt.
import { COMMON_WORDS } from './common-words.js';

export const SOURCES = ['episode-seed', 'person', 'sponsor', 'glossary', 'link', 'title'];
export const SEEDED_ALIAS_KINDS = new Set(['spoken', 'former_name']);
export const ALIAS_KINDS = ['spoken', 'former_name', 'typo', 'variant'];
const MAX_TERMS = 1000;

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
const SKIP_HOSTS = /(^|\.)(twitter\.com|x\.com|github\.com|youtube\.com|youtu\.be|amzn\.to|amazon\.com|google\.com|wikipedia\.org|medium\.com|linkedin\.com|instagram\.com|facebook\.com|t\.co|bit\.ly|goo\.gl|dev\.to)$/;
const looksLikeDomain = (s) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(s);
const isCommon = (term) => term.split(/\s+/).every((w) => COMMON_WORDS.has(w.toLowerCase().replace(/[^a-z']/g, '')) || w.length < 3);

// Links in notes HTML: [{ href, text }].
export function notesLinks(html) {
  const out = [];
  for (const m of String(html || '').matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) out.push({ href: decode(m[1]), text: tidy(m[2]) });
  return out;
}

export function buildSeeds({ config = {}, episode, people = [], sponsors = [], episodeTerms = [] }) {
  const terms = new Map(); // fold -> { term, sources: [] }
  const conflicts = [], dropped = [], aliases = [];
  const add = (raw, source, { mined = false, detail } = {}) => {
    const term = tidy(raw);
    const why = !term ? null : term.length < 3 ? 'shorter than 3 characters' : term.split(/\s+/).length > 6 ? 'more than 6 words'
      : /https?:\/\//i.test(term) ? 'URL' : mined && !looksLikeDomain(term) && isCommon(term) ? 'common words' : null;
    if (!term) return;
    if (why) { dropped.push({ term, source, why }); return; }
    const k = term.toLowerCase();
    if (mined && !k.includes(' ') && !terms.has(k) && [...terms.keys()].some((t) => t.split(/[\s.]+/).includes(k))) { dropped.push({ term, source, why: 'already inside a term' }); return; }
    const cur = terms.get(k);
    const tag = detail ? `${source}:${detail}` : source;
    if (!cur) { terms.set(k, { term, sources: [tag] }); return; }
    if (!cur.sources.includes(tag)) cur.sources.push(tag);
    if (cur.term !== term) conflicts.push({ kept: cur.term, keptFrom: cur.sources[0], other: term, otherFrom: tag });
  };

  for (const s of episodeTerms) add(s, 'episode-seed');
  for (const p of people) {
    add(p.name, 'person', { detail: p.slug });
    for (const a of p.aliases || []) {
      const alias = typeof a === 'string' ? { alias: a, kind: null } : a;
      const use = SEEDED_ALIAS_KINDS.has(alias.kind);
      aliases.push({ person: p.slug, alias: alias.alias, kind: alias.kind || 'unclassified', seeded: use });
      if (use) add(alias.alias, 'person', { detail: `${p.slug}:${alias.kind}` });
    }
    const h = host(p.links?.website);
    if (h && !SKIP_HOSTS.test(h)) add(h, 'person', { detail: `${p.slug}:website` });
  }
  for (const s of sponsors) {
    add(s.name, 'sponsor', { detail: s.slug });
    const h = host(s.url);
    if (h && !SKIP_HOSTS.test(h)) add(h, 'sponsor', { detail: `${s.slug}:website` });
  }
  for (const g of config.glossary || []) add(g, 'glossary');
  for (const l of notesLinks(episode.notesHtml)) {
    if (!l.text || /^https?:\/\//i.test(l.text) || /[@"“”|]/.test(l.text)) continue;
    add(l.text, 'link', { mined: true });
  }
  const title = tidy(String(episode.title || '').replace(/^\d+\s*:\s*/, ''));
  for (const w of title.split(/[\s,:;!?()"“”]+/)) {
    if (w.length >= 3 && (/[A-Z].*[A-Z]|\d|\./.test(w.slice(1)) || !COMMON_WORDS.has(w.toLowerCase()))) add(w, 'title', { mined: true });
  }

  let list = [...terms.values()];
  if (list.length > MAX_TERMS) { for (const t of list.slice(MAX_TERMS)) dropped.push({ term: t.term, source: t.sources[0], why: 'over 1000 terms' }); list = list.slice(0, MAX_TERMS); }
  return { keyterms: list.map((t) => t.term), terms: list, conflicts, dropped, aliases, prompt: contextPrompt({ config, episode, people }) };
}

const words = (s, n) => { const w = String(s).split(/\s+/).filter(Boolean); return w.length > n ? `${w.slice(0, n).join(' ')}…` : w.join(' '); };
const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

// The episode description as a short contextual prompt (AssemblyAI: describe the audio in plain sentences;
// detailed prompts are 20-50 words; limit 1,500 words). Names are listed so the model knows who is speaking.
export function contextPrompt({ config = {}, episode, people = [] }) {
  const show = config.contextName || 'A podcast';
  const hosts = people.filter((p) => p.role === 'host').map((p) => p.name);
  const guests = people.filter((p) => p.role !== 'host').map((p) => p.name);
  const title = tidy(String(episode.title || '').replace(/^\d+\s*:\s*/, ''));
  const who = hosts.length && guests.length ? ` ${andList(hosts)} talks with ${andList(guests)}.` : hosts.length ? ` Hosted by ${andList(hosts)}.` : '';
  const about = stripTags(episode.summary || '').replace(/\s+/g, ' ').trim();
  return `${show} episode ${episode.number}: "${title}".${who}${about ? ` ${words(about, config.promptSummaryWords || 60)}` : ''}`.trim();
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
export function estimateUsd(seconds, pricing, { keyterms = true, prompt = true, speakerLabels = true } = {}) {
  const r = pricing?.usdPerHour || {};
  const rate = (r.model || 0) + (speakerLabels ? r.speakerLabels || 0 : 0) + (keyterms ? r.keyterms || 0 : 0) + (prompt ? r.prompt || 0 : 0);
  return Math.round((Number(seconds) / 3600) * rate * 10000) / 10000;
}
