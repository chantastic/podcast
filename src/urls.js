// All URLs derive from the show config + environment; nothing show-specific is hardcoded here.
export const mediaUrl = (env, key) => `${env.mediaOrigin}/${key.split('/').map(encodeURIComponent).join('/')}`;
export const episodePath = (ep) => `/episodes/${ep.slug}`;
export const episodeUrl = (env, ep) => `${env.siteOrigin}${episodePath(ep)}`;
export const feedUrl = (show, env) => `${env.siteOrigin}${show.feedPath}`;
// A person's photo: always our R2 copy (image_key, refreshed by src/jobs/person-photos.js). null when none.
export const personImageUrl = (env, p) => (p?.imageKey ? mediaUrl(env, p.imageKey) : null);
export const imageUrl = (show, env, ep) => mediaUrl(env, (ep && ep.imageKey) || show.image.key);
