# janakan.xyz

My personal site: a 3D galaxy of the companies I build, with an AI guide.
Built with Astro + three.js, hosted on Cloudflare Pages, no cookies.

## Edit content
Everything lives in Git:

| What | Where |
|---|---|
| One file per company | `src/content/companies/*.md` |
| Testimonials | `src/content/testimonials/*.md` |
| Perks / referral links | `src/data/perks.json` (add an object to add a perk) |
| Headline, Now, numbers, contact, skills | `src/data/site.json` |
| Where each star sits in the galaxy, intro story lines | `src/pages/index.astro` (top of the file) |

Fields marked `todo:` in a company file list what's still missing. They are never shown on the site.

## Run locally
```bash
npm install
npm run dev
```
The AI chat needs Cloudflare Functions, so in `npm run dev` it shows its offline message.
To test it locally: `npm run build && npx wrangler pages dev` with `ANTHROPIC_API_KEY` in a `.dev.vars` file (git-ignored).

## Deploy (Cloudflare Pages)
1. Cloudflare dashboard → Workers & Pages → Create → Pages → connect this GitHub repo.
2. Build command `npm run build`, output directory `dist`.
3. Settings → Variables and Secrets → add secret `ANTHROPIC_API_KEY`.
4. Custom domains → add `janakan.xyz`.
5. Optional: Security → WAF → a rate-limiting rule on `/api/chat`.

## How the home page works
- `src/components/experience/scene.ts`: the three.js galaxy (particle cloud, star nodes, camera moves).
- `src/components/experience/app.ts`: the gate, the story, the tour, progress, sound and chat.
- `functions/api/chat.ts`: streams answers from Claude, grounded only in `/knowledge.json` (built from the content files).
- Without WebGL or JavaScript, visitors get a plain list of everything instead.
