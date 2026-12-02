import { esc } from './xml.js';
import { episodePath, episodeUrl, feedUrl, mediaUrl } from './urls.js';
import { plainText } from './structured-data.js';
import { transcriptMediaKey } from './transcripts.js';
import { usableChapters, chaptersMediaKey } from './chapters.js';

// sitemap.xml and robots.txt (served by src/edge.js, unchanged from the pre-Astro renderer).
export function sitemap(show, env, episodes, { people = [], sponsors = [] } = {}) {
  const base = env.siteOrigin;
  const urls = [
    { loc: `${base}/`, lastmod: episodes[0]?.publishedAt },
    { loc: `${base}/episodes`, lastmod: episodes[0]?.publishedAt },
    ...episodes.map((e) => ({ loc: `${base}${episodePath(e)}`, lastmod: e.publishedAt })),
    ...(people.length ? [{ loc: `${base}/people`, lastmod: episodes[0]?.publishedAt }] : []),
    ...people.map((p) => ({ loc: `${base}/people/${p.slug}`, lastmod: p.lastAt })),
    ...(sponsors.length ? [{ loc: `${base}/sponsors`, lastmod: episodes[0]?.publishedAt }] : []),
    ...sponsors.map((s) => ({ loc: `${base}/sponsors/${s.slug}`, lastmod: s.lastAt })),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod.slice(0, 10)}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
}

export function robots(show, env) {
  if (env.indexable) return `User-agent: *\nAllow: /\nSitemap: ${env.siteOrigin}/sitemap.xml\n`;
  // Still hidden from search engines and directories (noindex, itunes:block, catch-all Disallow).
  // Anthropic fetchers are allowed so Claude can read the site.
  return [
    'User-agent: Claude-User',
    'Allow: /',
    '',
    'User-agent: ClaudeBot',
    'Allow: /',
    '',
    'User-agent: Claude-SearchBot',
    'Allow: /',
    '',
    'User-agent: *',
    'Disallow: /',
    '',
  ].join('\n');
}

// llms.txt (https://llmstxt.org): a Markdown map of the site for language models. One line per episode with a
// short summary, plus the machine-readable transcript (WebVTT, SRT) and chapters (Podcasting 2.0 JSON) files.
const md = (s) => String(s ?? '').replace(/([\[\]])/g, '\\$1');
const oneLine = (s, max = 280) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : t;
};
const firstParagraph = (html) => plainText(html || '').split(/\n\s*\n/)[0];

export function llmsTxt(show, env, episodes) {
  const base = env.siteOrigin;
  const L = [
    `# ${show.title}`,
    '',
    `> ${oneLine(show.description, 500)}`,
    '',
    'Each episode page has show notes, guests, sponsors, chapters and a full HTML transcript. Episodes with timed transcripts also have WebVTT and SRT caption files and a Podcasting 2.0 chapters file (JSON), linked below.',
    '',
    `- [RSS feed](${feedUrl(show, env)}): every episode with audio, notes, transcripts and chapters`,
    `- [All episodes](${base}/episodes)`,
    `- [People](${base}/people): hosts and guests, with their episodes`,
    `- [Sponsors](${base}/sponsors)`,
    '',
    '## Episodes',
    '',
  ];
  for (const e of episodes) {
    const summary = oneLine(e.transcriptSummary || e.summary || e.subtitle || firstParagraph(e.descriptionHtml));
    const date = e.publishedAt ? ` (${e.publishedAt.slice(0, 10)})` : '';
    const files = [];
    if (e.transcriptVttKey) {
      files.push(`[VTT](${mediaUrl(env, transcriptMediaKey(show, e.slug, 'vtt'))})`, `[SRT](${mediaUrl(env, transcriptMediaKey(show, e.slug, 'srt'))})`);
    }
    if (usableChapters(e.chapters).length) files.push(`[chapters](${mediaUrl(env, chaptersMediaKey(show, e.slug))})`);
    const notes = [summary, files.length ? `Transcript and chapters: ${files.join(', ')}` : ''].filter(Boolean).join(' ');
    L.push(`- [${md(e.title)}](${episodeUrl(env, e)})${date}${notes ? `: ${notes}` : ''}`);
  }
  return L.join('\n') + '\n';
}

// /.well-known/security.txt (RFC 9116). The contact comes from the show config, so Expires can roll forward
// without the file going stale: it always names the address the feed itself publishes.
export function securityTxt(show, env, now = new Date()) {
  const expires = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) + 180 * 86400e3);
  return [
    `Contact: mailto:${show.owner.email}`,
    `Expires: ${expires.toISOString().replace(/\.\d{3}Z$/, 'Z')}`,
    `Canonical: ${env.siteOrigin}/.well-known/security.txt`,
    'Preferred-Languages: en',
    '',
  ].join('\n');
}
