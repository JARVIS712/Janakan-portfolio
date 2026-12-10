import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://janakan.xyz',
  integrations: [sitemap()],
  trailingSlash: 'ignore',
});
