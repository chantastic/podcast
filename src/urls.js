// All URLs derive from the show config + environment; nothing show-specific is hardcoded here.
export const mediaUrl = (env, key) => `${env.mediaOrigin}/${key.split('/').map(encodeURIComponent).join('/')}`;
export const episodePath = (ep) => `/episodes/${ep.slug}`;
export const episodeUrl = (env, ep) => `${env.siteOrigin}${episodePath(ep)}`;
export const feedUrl = (show, env) => `${env.siteOrigin}${show.feedPath}`;
// A person's photo: hotlinked (image_url, their GitHub avatar) or our R2 copy (image_key). null when none.
export const personImageUrl = (env, p) => p?.imageUrl || (p?.imageKey ? mediaUrl(env, p.imageKey) : null);
export const imageUrl = (show, env, ep) => mediaUrl(env, (ep && ep.imageKey) || show.image.key);
// Absolute links to a show's old hostnames (show.legacyHosts) inside show notes point at the canonical
// production origin instead. Paths are kept, so legacy paths resolve through the redirect table.
// The stored episode records stay verbatim; this runs at render time (feed and pages).
export function canonicalizeLinks(show, html) {
  if (!html || !show.legacyHosts?.length) return html;
  const hosts = show.legacyHosts.map((h) => h.replace(/[.]/g, '\\.')).join('|');
  return html.replace(new RegExp(`https?://(?:${hosts})(?=[/"'<\\s]|$)`, 'g'), show.environments.production.siteOrigin);
}
