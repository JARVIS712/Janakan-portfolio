# janakan.xyz: Build Plan (v2)

**What the site is:** the personal site of Janakan, a founder. It is tied to his company and shows his **founder and startup-building skills**.
**What it shows:** **companies, not projects.** For every company: what Janakan built, the decisions he made and the results.
**Theme:** **the Milky Way.** You are a visitor drifting through Janakan's galaxy. Each company is a star system.
**Inspiration:** [kerago.co](https://kerago.co/). We use its idea of "a 3D mind you fly through, with a plain list fallback and an AI chat". The look and the words are original.

---

## 1. The core idea: "The Janakan Galaxy"

| Galaxy object | What it represents |
|---|---|
| **Galactic core** (bright centre) | Janakan: who he is, what he's building now, the current company |
| **Star systems** on the spiral arms | **Companies**: one system for each company founded, co-founded or helped build |
| **Planets** orbiting a star | What he did there: product, team, fundraising, growth, design, sales, partnerships |
| **Moons / satellites** | Key results: metrics, launches, clients, awards |
| **Spiral-arm position** | Time: the oldest companies sit on the outer arm, the newest closest to the core |
| **Star size / brightness** | Scale or impact: team size, revenue, users or years (whatever is true and can be shared) |
| **Constellation lines** | Skills that carry across companies (for example "0→1 product" links three systems) |
| **Nebula** | Ventures that are in progress or still ideas (`/now`) |
| **Comet** | The AI chat: "Ask the galaxy" |

**Visitor flow**
1. **Load:** a starfield fades in with the line "Mapping the galaxy…". On the first visit only, a 5-second intro (skippable) zooms in from deep space to the Milky Way.
2. **Home:** a slowly rotating 3D galaxy. Hovering a star shows the company name, Janakan's role and the years. Clicking it flies the camera into that star system.
3. **Inside a system:** planets orbit, each labelled with what he did. A side panel slides in with the company story. "Back to galaxy" zooms out again.
4. **"Flatten" toggle:** switches to a 2D timeline or list view. This is the default on mobile when the device is low-powered, for `prefers-reduced-motion`, and when JavaScript is off.
5. **Ask the galaxy:** the chat is always available in the corner and answers questions about any company.

---

## 2. Sitemap

```
/                        Galaxy (3D) + list fallback, plus a founder summary below the fold
/companies/              All companies (timeline: "The journey")
/companies/[slug]/       One company: the full story (2D, readable, good for SEO)
/about/                  Janakan: founder story, operating principles, education, skills
/now/                    What I'm building right now (current company + nebula ideas)
/writing/ (optional)     Notes on building startups
/contact/                Contact: investors, partners, hiring, press
/privacy/                Short privacy note (also explains the chat)
/404                     "Lost in space"
```

### Home (below the galaxy, plain HTML)
1. **Hero line:** "Founder. I build companies from zero." (draft wording), plus the current company with a link to it.
2. **Founder in numbers:** companies founded · years building · people hired · customers or users served · money raised (only real numbers you are happy to share).
3. **The journey:** a horizontal timeline of companies.
4. **How I build companies:** 4–5 founder principles (for example *Find the pain → Ship small → Sell before scaling → Hire slowly → Build systems*).
5. **What people say:** co-founders, investors, team members, clients.
6. **CTA:** "Building something? Let's talk."

### Company page template (`/companies/[slug]/`), which replaces the "case study"
- **Header:** logo, name, one-line description, **role** (Founder / Co-founder / CEO…), **years**, **status** (Active · Acquired · Exited · Closed · Advisor), website link
- **Key facts strip:** industry · stage · team size · location · funding (each one optional)
- **The problem we saw**
- **What I built:** grouped by area, and these groups are the "planets":
  - Product · Team & culture · Go-to-market & sales · Brand & design · Operations · Fundraising & finance
- **Milestones:** a mini timeline (founded, first client, first hire, launch, funding, exit…)
- **Results:** 2–4 headline metrics
- **What I learned:** the founder reflection, honest and short
- **Next company →** (moves along the spiral arm)

---

## 3. Visual direction: Milky Way

- **Background:** deep space `#05060A` → `#0B0E1A`, with a subtle noise texture.
- **Starlight:** warm white `#F5F1E8` (text), cool white `#DCE6FF`.
- **Galaxy accents:** core gold `#FFC870`, nebula violet `#7B5CFF`, hydrogen pink `#FF5C8A`, ion blue `#4FC3F7`. Each company gets its own star colour.
- **Type:**
  - Display: *Space Grotesk*, or *Unbounded* for a bolder look.
  - Body: *Inter*.
  - Mono for data labels: *JetBrains Mono*, used for coordinates such as "RA 17h45m · founded 2019".
- **UI style:** a "mission control" layer. Thin 1px lines, small uppercase mono labels, glass panels (`backdrop-filter: blur`) floating over space.
- **Motion:**
  - Slow galaxy rotation and a camera that eases when it flies to a system.
  - Faint parallax of stars on scroll.
  - The page always stays readable.
  - Everything respects `prefers-reduced-motion`.
- **Sound:** optional ambient hum, off by default, with a toggle.
- **Light mode:** none. The site stays dark only, which suits the theme.

---

## 4. Tech stack

| Concern | Choice |
|---|---|
| Framework | **Astro 5** (static pages; React islands only where 3D or chat need them) |
| 3D galaxy | **three.js** via **@react-three/fiber + drei**: a particle galaxy (spiral arms built with a procedural shader, around 50–80k points), bloom post-processing, and clickable star systems |
| Camera animation | **GSAP** for fly-to transitions; **Lenis** for smooth scrolling on the 2D pages |
| Styling | **Tailwind CSS v4** + CSS-variable design tokens |
| Content | **Astro Content Collections**. One MDX file per company in `src/content/companies/`, edited in Git. The same data feeds the galaxy, the pages and the AI chat. |
| AI chat | **Cloudflare Worker** → **Claude API** (streaming). The system prompt is built from the company MDX files at build time, so answers stay grounded in the site's content. Rate limits and Turnstile protect it from abuse. |
| Hosting | **Cloudflare Pages** on **janakan.xyz** (DNS on Cloudflare) |
| Analytics | Cloudflare Web Analytics (no cookies) |
| Contact form | Pages Function + Turnstile → email |
| SEO | Static company pages, OG images generated for each company (a starfield with the name), JSON-LD `Person` + `Organization` |
| Quality | `astro check`, ESLint, Playwright smoke tests, Lighthouse CI |

### Company content model (`src/content/companies/<slug>.mdx`)
```yaml
---
name: "Company name"
slug: "company"
logo: "./logo.svg"
tagline: "One line on what it does"
role: "Founder & CEO"
start: 2019-03
end: null              # null = present
status: "active"       # active | acquired | exited | closed | advisor
industry: "Design services"
location: "Colombo, Sri Lanka"
teamSize: "25"
website: "https://…"
starColor: "#FFC870"
magnitude: 3           # 1–5: star size/brightness in the galaxy
skills: ["0→1 product", "team building", "sales"]   # drives constellation lines
planets:               # what I did there
  - area: "Product"
    summary: "…"
  - area: "Team"
    summary: "…"
metrics:
  - label: "Clients"
    value: "40+"
milestones:
  - date: 2019-03
    text: "Founded"
featured: true
---
Long-form story: the problem, what I built, what I learned.
```

### Folder structure
```
src/
  components/
    galaxy/      (Galaxy.tsx, StarSystem.tsx, Planet.tsx, Constellations.tsx, CameraRig.tsx, shaders/)
    chat/        (AskTheGalaxy.tsx)
    ui/          (Nav, Footer, Timeline, MetricStrip, CompanyCard, Principles, Testimonial, CTA)
  content/
    companies/*.mdx
    testimonials/*.md
  layouts/       (Base, Company)
  pages/         (index, companies/, about, now, contact, 404)
  styles/        (tokens.css, global.css)
functions/
  api/chat.ts    (Claude proxy)
  api/contact.ts
public/          (fonts, textures, og)
```

---

## 5. Roadmap

**Phase 0: Content (you, about 1 week)**
- Send the **CV**. From it I'll draft one MDX file for each company.
- For each company: logo, years, role, status, 3–6 "what I built" points, 2–4 metrics, one lesson.
- 3–6 testimonials and a good portrait photo.

**Phase 1: Foundation and 2D site (week 1–2)**
- Scaffold Astro + Tailwind + tokens.
- Company content collection with real data from the CV.
- Pages: Home (2D version), Companies timeline, Company template, About, Now, Contact, 404.
- Static starfield background (CSS/canvas, lightweight).
- Deploy to Cloudflare Pages on janakan.xyz.

**Phase 2: 3D galaxy (week 3–4)**
- Procedural Milky Way particle galaxy with bloom.
- Companies placed on the spiral arms by date; hover labels; fly-to camera; orbiting planets.
- Constellation lines for shared skills; nebula for `/now`.
- Flatten (2D) toggle and fallbacks; performance budget (≤ 300 KB JS for the galaxy, loaded only after the page is idle, 60 fps on a mid-range laptop).

**Phase 3: AI chat (week 5)**
- Worker proxy to the Claude API, a grounded system prompt, streaming UI, suggested questions ("What did Janakan build at X?", "How does he hire?").
- Abuse protection and a privacy note.

**Phase 4: Polish**
- Intro sequence, ambient sound, OG images, accessibility audit, Lighthouse, writing section.

---

## 6. Definition of done
- Every company is readable as plain HTML, without 3D and without JavaScript.
- The galaxy runs smoothly on desktop and drops to 2D gracefully on weak devices.
- The chat only answers from the site content and says so when it doesn't know.
- Lighthouse ≥ 90 on the home page (3D) and ≥ 95 on the content pages.
- No cookies.
- Adding a company means adding one MDX file and one logo.

---

## 7. Still needed from Janakan
1. **CV** (PDF or pasted text). This is the main input.
2. **Which company is the "core"?** That is, the current company this site is tied to, with its name and website.
3. Any companies or numbers that must stay private.
4. Logos for each company (SVG preferred) and a portrait photo.
5. Is DNS for janakan.xyz already on Cloudflare?
