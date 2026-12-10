import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { execFileSync } from 'node:child_process';
import { copyFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// The files each page's words come from. A page's <lastmod> in the sitemap is the last time one of
// them changed, so shared layout tweaks don't make every page look new to search engines.
const SOURCES = {
  '/': ['src/pages/index.astro', 'src/data', 'src/content'],
  '/about/': ['src/pages/about.astro', 'src/data/site.json', 'src/content/testimonials'],
  '/companies/': ['src/pages/companies/index.astro', 'src/content/companies'],
  '/now/': ['src/pages/now.astro', 'src/data/site.json'],
  '/perks/': ['src/pages/perks.astro', 'src/content/perks'],
  '/contact/': ['src/pages/contact.astro', 'src/data/site.json'],
  '/privacy/': ['src/pages/privacy.astro'],
  '/sitemap/': ['src/pages/sitemap.astro', 'src/content/companies', 'src/data/site.json'],
};

function sourcesOf(pathname) {
  const company = pathname.match(/^\/companies\/([^/]+)\/$/);
  if (company) return [`src/content/companies/${company[1]}.md`];
  return SOURCES[pathname] ?? ['src/pages'];
}

function git(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

/** When a page last changed: now if its files have uncommitted edits, else its last commit. */
function lastmod(pathname) {
  const files = sourcesOf(pathname);
  if (git(['status', '--porcelain', '--', ...files])) return new Date().toISOString();
  return git(['log', '-1', '--format=%cI', '--', ...files]) || undefined;
}

// Search engines look for /sitemap.xml first, so the sitemap is also written there.
const sitemapAtRoot = {
  name: 'sitemap-at-root',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      const out = fileURLToPath(dir);
      const parts = (await readdir(out)).filter((f) => /^sitemap-\d+\.xml$/.test(f));
      // one part holds the whole list; more than one needs the index that points to them
      await copyFile(`${out}/${parts.length === 1 ? parts[0] : 'sitemap-index.xml'}`, `${out}/sitemap.xml`);
    },
  },
};

export default defineConfig({
  site: 'https://janakan.xyz',
  integrations: [
    sitemap({
      serialize(item) {
        const date = lastmod(new URL(item.url).pathname);
        if (date) item.lastmod = date;
        return item;
      },
    }),
    sitemapAtRoot,
  ],
  trailingSlash: 'ignore',
});
