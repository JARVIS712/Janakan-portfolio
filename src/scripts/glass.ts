/**
 * Liquid glass: the light on every glass button follows the pointer (or the
 * phone's tilt), a press flashes from the finger, and the button springs back.
 * In Chromium on a desktop the rim of each piece of glass also bends what is
 * behind it, like a lens (an SVG displacement map inside backdrop-filter).
 */
const SEL = '.liquid, .btn, .glass-bar';
const PRESS = '.liquid, .btn';
let light: { x: number; y: number } | null = null;
let raf = 0;

function paint() {
  raf = 0;
  if (!light) return;
  for (const el of document.querySelectorAll<HTMLElement>(SEL)) {
    const r = el.getBoundingClientRect();
    if (!r.width || r.bottom < 0 || r.top > innerHeight) continue;
    const x = light.x - r.left;
    const y = light.y - r.top;
    const dx = x - r.width / 2;
    const dy = y - r.height / 2;
    const reach = Math.max(r.width, r.height) + 180;
    el.style.setProperty('--gx', `${x.toFixed(0)}px`);
    el.style.setProperty('--gy', `${y.toFixed(0)}px`);
    el.style.setProperty('--glow', Math.max(0, 1 - Math.hypot(dx, dy) / reach).toFixed(3));
    el.style.setProperty('--angle', `${((Math.atan2(dy, dx) * 180) / Math.PI + 90).toFixed(0)}deg`);
  }
}
const queue = () => {
  if (!raf) raf = requestAnimationFrame(paint);
};

addEventListener(
  'pointermove',
  (e) => {
    light = { x: e.clientX, y: e.clientY };
    queue();
  },
  { passive: true },
);

// phones and tablets: tilting moves the light, like iOS
addEventListener(
  'deviceorientation',
  (e) => {
    if (e.beta == null || e.gamma == null || matchMedia('(pointer: fine)').matches) return;
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    light = { x: innerWidth * (0.5 + clamp(e.gamma / 30) * 0.7), y: innerHeight * (0.5 + clamp((e.beta - 45) / 30) * 0.7) };
    queue();
  },
  { passive: true },
);

addEventListener(
  'pointerdown',
  (e) => {
    const el = (e.target as Element | null)?.closest<HTMLElement>(PRESS);
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--px', `${(e.clientX - r.left).toFixed(0)}px`);
    el.style.setProperty('--py', `${(e.clientY - r.top).toFixed(0)}px`);
    el.classList.remove('is-bounce');
    el.classList.add('is-pressed');
    const release = () => {
      removeEventListener('pointerup', release);
      removeEventListener('pointercancel', release);
      el.classList.remove('is-pressed');
      void el.offsetWidth; // restart the bounce
      el.classList.add('is-bounce');
      el.addEventListener('animationend', () => el.classList.remove('is-bounce'), { once: true });
    };
    addEventListener('pointerup', release);
    addEventListener('pointercancel', release);
  },
  { passive: true },
);

/* ---- the lens at the rim ----
 * Only Chromium draws SVG filters inside backdrop-filter, so other browsers keep the frosted glass.
 * Phones skip it too: it is drawn on every frame the galaxy moves behind the glass. */
type UAData = { brands?: { brand: string }[] };
const ua = (navigator as Navigator & { userAgentData?: UAData }).userAgentData;
const canBend =
  !!ua?.brands?.some((b) => /Chromium/.test(b.brand)) &&
  matchMedia('(pointer: fine)').matches &&
  !matchMedia('(prefers-reduced-transparency: reduce)').matches &&
  !new URLSearchParams(location.search).has('flatglass');

if (canBend) {
  const NS = 'http://www.w3.org/2000/svg';
  const STEPS = 96;

  // How far the light bends across the rim, from the outer edge (0) inwards (1): a rounded
  // "squircle" edge refracting like glass (index 1.5), scaled so the strongest bend is 1.
  const bend = (() => {
    const surface = (x: number) => Math.pow(1 - Math.pow(1 - x, 4), 0.25);
    const out = new Float32Array(STEPS);
    let max = 0;
    for (let i = 0; i < STEPS; i++) {
      const x = (i + 0.5) / STEPS;
      const e = 0.5 / STEPS;
      const slope = (surface(Math.min(1, x + e)) - surface(Math.max(0, x - e))) / (2 * e);
      const incoming = Math.atan(slope);
      const refracted = Math.asin(Math.sin(incoming) / 1.5);
      out[i] = Math.tan(incoming - refracted) * (0.4 + 0.6 * surface(x));
      max = Math.max(max, out[i]);
    }
    return out.map((v) => v / (max || 1));
  })();

  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  document.body.append(svg);
  const made = new Map<string, string>();

  // One filter per size: a displacement map where red/green push each pixel of the
  // backdrop towards the middle, strongest at the rim, nothing in the clear centre.
  const filterFor = (w: number, h: number, radius: number) => {
    const r = Math.min(radius, w / 2, h / 2);
    const key = `${w}x${h}r${r}`;
    const known = made.get(key);
    if (known) return known;
    const rim = Math.max(6, Math.min(22, r, h / 2) * 0.9);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    const img = ctx.createImageData(w, h);
    const px = img.data;
    const hw = w / 2;
    const hh = h / 2;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const cx = x + 0.5 - hw;
        const cy = y + 0.5 - hh;
        const qx = Math.abs(cx) - (hw - r);
        const qy = Math.abs(cy) - (hh - r);
        // distance in from the rounded edge
        const depth = r - Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - Math.min(Math.max(qx, qy), 0);
        let dx = 0;
        let dy = 0;
        if (depth > 0 && depth < rim) {
          let nx = 0;
          let ny = 0;
          if (qx > 0 && qy > 0) {
            const l = Math.hypot(qx, qy);
            nx = (qx / l) * Math.sign(cx);
            ny = (qy / l) * Math.sign(cy);
          } else if (qx > qy) nx = Math.sign(cx);
          else ny = Math.sign(cy);
          const k = bend[Math.min(STEPS - 1, Math.floor((depth / rim) * STEPS))];
          dx = -nx * k;
          dy = -ny * k;
        }
        const o = (y * w + x) * 4;
        px[o] = 128 + dx * 127;
        px[o + 1] = 128 + dy * 127;
        px[o + 2] = 128;
        px[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const id = `lg-${made.size}`;
    const filter = document.createElementNS(NS, 'filter');
    const attrs = (el: Element, a: Record<string, string | number>) => {
      for (const [k, v] of Object.entries(a)) el.setAttribute(k, String(v));
    };
    attrs(filter, { id, x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' });
    const map = document.createElementNS(NS, 'feImage');
    attrs(map, { href: canvas.toDataURL(), x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'map' });
    const shift = document.createElementNS(NS, 'feDisplacementMap');
    attrs(shift, { in: 'SourceGraphic', in2: 'map', scale: (rim * 1.2).toFixed(1), xChannelSelector: 'R', yChannelSelector: 'G' });
    filter.append(map, shift);
    svg.append(filter);
    made.set(key, id);
    return id;
  };

  const fit = (el: HTMLElement) => {
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    if (!w || !h || w > 1600 || h > 400) return;
    const id = filterFor(w, h, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0);
    if (id) el.style.setProperty('--lg-refract', `url(#${id})`);
  };
  const watch = new ResizeObserver((entries) => {
    for (const e of entries) fit(e.target as HTMLElement);
  });
  document.documentElement.classList.add('lg-refract');
  for (const el of document.querySelectorAll<HTMLElement>(SEL)) watch.observe(el);
}
