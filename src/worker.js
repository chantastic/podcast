// Worker entry. Non-HTML requests (feed, media, redirects, robots, sitemap) are answered by src/edge.js
// exactly as before Astro; HTML routes are handed to Astro (src/pages) through the Cloudflare adapter.
import { handle } from '@astrojs/cloudflare/handler';
import { handleEdge } from './edge.js';
import { globalHeaders, withHeaders } from './security.js';
import { runScheduled } from './jobs/index.js';

export default {
  async fetch(request, env, ctx) {
    const res = (await handleEdge(request, env, ctx)) ?? (await handle(request, env, ctx));
    return withHeaders(res, globalHeaders(new URL(request.url)));
  },
  // Cron triggers (wrangler.jsonc "triggers") run jobs in src/jobs/ that set a cron. None does today.
  async scheduled(controller, env, ctx) {
    await runScheduled(controller, env, ctx);
  },
};
