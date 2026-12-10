/**
 * Star layouts the particle system morphs between. Every shape uses the same
 * number of stars, so any star can fly from one shape to the next.
 *
 * Colours are linear RGB already multiplied by brightness (the stars are drawn
 * additively, so overlapping stars add up to glow).
 */
import * as THREE from 'three';
import { rng, gaussFrom, noise3D } from './noise';

export interface Shape {
  pos: Float32Array;
  col: Float32Array;
  size: Float32Array;
}

/** Spiral arm winding, shared with the glow and dust shaders. */
export const ARM_B = 4.2;
export const ARM_R0 = 0.5;
export const GALAXY_R = 5.4;

/** Where the head sits in the portrait, and where the brain appears. */
export const BRAIN_CENTER = new THREE.Vector3(0, 1.25, 0.1);
const BRAIN_YAW = -0.32;

const tmp = new THREE.Color();
type RGB = [number, number, number];
const lin = (hex: string): RGB => {
  tmp.set(hex);
  return [tmp.r, tmp.g, tmp.b];
};
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function alloc(n: number): Shape {
  return { pos: new Float32Array(n * 3), col: new Float32Array(n * 3), size: new Float32Array(n) };
}
function put(s: Shape, i: number, x: number, y: number, z: number, c: RGB, k: number, size: number) {
  s.pos[i * 3] = x;
  s.pos[i * 3 + 1] = y;
  s.pos[i * 3 + 2] = z;
  s.col[i * 3] = c[0] * k;
  s.col[i * 3 + 1] = c[1] * k;
  s.col[i * 3 + 2] = c[2] * k;
  s.size[i] = size;
}
/** Fewer stars on small devices: make each one a little brighter and bigger. */
const density = (n: number) => ({ k: Math.pow(60000 / n, 0.75), s: Math.pow(60000 / n, 0.22) });

function randomDir(g: () => number, out: THREE.Vector3) {
  out.set(g(), g(), g());
  if (out.lengthSq() < 1e-6) out.set(0, 1, 0);
  return out.normalize();
}

