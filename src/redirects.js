// Legacy URL handling. Returns { location, status } or null.
// Patterns were collected from the live Simplecast site, its sitemap and the Wayback Machine
// (docs/redirects.csv has the full table with evidence).
export function legacyRedirect(show, pathname, episodeNumbers) {
  const r = show.legacyRedirects || {};
  if (r.exact && r.exact[pathname]) return { location: r.exact[pathname], status: 301 };
  if (r.external && r.external[pathname]) return { location: show.links[r.external[pathname]], status: 302 };

  let m;
  // Simplecast "legacy" site (2018–2019): /123
  if ((m = pathname.match(/^\/(\d+)\/?$/)) && episodeNumbers.has(+m[1])) return { location: `/episodes/${+m[1]}`, status: 301 };
  // Simplecast v2 site (2020–2021): /episodes/123-XHRPTLZZ  and trailing slashes / transcripts
  if ((m = pathname.match(/^\/episodes\/(\d+)-[A-Za-z0-9_-]+(\/transcript)?\/?$/)) && episodeNumbers.has(+m[1])) {
    return { location: `/episodes/${+m[1]}${m[2] ? '#transcript' : ''}`, status: 301 };
  }
  if ((m = pathname.match(/^\/episodes\/(\d+)\/transcript\/?$/)) && episodeNumbers.has(+m[1])) {
    return { location: `/episodes/${+m[1]}#transcript`, status: 301 };
  }
  if ((m = pathname.match(/^\/episodes\/(\d+)\/$/)) && episodeNumbers.has(+m[1])) return { location: `/episodes/${+m[1]}`, status: 301 };
  // /p/episode-12/125/ (seen once in 2020)
  if (/^\/p\//.test(pathname)) return { location: '/episodes', status: 301 };
  // WordPress era (2008–2016): dated posts, their /feed/, tags, categories, authors, uploads
  if (/^\/\d{4}\/\d{2}\/(\d{2}\/)?[^/]+\/feed\/?$/.test(pathname)) return { location: '/feed.xml', status: 301 };
  if (/^\/\d{4}\/\d{2}\/(\d{2}\/)?([^/]+\/?)?$/.test(pathname)) return { location: '/episodes', status: 301 };
  if (/^\/(tag|category|author)\/[^/]+\/?$/.test(pathname)) return { location: '/episodes', status: 301 };
  if (/^\/wp-content\/uploads\/.+\.mp3$/i.test(pathname)) return { location: '/episodes', status: 301 };
  return null;
}

// WordPress ?p=N permalinks
export function legacyQueryRedirect(url) {
  if (url.pathname === '/' && /^\d+$/.test(url.searchParams.get('p') || '')) return { location: '/episodes', status: 301 };
  return null;
}
