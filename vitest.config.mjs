import { getViteConfig } from 'astro/config';
import { fileURLToPath } from 'node:url';

// Page tests render the Astro components/pages in Node with the Container API.
// `cloudflare:workers` is replaced by an in-memory SQLite D1 built from migrations/ and the seed scripts.
export default getViteConfig(
  {
    resolve: { alias: { 'cloudflare:workers': fileURLToPath(new URL('./test/support/cloudflare-workers.js', import.meta.url)) } },
    test: { include: ['test/**/*.test.js'] },
  },
  { configFile: false, compressHTML: false, logLevel: 'warn' },
);