/* ------------------------------------------------------------------ */
/* The galaxy: golden core, dusty inner disc, blue-violet outer arms,  */
/* pink star-forming knots, faint halo. Disc lies in the XZ plane.     */
/* ------------------------------------------------------------------ */
export function galaxyShape(n: number): Shape {
  const r = rng(7);
  const g = gaussFrom(r);
  const s = alloc(n);
  const d = density(n);
  const v = new THREE.Vector3();
  const pick = (arr: RGB[]) => arr[Math.floor(r() * arr.length)];

  const bulge = ['#fff1d8', '#ffe2b4', '#ffd49a', '#ffc77f', '#ffe9d2'].map(lin);
  const inner = ['#ffe6c6', '#fde0cc', '#f8d6c4', '#ffeedd'].map(lin);
  const middle = ['#f0e2ee', '#e4defd', '#f2e4e8', '#dad4ff'].map(lin);
  const outer = ['#c6d2ff', '#b6c4ff', '#d0c6ff', '#a9bcff', '#c0b0ff'].map(lin);
  const young = ['#a6c2ff', '#9ab4ff', '#c4d6ff', '#eef3ff'].map(lin);
  const hii = ['#ff8fb8', '#ff9cc4', '#ff7aa8', '#ffb0c8'].map(lin);

  const knots: [number, number, number][] = [];
  for (let k = 0; k < 110; k++) {
    const arm = k % 2;
    const rr = 1.3 + r() * 3.9;
    const th = arm * Math.PI + ARM_B * Math.log(rr / ARM_R0) + g() * 0.22;
    knots.push([Math.cos(th) * rr, Math.sin(th) * rr, 0.05 + r() * 0.11]);
  }

  const barAngle = 0.45;
  const cb = Math.cos(barAngle);
  const sb = Math.sin(barAngle);

  for (let i = 0; i < n; i++) {
    const u = r();
    let x: number, y: number, z: number, c: RGB, k: number, size: number;
    if (u < 0.17) {
      // bulge with a short bar
      const rad = -Math.log(1 - r() * 0.985) * 0.34;
      randomDir(g, v);
      const bx = v.x * rad * 1.35;
      const bz = v.z * rad * 0.9;
      x = bx * cb - bz * sb;
      z = bx * sb + bz * cb;
      y = v.y * rad * 0.6;
      c = pick(bulge);
      k = 0.5 + 0.5 * Math.exp(-rad / 0.22);
      size = 0.02 + r() * 0.02;
    } else if (u < 0.885) {
      // disc and arms
      let rad: number;
      do rad = -Math.log(1 - r()) * 1.62 + 0.22 * r(); while (rad > GALAXY_R);
      // arms fade into a smooth outer disc instead of trailing off as tails
      const onArm = r() < 0.72 - 0.52 * smooth(3.3, 5.2, rad);
      let th: number;
      if (onArm) {
        const arm = r() < 0.5 ? 0 : Math.PI;
        const width = (0.15 + 0.085 * rad) / Math.max(rad, 0.45);
        th = arm + ARM_B * Math.log(Math.max(rad, 0.3) / ARM_R0) + g() * width * 1.5;
      } else {
        th = r() * Math.PI * 2;
      }
      x = Math.cos(th) * rad;
      z = Math.sin(th) * rad;
      y = g() * (0.04 + 0.018 * rad);
      if (rad < 1.0) c = pick(inner);
      else if (rad < 2.2) c = mix(pick(inner), pick(middle), (rad - 1) / 1.2);
      else if (rad < 3.4) c = mix(pick(middle), pick(outer), (rad - 2.2) / 1.2);
      else c = pick(outer);
      k = 0.4;
      size = 0.016 + r() * 0.016;
      if (onArm && rad > 1.1 && r() < 0.22) {
        c = pick(young);
        k = 0.8;
        size = 0.026 + r() * 0.028;
      }
    } else if (u < 0.907) {
      // star-forming knots (pink)
      const kn = knots[Math.floor(r() * knots.length)];
      x = kn[0] + g() * kn[2] * 0.8;
      z = kn[1] + g() * kn[2] * 0.8;
      y = g() * 0.035;
      c = pick(hii);
      k = 0.5;
      size = 0.018 + r() * 0.02;
    } else {
      // faint stellar halo
      const rad = 0.6 - Math.log(1 - r() * 0.95) * 1.9;
      randomDir(g, v);
      x = v.x * rad;
      y = v.y * rad * 0.75;
      z = v.z * rad;
      c = r() < 0.6 ? lin('#fff0d4') : lin('#dde5ff');
      k = 0.22;
      size = 0.014 + r() * 0.012;
    }
    if (r() < 0.004) {
      k *= 2.6;
      size *= 2.2;
    }
    put(s, i, x, y, z, c, k * d.k, size * d.s);
  }
  return s;
}

/* One bright star: "Hi. I'm Janakan." */
export function pointShape(n: number): Shape {
  const r = rng(3);
  const g = gaussFrom(r);
  const s = alloc(n);
  const d = density(n);
  const v = new THREE.Vector3();
  const hot = lin('#fff7ec');
  const warm = lin('#ffd9a8');
  for (let i = 0; i < n; i++) {
    const halo = r() < 0.12;
    const rad = halo ? 0.15 + Math.pow(r(), 1.5) * 0.65 : Math.pow(r(), 2.4) * 0.2;
    randomDir(g, v);
    put(s, i, v.x * rad, v.y * rad, v.z * rad, mix(hot, warm, r() * 0.6), (halo ? 0.012 : 0.02) * d.k, (0.018 + r() * 0.02) * d.s);
  }
  return s;
}

