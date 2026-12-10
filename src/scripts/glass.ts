/**
 * Liquid glass: the light on every glass button follows the pointer (or the
 * phone's tilt), a press flashes from the finger, and the button springs back.
 */
const SEL = '.liquid, .btn';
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
    const el = (e.target as Element | null)?.closest<HTMLElement>(SEL);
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
