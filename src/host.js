import { SHOWS, resolveHost } from '../shows/index.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

// Request URL -> { show, envName, env, role } (shows/index.js resolveHost), or null for an unknown host.
// Under `astro dev` only, localhost serves the first show's staging environment (noindex, itunes:block) over plain
// http, with site and media links pointing back at the dev server. Vite replaces import.meta.env.DEV with `false`
// in the production build, so that branch is removed from the deployed Worker and a forged Host header cannot reach it.
export function resolveRequestHost(url) {
  if (import.meta.env.DEV && LOCAL_HOSTS.has(url.hostname)) {
    const show = SHOWS[0];
    const env = { ...show.environments.staging, siteOrigin: url.origin, mediaOrigin: `${url.origin}/media`, indexable: false };
    return { show, envName: 'local', env: { ...env, name: 'local', block: true, local: true }, role: 'site+media' };
  }
  return resolveHost(url.hostname);
}