/* A small face-on spiral (XY plane): the galaxy that turns into Janakan. */
export function swirlShape(n: number): Shape {
  const r = rng(21);
  const g = gaussFrom(r);
  const s = alloc(n);
  const d = density(n);
  const core = ['#fff0d2', '#ffe0b0'].map(lin);
  const arms = ['#b9c8ff', '#a8b8ff', '#d4c8ff', '#eef2ff'].map(lin);
  const pink = lin('#ff7fb4');
  const pick = (arr: RGB[]) => arr[Math.floor(r() * arr.length)];
  for (let i = 0; i < n; i++) {
    if (r() < 0.16) {
      const rad = Math.abs(g()) * 0.32;
      const th = r() * Math.PI * 2;
      put(s, i, Math.cos(th) * rad, Math.sin(th) * rad, g() * 0.08, pick(core), 0.55 * d.k, (0.02 + r() * 0.02) * d.s);
      continue;
    }
    let rad: number;
    do rad = -Math.log(1 - r()) * 0.75 + 0.15; while (rad > 2.7);
    const arm = Math.floor(r() * 3) * ((Math.PI * 2) / 3);
    const th = arm + 2.3 * Math.log(rad / 0.3) + (g() * 0.32) / (rad + 0.25);
    const c = r() < 0.05 ? pink : rad < 0.6 ? mix(pick(core), pick(arms), rad / 0.6) : pick(arms);
    put(s, i, Math.cos(th) * rad, Math.sin(th) * rad, g() * 0.06, c, 0.5 * d.k, (0.016 + r() * 0.018) * d.s);
  }
  return s;
}

/* ------------------------------------------------------------------ */
/* Janakan's face, drawn with stars from a small photo.               */
/* Bright skin gets dense warm stars, hair and shoulders get cool ones */
/* along their edges, the black background stays empty.               */
/* ------------------------------------------------------------------ */
export const PORTRAIT_SIZE = 5.8;

export function portraitShape(n: number, img: ImageData): Shape {
  const r = rng(13);
  const g = gaussFrom(r);
  const s = alloc(n);
  const d = density(n);
  const W = img.width;
  const H = img.height;
  const px = img.data;
  const L = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) L[i] = (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255;

  // edges (Sobel) so hair, ears and shoulders get an outline
  const E = new Float32Array(W * H);
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      const gx = -L[i - W - 1] - 2 * L[i - 1] - L[i + W - 1] + L[i - W + 1] + 2 * L[i + 1] + L[i + W + 1];
      const gy = -L[i - W - 1] - 2 * L[i - W] - L[i - W + 1] + L[i + W - 1] + 2 * L[i + W] + L[i + W + 1];
      E[i] = Math.sqrt(gx * gx + gy * gy);
    }
  }

  const cdf = new Float64Array(W * H);
  let total = 0;
  for (let i = 0; i < W * H; i++) {
    const l = L[i];
    const subject = smooth(0.045, 0.075, l);
    const row = Math.floor(i / W) / H;
    const bottom = smooth(1.0, 0.82, row); // shoulders fade out instead of a hard edge
    const w = (subject * (0.05 + 1.7 * Math.pow(l, 1.35)) + Math.min(E[i] * 2.4, 1) * smooth(0.034, 0.06, l) * 0.5) * bottom;
    total += w;
    cdf[i] = total;
  }

  const cool = [lin('#8fa4ff'), lin('#b9a2ff'), lin('#9fd0ff')];
  const white = lin('#ffffff');
  const pixel = (i: number): RGB => {
    tmp.setRGB(px[i * 4] / 255, px[i * 4 + 1] / 255, px[i * 4 + 2] / 255, THREE.SRGBColorSpace);
    return [tmp.r, tmp.g, tmp.b];
  };

  for (let i = 0; i < n; i++) {
    const target = r() * total;
    let lo = 0;
    let hi = W * H - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cdf[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    const pxl = lo;
    const u = ((pxl % W) + r()) / W;
    const v = (Math.floor(pxl / W) + r()) / H;
    const l = L[pxl];
    const x = (u - 0.5) * PORTRAIT_SIZE;
    const y = (0.5 - v) * PORTRAIT_SIZE;
    const z = (l - 0.25) * 0.9 + g() * 0.05;

    // warm, brightened photo colour for skin; cool star colours in the dark areas
    const p = pixel(pxl);
    const boost = 1.9;
    const warm: RGB = [Math.pow(p[0], 0.82) * boost, Math.pow(p[1], 0.86) * boost, Math.pow(p[2], 0.9) * boost];
    const c = mix(mix(cool[Math.floor(r() * 3)], white, 0.15), warm, smooth(0.1, 0.42, l));
    const sparkle = r() < 0.045;
    put(s, i, x, y, z, sparkle ? white : c, (sparkle ? 0.7 : 0.3) * d.k, (sparkle ? 0.03 : 0.015 + r() * 0.011) * d.s);
  }
  return s;
}

