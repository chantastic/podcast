// All URLs derive from the show config + environment; nothing show-specific is hardcoded here.
export const mediaUrl = (env, key) => `${env.mediaOrigin}/${key.split('/').map(encodeURIComponent).join('/')}`;
export const episodePath = (ep) => `/episodes/${ep.slug}`;
export const episodeUrl = (env, ep) => `${env.siteOrigin}${episodePath(ep)}`;
export const feedUrl = (show, env) => `${env.siteOrigin}${show.feedPath}`;
export const imageUrl = (show, env, ep) => mediaUrl(env, (ep && ep.imageKey) || show.image.key);
