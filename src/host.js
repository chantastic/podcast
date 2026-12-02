import { env as bindings } from 'cloudflare:workers';
import { SHOWS, resolveHost } from '../shows/index.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

// The first show's staging environment, served at `origin` (noindex, itunes:block), with site and media links pointing
// back at that origin. mediaFallback: a /media object missing from this Worker's R2 redirects to the production copy.
function stagingAt(origin, name, extra) {
  const show = SHOWS[0];
  const env = { ...show.environments.staging, siteOrigin: origin, mediaOrigin: `${origin}/media`, indexable: false };
  return { show, envName: name, env: { ...env, name, block: true, mediaFallback: true, ...extra }, role: 'site+media' };
}

// Request URL -> { show, envName, env, role } (shows/index.js resolveHost), or null for an unknown host.
//
// - `astro dev`: localhost serves staging over plain http (allowHttp). Vite replaces import.meta.env.DEV with `false`
//   in the production build, so that branch is removed from the deployed Worker and a forged Host header can't reach it.
// - Preview Worker (wrangler.jsonc env.preview): its workers.dev name and every per-branch/per-version preview URL
//   (`<alias>-podcast-host-preview.<subdomain>.workers.dev`) serve staging. Only that Worker has PREVIEW_HOST_SUFFIX,
//   so the production Worker never takes this branch.
export function resolveRequestHost(url) {
  if (import.meta.env.DEV && LOCAL_HOSTS.has(url.hostname)) return stagingAt(url.origin, 'local', { allowHttp: true });
  const suffix = bindings?.PREVIEW_HOST_SUFFIX;
  if (suffix && (url.hostname === suffix || url.hostname.endsWith(`-${suffix}`))) return stagingAt(url.origin, 'preview');
  return resolveHost(url.hostname);
}
