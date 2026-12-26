# janakan.xyz

My personal site: a 3D galaxy of the companies I build, with an AI guide.
Built with Astro + three.js, hosted as a Cloudflare Worker, no cookies.

## Edit content
Everything lives in Git:

| What | Where |
|---|---|
| One file per company | `src/content/companies/*.md` |
| Testimonials | `src/content/testimonials/*.md` |
| Perks / referral links | `src/data/perks.json` (add an object to add a perk) |
| Headline, Now, numbers, contact, skills | `src/data/site.json` |
| Where each star sits in the galaxy | `src/pages/index.astro` (top of the file) |
| Intro story captions | `src/data/story.json` (then record the narration again, see below) |
| Logo in the header | `src/assets/brand/logo.svg` |
| Favicon | `public/favicon.svg`, plus `public/favicon.ico` and `public/apple-touch-icon.png` made from it |

Fields marked `todo:` in a company file list what's still missing. They are never shown on the site.

## Run locally
```bash
npm install
npm run dev
```
The AI chat needs Cloudflare Functions, so in `npm run dev` it shows its offline message.
To test it locally: `npm run build:worker && npx wrangler dev` with `ROAR_API_KEY` in a `.dev.vars` file (git-ignored).

## Analytics
The production site uses cookieless PostHog analytics. The Cloudflare Worker supplies `PUBLIC_POSTHOG_PROJECT_TOKEN` (public project token) and `PUBLIC_POSTHOG_HOST` (ingestion host) at runtime. Wrangler preserves both variables across deployments with `keep_vars = true`. A fresh checkout needs no local analytics settings. Static builds can use the same variables in `.env` as a fallback. Analytics stays off without these settings, on preview hosts, or when the browser sends Do Not Track.

## Deploy (Cloudflare Worker)
The whole site is packed into one Worker (`scripts/build-worker.mjs` → `worker/index.ts`), which also serves `/api/chat`.

```bash
npm run deploy
```
Needs `CLOUDFLARE_API_TOKEN` (Workers Scripts edit) and `CLOUDFLARE_ACCOUNT_ID` in the environment.

Secrets, set once with `npx wrangler secret put <NAME>`:
- `ROAR_API_KEY`: Roar AI key for the chat (capped at $10/month in the Roar console).
- `ROAR_BASE_URL`: optional, defaults to `https://api.roar-ai.com/v1`.
- `CHAT_MODEL`: optional, defaults to `claude-haiku-5-5`. Any chat model from Roar's model list works.

Custom domain: Workers & Pages → janakan-xyz → Settings → Domains & Routes → add `janakan.xyz` and `www.janakan.xyz`.

## How the home page works
- `src/components/experience/scene.ts`: the three.js scene: camera moves, story steps, labels, picking.
- `src/components/experience/shapes.ts`: star positions for the galaxy, portrait, globe, wireframes and brain.
- `src/components/experience/intro.ts`: Earth lighting, the Colombo beacon and neural pulses. The globe uses [Blue Marble](https://science.nasa.gov/svs/blue-marble-a-seamless-image-mosaic-of-the-earth-wms/) imagery courtesy of Reto Stöckli (NASA/GSFC), compressed to WebP.
- `src/components/experience/stars.ts`: the star particles that morph between shapes on the GPU.
- `src/components/experience/galaxy-fx.ts`: the galaxy's glow, dust lanes, core, satellite galaxies and sky.
- `src/components/experience/systems.ts`: the solar systems and the "Now" nebula.
- `src/components/experience/ship.ts`: the "You" ship, a small Enterprise built from simple shapes, with its warp jump and transporter shimmer.
- `src/scripts/glass.ts`: the light and press bounce on the liquid-glass buttons.
- `scripts/portrait-map.mjs`: turns `src/assets/photos/portrait-front.jpg` into `public/xp/portrait-map.jpg`, which the face in the intro is drawn from. Run `node scripts/portrait-map.mjs` after changing the photo.
- `src/data/story.json`: the intro captions, camera poses and company cues in seconds from the start of the line. Playback follows the audio cuts in `narration.json`, with `ms` as a fallback. Recheck cues after recording a new take.
- The entire intro uses Janakan’s ElevenLabs voice clone on Eleven v4 with an upbeat delivery and manual pitch and pacing edits. Regenerating the narration replaces this mix.
- `scripts/narration.mjs`: records the intro narration with ElevenLabs (voice `OkwIrAw0uKLr2HXBuqKZ`, Janakan, cloned voice) into `src/assets/voice/narration.mp3`, and saves where each caption's line starts and ends in `src/data/narration.json`. It needs `ELEVENLABS_API_KEY` in your environment or in `.env`. Run `node scripts/narration.mjs` after editing a caption: until you do, the story plays without the voice.
- `scripts/sound-effects.mjs`: makes the click sounds with ElevenLabs' sound effects model (`tap`, `open`, `close`, `enter` in `src/assets/sfx/`), trims them and sets their level under the narration. Each sound's description, length and level is at the top of the script. `node scripts/sound-effects.mjs open` makes just one again. They play only while sound is on.
- `scripts/hum-loop.py`: makes the background hum from a long ambient track: `python3 scripts/hum-loop.py <track> [start-seconds]`. It finds a loop of about a minute whose end lines up with its start, crossfades the seam and writes `src/assets/hum/hum.m4a` (about 320 KB) and `hum.json`. It needs ffmpeg and numpy. The current hum is the 396 + 639 + 963 Hz track, from 50:10 in.
- `src/components/experience/app.ts`: the gate, the story, the tour, progress, sound, the volume slider and chat. The volume is kept in this device's local storage.
- `functions/api/chat.ts`: streams answers via Roar AI, grounded only in `/knowledge.json` (built from the content files).
- Without WebGL or JavaScript, visitors get a plain list of everything instead.

## Star Trek easter eggs
Once the galaxy is open, type one of these anywhere on the home page (outside a text box) or send it in the chat:
- **engage** or **warp**: the camera swings behind the ship, it jumps to warp towards the core and drops back in a few seconds later. At the start screen, "engage" opens the galaxy.
- **beam me up** (or **energize**): flies to the ship and plays a transporter shimmer.
- **make it so**: starts the guided tour.
- **red alert**: the screen pulses red three times.
- **live long and prosper**: answers "Peace and long life."

Also hidden: NCC-1701 on the saucer and at the foot of the "You" panel, a stardate when you hover the Colombo time in the footer, "It's dead, Jim" on the 404 page, and a greeting in the browser console that hints at "engage". The chat confirms the ship is an Enterprise if someone asks. All of it is written from scratch: no Star Trek models, sounds, music or logos.

## Sitemap

Submit `https://janakan.xyz/sitemap-index.xml` to Google Search Console. The HTML sitemap and `robots.txt` point to that index. Astro generates its child files with page URLs and dates from Git history. The source paths for each date are in `astro.config.mjs`. The build also keeps `/sitemap.xml` available for existing readers. Visitors can browse `/sitemap/`. The workers.dev preview sends `X-Robots-Tag: noindex`.