/* ------------------------------------------------------------------ */
/* The brain: two hemispheres with folds (ridged noise), cerebellum,   */
/* brain stem and sparks inside. Seen from the side.                  */
/* ------------------------------------------------------------------ */
const BRAIN_ROT = new THREE.Matrix4().makeRotationY(BRAIN_YAW);

/** Turn a point in brain space into world space. */
export function brainPoint(x: number, y: number, z: number) {
  return new THREE.Vector3(x, y, z).applyMatrix4(BRAIN_ROT).add(BRAIN_CENTER);
}

export function brainShape(n: number): Shape {
  const r = rng(11);
  const g = gaussFrom(r);
  const nz = noise3D(rng(5));
  const s = alloc(n);
  const d = density(n);
  const palette = [lin('#8b7bff'), lin('#ff7ad1'), lin('#6ee7ff'), lin('#b48cff'), lin('#8b7bff')];
  const pal = (t: number): RGB => {
    const f = clamp01(t) * (palette.length - 1);
    const i = Math.min(palette.length - 2, Math.floor(f));
    return mix(palette[i], palette[i + 1], f - i);
  };
  const white = lin('#ffffff');
  const v = new THREE.Vector3();
  const out = new THREE.Vector3();
  let i = 0;
  let guard = 0;
  while (i < n && guard++ < n * 60) {
    const u = r();
    let x: number, y: number, z: number, c: RGB, k: number;
    let size = 0.015 + r() * 0.011;
    if (u < 0.8) {
      // cortex: points on two ellipsoids, kept mostly on the folds
      const hemi = r() < 0.5 ? -1 : 1;
      randomDir(g, v);
      let px = v.x * 1.28;
      let py = v.y * 0.95;
      const pz = v.z * 0.6;
      if (py < -0.34) py = -0.34 + (py + 0.34) * 0.55; // flatter underside
      if (px > 0.6 && py < 0) py *= 0.85; // frontal lobe tucks in
      const ridge = 1 - Math.abs(nz(px * 2.3, py * 2.3, pz * 2.3 + hemi * 4.1));
      if (r() > Math.pow(ridge, 7)) continue;
      const push = 1 + ridge * 0.05;
      x = px * push;
      y = py * push;
      z = pz * push + hemi * 0.42;
      c = pal((nz(x * 0.6, y * 0.6, z * 0.6) + 1) / 2);
      k = 0.3 + ridge * 0.22;
    } else if (u < 0.875) {
      // cerebellum, finely striped
      randomDir(g, v);
      const py = v.y * 0.32;
      if (Math.abs(Math.sin(py * 52)) < 0.55 && r() < 0.75) continue;
      x = v.x * 0.5 - 0.98;
      y = py - 0.62;
      z = v.z * 0.62;
      c = mix(palette[3], palette[0], r());
      k = 0.34;
    } else if (u < 0.91) {
      // brain stem
      const t = r();
      x = -0.45 + t * 0.12 + g() * 0.06;
      y = -0.6 - t * 0.8;
      z = g() * 0.08;
      c = lin('#9aa6ff');
      k = 0.3;
    } else {
      // inside: soft glow and bright sparks
      randomDir(g, v);
      const rad = Math.cbrt(r()) * 0.78;
      x = v.x * rad * 1.2;
      y = v.y * rad * 0.85;
      z = v.z * rad * 0.9;
      const spark = r() < 0.14;
      c = spark ? white : pal(r());
      k = spark ? 0.55 : 0.06;
      if (spark) size = 0.028;
    }
    out.set(x, y, z).applyMatrix4(BRAIN_ROT).add(BRAIN_CENTER);
    put(s, i, out.x, out.y, out.z, c, k * d.k, size * d.s);
    i++;
  }
  // if the guard ran out (it shouldn't), park the rest in the centre
  for (; i < n; i++) put(s, i, BRAIN_CENTER.x, BRAIN_CENTER.y, BRAIN_CENTER.z, white, 0.01, 0.01);
  return s;
}
