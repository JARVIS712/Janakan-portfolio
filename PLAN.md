# Janakan — Personal Portfolio: Build Plan

Inspiration: [kerago.co](https://kerago.co/), the studio site of a solo designer. We borrow its **ideas and structure**, not its look, copy or branding. The result should feel like Janakan's own site.

---

## 1. What to take from kerago.co

| Kerago idea | How we adapt it |
|---|---|
| Homepage as an interactive "mind" (3D constellation of nodes you fly to) | **"Work map"**: a lighter 2D/2.5D field of project nodes linked by skill (UX, UI, design systems, branding…). Hover shows a preview; click opens the case study. A plain list version sits underneath for accessibility, reduced motion and mobile. |
| Short intro with "Skip intro" | 3–4 second typed intro line, skippable, shown only on the first visit (stored in `sessionStorage`). |
| Embedded "Ask Ridin" AI chat | Optional, phase 3: **"Ask about my work"**, a small chat that answers from the case-study content only. |
| Clean four-link nav plus one accent CTA | `Work · Services · About · Contact` plus a **"Let's talk"** button. |
| Case-study cards with one bold metric | Each project card shows cover, title, role and **one result number**. |
| Numbered process ("Symbiotic Design Framework") | Janakan's own process in 4–5 named steps. |
| Testimonials with headshots | 3–6 quotes from clients or colleagues. |
| FAQ and a closing CTA on every page | Reusable `<CallToAction>` and `<FAQ>` components. |
| Astro + Cloudflare, no cookies | Same stack: fast, static, privacy-first. |
| Plain, direct, short copy | Sentence-case headings, outcomes over adjectives. |

**What we leave out:** heavy three.js for the first version (risky for load time), the sound toggle, and anything that recreates Kerago's visual identity.

---

## 2. Sitemap

```
/                     Home (intro → work map → selected work → process → testimonials → CTA)
/work/                All projects (filter by discipline)
/work/[slug]/         Case study
/services/            What I do (overview)
/services/[slug]/     Optional: one page per service
/about/               Bio, portrait, process, experience, clients, testimonials
/contact/             Form + email + calendar link
/now/ (optional)      What I'm working on or learning right now
/privacy/             Short privacy note
/404                  Custom not-found page
```

### Home, section by section
1. **Hero**: name, one-line positioning ("Product designer helping X do Y"), location, availability badge ("Open for projects, Q1 2027").
2. **Work map**: interactive project field with a list toggle.
3. **Selected work**: 3–4 large case-study cards (cover, title, role, metric).
4. **Services**: 3–4 offerings, each with a one-line description.
5. **How I work**: numbered process.
6. **Clients / logos**: a slow marquee (stops when the user prefers reduced motion).
7. **Testimonials**.
8. **CTA**: "Tell me what you're building."
9. **Footer**: three columns (Work, Site, Find me), plus "Built with Astro · No cookies".

### Case study template
- Breadcrumb → title → one-line summary
- Key facts strip: **Client · Role · Timeline · Team · Tools**
- Hero image or video
- **The problem → What I did → The outcome** (with 1–3 headline metrics)
- Process gallery (sketches, flows, screens)
- Reflection: "What I'd do differently"
- Next / previous project and a CTA

---

## 3. Visual direction (original, to be refined)

- **Mood:** calm, precise, "designer's notebook". Lots of whitespace, with one strong accent colour.
- **Type:** a characterful display face for headings (for example *Instrument Serif* or *Fraunces*) and a clean grotesk for body text (*Inter*, *Geist* or *General Sans*). Self-hosted, with `font-display: swap`.
- **Colour:** warm off-white `#F6F4EF`, ink `#141414`, one accent (to be chosen, for example electric blue `#3D5AFE` or signal orange `#FF5A1F`). A dark mode that follows the system setting.
- **Grid:** a 12-column grid, max width 1280px, a fluid type scale using `clamp()`.
- **Motion:** subtle. Text reveals on scroll, a hover tilt on cards, and smooth scrolling with Lenis. Everything respects `prefers-reduced-motion`.
- **Detail touches:** a custom cursor label on project hover ("View →"), a local-time clock in the footer, and a "Spec view" style toggle that overlays the grid and spacing. This last one nods to Kerago and shows off design-system thinking.

Deliverable before coding: a small Figma file with type, colour, spacing tokens, and Home plus Case Study mockups for desktop and mobile.

---

## 4. Tech stack

| Concern | Choice | Why |
|---|---|---|
| Framework | **Astro 5** | Static by default, islands for the interactive parts, excellent Lighthouse scores |
| Styling | **Tailwind CSS v4** with CSS variables as design tokens | Fast to build, tokens stay in one place |
| Interactive islands | Vanilla TS or Svelte (work map, filters, chat) | Small bundles |
| Motion | **GSAP** (ScrollTrigger) + **Lenis** | Smooth, well-supported |
| Work map | Canvas/SVG with **d3-force** (2D). Upgrade path: three.js | Same "constellation" feel at a fraction of the cost |
| Content | **Astro Content Collections** (MDX) for projects, testimonials and services | Typed and version-controlled; easy to add a CMS later |
| Images | `astro:assets` (AVIF/WebP, responsive) | Performance |
| Forms | Cloudflare Pages Function + Turnstile, or Formspree | No backend to maintain |
| Hosting | **Cloudflare Pages** (custom domain) | Free, fast, built-in analytics with no cookies |
| Analytics | Cloudflare Web Analytics or Plausible | Privacy-first, no cookie banner needed |
| AI chat (phase 3) | Cloudflare Worker → Claude API, grounded on the MDX content | Optional extra |
| Quality | Prettier, ESLint, `astro check`, Playwright smoke tests, Lighthouse CI | Keeps the site at 95+ scores |

### Folder structure
```
src/
  components/   (Nav, Footer, ProjectCard, WorkMap, Process, Testimonial, FAQ, CTA, SpecView)
  content/
    projects/*.mdx
    testimonials/*.md
    services/*.md
  layouts/      (BaseLayout, CaseStudyLayout)
  pages/        (index, work/, about, services/, contact, 404)
  styles/       (tokens.css, global.css)
public/         (fonts, favicons, og images)
```

---

## 5. Phased roadmap

**Phase 0: Content and design (week 1)**
- Choose 4–6 strongest projects. For each, gather the problem, role, outcome metric and 6–10 images.
- Write the positioning line, bio, services and process steps.
- Collect 3–6 testimonials.
- Build the Figma tokens and key screens.

**Phase 1: MVP (weeks 2–3)**
- Scaffold Astro, Tailwind, tokens and the base layout.
- Nav, footer, Home (hero, selected work, services, CTA), Work index, Case study template, About, Contact.
- Responsive layout, dark mode, SEO (meta, OG images, sitemap, JSON-LD `Person`).
- Deploy to Cloudflare Pages on the custom domain.

**Phase 2: Signature interactions (week 4)**
- Work map island with list fallback.
- Intro sequence, GSAP reveals, Lenis, cursor label.
- Spec-view toggle, client marquee, testimonials.
- Accessibility pass (keyboard, focus, contrast, reduced motion) and Lighthouse ≥ 95 on every page.

**Phase 3: Extras (later)**
- "Ask about my work" AI chat.
- `/now` page, writing or talks section, case-study password protection for NDA work.
- Optional 3D upgrade of the work map.

---

## 6. Definition of done
- Lighthouse 95+ (Performance, Accessibility, Best Practices, SEO) on mobile.
- Works without JavaScript (content readable, the work map falls back to a list).
- Fully keyboard navigable, WCAG 2.1 AA contrast.
- No cookies, no cookie banner.
- Adding a project means adding one MDX file and its images.

---

## 7. Open questions for Janakan
1. **Positioning:** what is your main role (product/UX, brand, design systems, design engineering)? Who do you want to hire you?
2. **Personal site or studio-style?** Is it "Janakan, freelance designer" or a site tied to a studio or agency brand?
3. **Projects:** which 4–6 projects are you allowed to show publicly? Are any under NDA?
4. **Domain:** do you already own one?
5. **Accent colour and fonts:** any brand you already use?
6. **AI chat and 3D:** must-haves for launch, or later extras?
7. **CMS:** are you happy editing MDX in Git, or do you want a visual CMS (Decap, Sanity, TinaCMS)?
