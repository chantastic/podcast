import { esc } from './xml.js';
import { episodePath } from './urls.js';

// sitemap.xml and robots.txt (served by src/edge.js, unchanged from the pre-Astro renderer).
export function sitemap(show, env, episodes, { people = [], sponsors = [] } = {}) {
  const base = env.siteOrigin;
  const urls = [
    { loc: `${base}/`, lastmod: episodes[0]?.publishedAt },
    { loc: `${base}/episodes`, lastmod: episodes[0]?.publishedAt },
    ...episodes.flatMap((e) => [
      { loc: `${base}${episodePath(e)}`, lastmod: e.publishedAt },
      ...((e.hasTranscript || e.transcriptHtml) ? [{ loc: `${base}${episodePath(e)}/transcript`, lastmod: e.publishedAt }] : []),
    ]),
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
