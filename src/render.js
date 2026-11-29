import { esc } from './xml.js';
import { mediaUrl, episodePath, feedUrl, imageUrl } from './urls.js';

const isoDuration = (s) => `PT${Math.floor(s / 3600) ? Math.floor(s / 3600) + 'H' : ''}${Math.floor((s % 3600) / 60)}M${s % 60}S`;
const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;

// Canonical URLs always use the production origin so staging never competes with it.
const canonicalOrigin = (show) => show.environments.production.siteOrigin;

function series(show, env) {
  return {
    '@type': 'PodcastSeries',
    '@id': `${canonicalOrigin(show)}/#series`,
    name: show.title,
    description: show.description,
    url: `${canonicalOrigin(show)}/`,
    image: imageUrl(show, show.environments.production),
    webFeed: feedUrl(show, show.environments.production),
    author: { '@type': 'Person', name: show.author },
    inLanguage: show.language,
  };
}

function layout(show, env, { title, description, path, body, ld, image }) {
  const canonical = `${canonicalOrigin(show)}${path}`;
  return `<!doctype html>
<html lang="${esc(show.language.split('-')[0])}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(canonical)}">
<link rel="alternate" type="application/rss+xml" title="${esc(show.title)}" href="${esc(feedUrl(show, env))}">
${env.indexable ? '' : '<meta name="robots" content="noindex, nofollow">\n'}<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${esc(image || imageUrl(show, env))}">
<meta name="twitter:card" content="summary">
<link rel="icon" href="${esc(imageUrl(show, env))}">
${jsonLd({ '@context': 'https://schema.org', ...ld })}
<style>
:root{color-scheme:light dark;--fg:#111;--bg:#fff;--mut:#666;--acc:#087ea4}
@media (prefers-color-scheme:dark){:root{--fg:#eee;--bg:#111;--mut:#999;--acc:#58c4dc}}
*{box-sizing:border-box}body{margin:0;font:17px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:var(--fg);background:var(--bg)}
main,header,footer{max-width:46rem;margin:0 auto;padding:1rem 1.25rem}
header{display:flex;gap:1rem;align-items:center;border-bottom:1px solid #8883}
header img{width:56px;height:56px;border-radius:8px}header a{color:inherit;text-decoration:none;font-weight:700;font-size:1.25rem}
a{color:var(--acc)}h1{line-height:1.2}.meta{color:var(--mut);font-size:.9rem}
ol.eps{list-style:none;padding:0}ol.eps li{padding:.6rem 0;border-bottom:1px solid #8882}
audio{width:100%;margin:1rem 0}.notes img{max-width:100%}nav.sub a{margin-right:1rem}
footer{color:var(--mut);font-size:.85rem;border-top:1px solid #8883}
</style>
</head>
<body>
<header><a href="/"><img src="${esc(imageUrl(show, env))}" alt="" width="56" height="56"></a><a href="/">${esc(show.title)}</a></header>
<main>
${body}
</main>
<footer><a href="${esc(feedUrl(show, env))}">RSS feed</a>${show.links?.applePodcasts ? ` · <a href="${esc(show.links.applePodcasts)}">Apple Podcasts</a>` : ''} · ${esc(show.copyright)}</footer>
</body>
</html>`;
}

const epItem = (e) => `<li><a href="${episodePath(e)}">${esc(e.title)}</a><div class="meta">${fmtDate(e.publishedAt)} · ${esc(e.duration)}</div></li>`;

export function homePage(show, env, episodes) {
  const body = `<h1>${esc(show.title)}</h1>
<p>${esc(show.description)}</p>
<nav class="sub"><a href="${esc(feedUrl(show, env))}">Subscribe via RSS</a>${show.links?.applePodcasts ? `<a href="${esc(show.links.applePodcasts)}">Apple Podcasts</a>` : ''}${show.links?.overcast ? `<a href="${esc(show.links.overcast)}">Overcast</a>` : ''}<a href="/episodes">All episodes</a></nav>
${episodes[0] && episodes[0].audioKey ? `<h2>Latest: <a href="${episodePath(episodes[0])}">${esc(episodes[0].title)}</a></h2>
<audio controls preload="none" src="${esc(mediaUrl(env, episodes[0].audioKey))}"></audio>
<p class="meta"><a href="${esc(mediaUrl(env, episodes[0].audioKey))}" download>Download MP3</a></p>` : ''}
<h2>Latest episodes</h2>
<ol class="eps">${episodes.slice(0, 10).map(epItem).join('')}</ol>
<p><a href="/episodes">See all ${episodes.length} episodes →</a></p>`;
  return layout(show, env, { title: show.title, description: show.description, path: '/', body, ld: series(show, env) });
}

export function episodesPage(show, env, episodes) {
  const body = `<h1>All episodes</h1><ol class="eps">${episodes.map(epItem).join('')}</ol>`;
  return layout(show, env, { title: `Episodes | ${show.title}`, description: `All ${episodes.length} episodes of ${show.title}.`, path: '/episodes', body, ld: series(show, env) });
}

export function episodePage(show, env, e) {
  const prod = show.environments.production;
  const path = episodePath(e);
  const ld = {
    '@type': 'PodcastEpisode',
    '@id': `${canonicalOrigin(show)}${path}`,
    url: `${canonicalOrigin(show)}${path}`,
    name: e.title,
    episodeNumber: e.number,
    datePublished: e.publishedAt,
    timeRequired: isoDuration(e.durationSeconds),
    description: e.summary || e.subtitle || '',
    image: imageUrl(show, prod, e),
    associatedMedia: { '@type': 'MediaObject', contentUrl: mediaUrl(prod, e.audioKey), encodingFormat: e.audioType, contentSize: String(e.audioBytes), duration: isoDuration(e.durationSeconds) },
    partOfSeries: series(show, env),
  };
  const body = `<article>
<h1>${esc(e.title)}</h1>
<div class="meta">Episode ${e.number} · ${fmtDate(e.publishedAt)} · ${esc(e.duration)}</div>
<audio controls preload="none" src="${esc(mediaUrl(env, e.audioKey))}"></audio>
<p class="meta"><a href="${esc(mediaUrl(env, e.audioKey))}" download>Download MP3</a>${e.transcriptHtml ? ` · <a href="${path}/transcript">Read the transcript</a>` : ''}</p>
<div class="notes">${e.contentHtml || e.descriptionHtml || ''}</div>
</article>`;
  return layout(show, env, { title: `${e.title} | ${show.title}`, description: (e.summary || e.subtitle || show.description).slice(0, 300), path, body, ld, image: imageUrl(show, env, e) });
}

export function transcriptPage(show, env, e) {
  const path = `${episodePath(e)}/transcript`;
  const body = `<article><h1>Transcript: ${esc(e.title)}</h1><p class="meta"><a href="${episodePath(e)}">← Back to the episode</a></p><div class="notes">${e.transcriptHtml}</div></article>`;
  return layout(show, env, { title: `Transcript: ${e.title} | ${show.title}`, description: `Transcript of ${e.title}`, path, body, ld: { '@type': 'WebPage', name: `Transcript: ${e.title}`, about: { '@id': `${canonicalOrigin(show)}${episodePath(e)}` } } });
}

export function notFoundPage(show, env) {
  return layout(show, env, { title: `Not found | ${show.title}`, description: show.description, path: '/404', body: '<h1>Not found</h1><p><a href="/episodes">Browse all episodes</a></p>', ld: series(show, env) });
}

export function sitemap(show, env, episodes) {
  const base = env.siteOrigin;
  const urls = [
    { loc: `${base}/`, lastmod: episodes[0]?.publishedAt },
    { loc: `${base}/episodes`, lastmod: episodes[0]?.publishedAt },
    ...episodes.flatMap((e) => [
      { loc: `${base}${episodePath(e)}`, lastmod: e.publishedAt },
      ...(e.transcriptHtml ? [{ loc: `${base}${episodePath(e)}/transcript`, lastmod: e.publishedAt }] : []),
    ]),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod.slice(0, 10)}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
}

export function robots(show, env) {
  return env.indexable ? `User-agent: *\nAllow: /\nSitemap: ${env.siteOrigin}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n';
}
