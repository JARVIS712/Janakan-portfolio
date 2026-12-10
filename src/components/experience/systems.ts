/**
 * The bodies that sit in the galaxy: a solar system for each company (a
 * coloured star with planets for what I did there), a nebula for "Now",
 * the galactic core for me, and a small spaceship for the visitor.
 */
import * as THREE from 'three';
import { GLSL_NOISE, rng } from './noise';
import { glowTexture, puffTexture } from './textures';

export interface PlanetDef {
  name: string;
  moons?: string[];
}

export interface SystemDef {
  id: string;
  label: string;
  kind: 'core' | 'star' | 'nebula' | 'ship';
  color: string;
  /** Position in the galaxy (explore). */
  pos: [number, number, number];
  /** Position inside the brain during the story, in brain space. */
  brain?: [number, number, number];
  /** Star size, 1 = normal. */
  size: number;
  planets: PlanetDef[];
  hidden?: boolean;
  founder?: boolean;
}

export interface Anchor {
  name: string;
  obj: THREE.Object3D;
  /** A second, smaller line, e.g. a planet's moons. */
  sub?: string;
}

/** Anything the camera can visit. */
export interface Body {
  def: SystemDef;
  /** Placed and scaled by the scene. */
  group: THREE.Group;
  /** Invisible sphere for clicks. */
  pick: THREE.Mesh;
  anchors: Anchor[];
  /** How far out the outermost orbit reaches, for framing the camera. */
  reach: number;
  /** 0 = gone, 1 = fully shown. */
  setFade(v: number): void;
  /** 0..1: how bright, so focus can dim the others. */
  setEmphasis(v: number): void;
  update(dt: number, time: number, moving: boolean, camera: THREE.Camera): void;
}

function pickSphere(radius: number, id: string) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
  m.userData.id = id;
  return m;
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/* ------------------------------------------------------------------ */
/* Stars                                                               */
/* ------------------------------------------------------------------ */

const starVertex = /* glsl */ `
varying vec3 vN;
varying vec3 vView;
varying vec3 vLocal;
void main() {
  vLocal = position;
  vN = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const starFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uWhite;
uniform float uTime;
uniform float uBright;
varying vec3 vN;
varying vec3 vView;
varying vec3 vLocal;
${GLSL_NOISE}
void main() {
  float mu = clamp(dot(normalize(vN), normalize(vView)), 0.0, 1.0);
  vec3 p = normalize(vLocal);
  float gran = fbm(p * 5.0 + vec3(0.0, uTime * 0.04, uTime * 0.03));
  float spots = smoothstep(0.32, 0.62, fbm(p * 1.7 + vec3(9.0, uTime * 0.01, 0.0)));
  float limb = 0.32 + 0.68 * pow(mu, 0.5);
  vec3 c = mix(uColor, vec3(1.0), uWhite * pow(mu, 1.6));
  c *= limb * (0.82 + 0.36 * gran) * (1.0 - 0.28 * spots);
  gl_FragColor = vec4(c * uBright, 1.0);
}
`;

/* ------------------------------------------------------------------ */
/* Planets: lit by their own star, with bands or continents and air.   */
/* ------------------------------------------------------------------ */

const planetVertex = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vLocal;
void main() {
  vLocal = position;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const planetFragment = /* glsl */ `
uniform vec3 uA;
uniform vec3 uB;
uniform vec3 uAtmo;
uniform vec3 uLight;
uniform vec3 uStar;
uniform float uBands;
uniform float uSeed;
uniform float uBright;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vLocal;
${GLSL_NOISE}
void main() {
  vec3 N = normalize(vNormalW);
  vec3 L = normalize(uStar - vWorld);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 p = normalize(vLocal);
  float n = fbm(p * 2.6 + uSeed);
  float t;
  if (uBands > 0.5) {
    t = 0.5 + 0.5 * sin(p.y * uBands + n * 2.4);
  } else {
    t = smoothstep(-0.05, 0.12, n);
  }
  vec3 albedo = mix(uA, uB, t);
  float ndl = dot(N, L);
  float lit = smoothstep(-0.12, 0.75, ndl);
  vec3 c = albedo * (0.025 + 1.15 * lit) * uLight;
  float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
  c += uAtmo * rim * (0.15 + 0.85 * smoothstep(-0.35, 0.5, ndl));
  gl_FragColor = vec4(c * uBright, 1.0);
}
`;

const ringFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uInner;
varying vec2 vUv2;
void main() {
  float r = length(vUv2);
  float t = (r - uInner) / (1.0 - uInner);
  if (t < 0.0 || t > 1.0) discard;
  float bands = 0.55 + 0.45 * sin(t * 48.0) * sin(t * 13.0 + 1.3);
  float a = bands * smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.82, t) * uOpacity;
  gl_FragColor = vec4(uColor, a);
}
`;
const ringVertex = /* glsl */ `
uniform float uOuter;
varying vec2 vUv2;
void main() {
  vUv2 = position.xy / uOuter;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** Planet looks, from real planets: banded giants, oceans, ice, rock, sand. */
const LOOKS = [
  { a: '#d8b48a', b: '#8c6446', bands: 10, atmo: '#ffd6a6' },
  { a: '#3f78c4', b: '#c8d6c2', bands: 0, atmo: '#7fbfff' },
  { a: '#b9d4e6', b: '#6f93b8', bands: 16, atmo: '#bfe8ff' },
  { a: '#b9643e', b: '#5f2a1a', bands: 0, atmo: '#ff9b70' },
  { a: '#e3d3a8', b: '#a18a62', bands: 7, atmo: '#fff0c4' },
  { a: '#4f8a5a', b: '#d8cfa4', bands: 0, atmo: '#b6ffd0' },
  { a: '#9a8ad0', b: '#4d3f86', bands: 12, atmo: '#cdbdff' },
  { a: '#cfc6bd', b: '#7a716a', bands: 0, atmo: '#e8e2ff' },
];

export class StarSystem implements Body {
  group = new THREE.Group();
  pick: THREE.Mesh;
  anchors: Anchor[] = [];
  reach: number;
  private starMat: THREE.ShaderMaterial;
  private sprites: { m: THREE.SpriteMaterial; base: number }[] = [];
  private planets: { pivot: THREE.Object3D; speed: number; mesh: THREE.Mesh; mat: THREE.ShaderMaterial; moons: { pivot: THREE.Object3D; speed: number; mat: THREE.ShaderMaterial }[] }[] = [];
  private orbitMats: THREE.LineBasicMaterial[] = [];
  private ringMats: THREE.ShaderMaterial[] = [];
  private spin = new THREE.Group();
  private fade = 1;
  private emph = 1;
  private near = 1;
  private starWorld = new THREE.Vector3();

  constructor(public def: SystemDef, glow: THREE.Texture) {
    const r = rng(hash(def.id));
    const R = 0.085 * def.size;
    const color = new THREE.Color(def.color);
    // hot stars look whiter in the middle; the red star stays red all the way
    const hsl = { h: 0, s: 0, l: 0 };
    color.getHSL(hsl);
    const white = def.color.toLowerCase() === '#ff2d1a' ? 0.04 : hsl.h > 0.5 && hsl.h < 0.72 ? 0.55 : 0.28;

    this.starMat = new THREE.ShaderMaterial({
      vertexShader: starVertex,
      fragmentShader: starFragment,
      uniforms: { uColor: { value: color.clone() }, uWhite: { value: white }, uTime: { value: 0 }, uBright: { value: 2.4 } },
    });
    const star = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 32), this.starMat);
    star.renderOrder = 5;
    this.spin.add(star);
    this.group.add(this.spin);

    const addSprite = (scale: number, base: number, c: THREE.Color) => {
      const m = new THREE.SpriteMaterial({ map: glow, color: c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      const s = new THREE.Sprite(m);
      s.scale.setScalar(scale);
      s.renderOrder = 6;
      this.group.add(s);
      this.sprites.push({ m, base });
    };
    addSprite(R * 7, 0.95, color.clone().lerp(new THREE.Color('#ffffff'), white * 0.5).multiplyScalar(1.6));
    addSprite(R * 15, 0.3, color.clone().multiplyScalar(0.9));
    addSprite(R * 30, 0.09, color.clone().multiplyScalar(0.7));

    // planets
    const lookOffset = hash(def.id) % LOOKS.length;
    const lightColor = color.clone().lerp(new THREE.Color('#ffffff'), 0.55);
    let orbitR = R * 2.6;
    def.planets.forEach((p, i) => {
      orbitR += 0.12 + r() * 0.04;
      const look = LOOKS[(lookOffset + i * 3) % LOOKS.length];
      const size = 0.022 + r() * 0.02 + (look.bands > 0 ? 0.008 : 0);
      const tilt = new THREE.Group();
      tilt.rotation.set((r() - 0.5) * 0.14, 0, (r() - 0.5) * 0.14);
      this.group.add(tilt);

      const ring = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(new THREE.Path().absarc(0, 0, orbitR, 0, Math.PI * 2, false).getSpacedPoints(160).map((v) => new THREE.Vector3(v.x, 0, v.y))),
        new THREE.LineBasicMaterial({ color: color.clone().lerp(new THREE.Color('#ffffff'), 0.6), transparent: true, opacity: 0.16, depthWrite: false }),
      );
      ring.renderOrder = 4;
      this.orbitMats.push(ring.material as THREE.LineBasicMaterial);
      tilt.add(ring);

      const pivot = new THREE.Object3D();
      pivot.rotation.y = r() * Math.PI * 2;
      tilt.add(pivot);
      const mat = new THREE.ShaderMaterial({
        vertexShader: planetVertex,
        fragmentShader: planetFragment,
        uniforms: {
          uA: { value: new THREE.Color(look.a) },
          uB: { value: new THREE.Color(look.b) },
          uAtmo: { value: new THREE.Color(look.atmo).multiplyScalar(0.8) },
          uLight: { value: lightColor },
          uStar: { value: this.starWorld },
          uBands: { value: look.bands },
          uSeed: { value: r() * 50 },
          uBright: { value: 1 },
        },
      });
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(size, 32, 20), mat);
      mesh.position.x = orbitR;
      mesh.rotation.z = (r() - 0.5) * 0.6;
      mesh.renderOrder = 5;
      pivot.add(mesh);
      this.anchors.push({ name: p.name, obj: mesh, sub: p.moons?.join(' · ') });

      if (look.bands >= 10 && !p.moons?.length) {
        const inner = size * 1.35;
        const outer = size * 2.3;
        const rm = new THREE.ShaderMaterial({
          vertexShader: ringVertex,
          fragmentShader: ringFragment,
          uniforms: { uColor: { value: new THREE.Color(look.a).multiplyScalar(0.55) }, uOpacity: { value: 0.4 }, uInner: { value: inner / outer }, uOuter: { value: outer } },
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const rmesh = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 64, 1), rm);
        rmesh.rotation.x = -Math.PI / 2 + 0.35;
        rmesh.renderOrder = 6;
        mesh.add(rmesh);
        this.ringMats.push(rm);
      }

      const moons: { pivot: THREE.Object3D; speed: number; mat: THREE.ShaderMaterial }[] = [];
      (p.moons ?? []).forEach((name, j) => {
        const mp = new THREE.Object3D();
        mp.rotation.set((r() - 0.5) * 0.5, r() * Math.PI * 2, 0);
        mesh.add(mp);
        const mmat = mat.clone();
        const ml = LOOKS[7 - (j % 3)];
        mmat.uniforms.uA.value = new THREE.Color(ml.a);
        mmat.uniforms.uB.value = new THREE.Color(ml.b);
        mmat.uniforms.uBands.value = 0;
        mmat.uniforms.uStar.value = this.starWorld;
        const moon = new THREE.Mesh(new THREE.SphereGeometry(0.008 + j * 0.0015, 16, 12), mmat);
        moon.position.x = size + 0.035 + j * 0.022;
        moon.renderOrder = 5;
        mp.add(moon);
        moons.push({ pivot: mp, speed: 0.9 / (1 + j * 0.6), mat: mmat });
        moon.name = name;
      });

      // Kepler-ish: outer planets move slower
      this.planets.push({ pivot, speed: 0.32 * Math.pow(orbitR / 0.4, -1.5), mesh, mat, moons });
    });
    this.reach = Math.max(orbitR, R * 6);
    this.pick = pickSphere(Math.max(R * 3.2, 0.26), def.id);
    this.group.add(this.pick);
  }

  setFade(v: number) {
    this.fade = v;
    this.apply();
  }

  setEmphasis(v: number) {
    this.emph = v;
    this.apply();
  }

  private apply() {
    const k = this.fade * this.emph;
    // up close, the wide halo would fill the screen: keep only the inner glow
    this.sprites.forEach(({ m, base }, i) => (m.opacity = base * k * (i === 0 ? 1 : this.near)));
    for (const m of this.orbitMats) m.opacity = 0.16 * k;
    for (const m of this.ringMats) m.uniforms.uOpacity.value = 0.4 * k;
    this.starMat.uniforms.uBright.value = 2.4 * (0.35 + 0.65 * this.emph);
    for (const p of this.planets) {
      p.mat.uniforms.uBright.value = 0.3 + 0.7 * this.emph;
      for (const m of p.moons) m.mat.uniforms.uBright.value = 0.3 + 0.7 * this.emph;
    }
    this.group.visible = this.fade > 0.003;
  }

  update(dt: number, time: number, moving: boolean, camera: THREE.Camera) {
    this.group.getWorldPosition(this.starWorld);
    const near = THREE.MathUtils.smoothstep(this.starWorld.distanceTo(camera.position), 0.8, 4.5);
    if (Math.abs(near - this.near) > 0.01) {
      this.near = near;
      this.apply();
    }
    this.starMat.uniforms.uTime.value = time;
    if (!moving) return;
    this.spin.rotation.y += dt * 0.08;
    for (const p of this.planets) {
      p.pivot.rotation.y += dt * p.speed;
      p.mesh.rotation.y += dt * 0.3;
      for (const m of p.moons) m.pivot.rotation.y += dt * m.speed;
    }
  }
}

/* ------------------------------------------------------------------ */
/* The galactic core: me. The glow itself is drawn with the galaxy.    */
/* ------------------------------------------------------------------ */

export class Core implements Body {
  group = new THREE.Group();
  pick: THREE.Mesh;
  anchors: Anchor[] = [];
  reach = 0.9;
  constructor(public def: SystemDef) {
    this.pick = pickSphere(0.5, def.id);
    this.group.add(this.pick);
  }
  setFade(v: number) {
    this.group.visible = v > 0.003;
  }
  setEmphasis() {}
  update() {}
}

/* ------------------------------------------------------------------ */
/* Nebula: a stellar nursery, for what's being born right now.         */
/* ------------------------------------------------------------------ */

export class Nebula implements Body {
  group = new THREE.Group();
  pick: THREE.Mesh;
  anchors: Anchor[] = [];
  reach = 0.75;
  private mats: { m: THREE.SpriteMaterial; base: number }[] = [];
  private cloud = new THREE.Group();
  private fade = 1;
  private emph = 1;

  constructor(public def: SystemDef, glow: THREE.Texture) {
    const r = rng(hash(def.id));
    const puff = puffTexture();
    const palette = ['#ff4f7a', '#ff6f9c', '#d6304f', '#ff8a6b', '#b04cff', '#2fd6c9'];
    for (let i = 0; i < 70; i++) {
      const teal = i < 9;
      const rad = teal ? 0.12 * r() : 0.15 + Math.pow(r(), 0.8) * 0.55;
      const th = r() * Math.PI * 2;
      const ph = (r() - 0.5) * Math.PI * 0.7;
      const c = new THREE.Color(teal ? palette[5] : palette[Math.floor(r() * 5)]);
      const m = new THREE.SpriteMaterial({ map: puff, color: c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, rotation: r() * Math.PI });
      const s = new THREE.Sprite(m);
      s.position.set(Math.cos(th) * Math.cos(ph) * rad, Math.sin(ph) * rad * 0.6, Math.sin(th) * Math.cos(ph) * rad);
      s.scale.setScalar(teal ? 0.2 + r() * 0.16 : 0.22 + r() * 0.4);
      s.renderOrder = 6;
      this.cloud.add(s);
      this.mats.push({ m, base: teal ? 0.12 : 0.05 + r() * 0.06 });
    }
    // young hot stars lighting it up
    for (let i = 0; i < 14; i++) {
      const m = new THREE.SpriteMaterial({ map: glow, color: new THREE.Color(i % 4 ? '#cfe0ff' : '#ffffff').multiplyScalar(1.8), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      const s = new THREE.Sprite(m);
      const rad = Math.pow(r(), 1.5) * 0.45;
      const th = r() * Math.PI * 2;
      s.position.set(Math.cos(th) * rad, (r() - 0.5) * 0.2, Math.sin(th) * rad);
      s.scale.setScalar(0.05 + r() * 0.08);
      s.renderOrder = 7;
      this.cloud.add(s);
      this.mats.push({ m, base: 0.9 });
    }
    this.group.add(this.cloud);
    this.pick = pickSphere(0.55, def.id);
    this.group.add(this.pick);
  }

  setFade(v: number) {
    this.fade = v;
    this.apply();
  }
  setEmphasis(v: number) {
    this.emph = v;
    this.apply();
  }
  private apply() {
    for (const { m, base } of this.mats) m.opacity = base * this.fade * (0.35 + 0.65 * this.emph);
    this.group.visible = this.fade > 0.003;
  }
  update(dt: number, _t: number, moving: boolean) {
    if (moving) this.cloud.rotation.y += dt * 0.03;
  }
}

/* ------------------------------------------------------------------ */
/* The visitor: a small futuristic ship heading into the galaxy.        */
/* ------------------------------------------------------------------ */

const exhaustVertex = /* glsl */ `
varying float vT;
varying float vAround;
void main() {
  vT = 1.0 - uv.y;
  vAround = uv.x;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const exhaustFragment = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
varying float vT;
varying float vAround;
void main() {
  float flick = 0.85 + 0.15 * sin(uTime * 37.0 + vAround * 6.2831) * sin(uTime * 23.0);
  float a = pow(vT, 1.6) * flick;
  vec3 c = mix(vec3(0.25, 0.45, 2.2), vec3(1.6, 1.9, 3.0), pow(vT, 4.0));
  gl_FragColor = vec4(c * a * uOpacity, 1.0);
}
`;

export class Ship implements Body {
  group = new THREE.Group();
  pick: THREE.Mesh;
  anchors: Anchor[] = [];
  reach = 0.32;
  readonly model = new THREE.Group();
  private glows: { m: THREE.SpriteMaterial; base: number; blink?: number }[] = [];
  private exhaust: THREE.ShaderMaterial;
  private mats: THREE.Material[] = [];
  private trail: THREE.Points;
  private trailMat: THREE.PointsMaterial;
  private fade = 1;
  private emph = 1;

  constructor(public def: SystemDef, glow: THREE.Texture, env: THREE.Texture | null) {
    const hull = new THREE.MeshStandardMaterial({ color: 0x8e97a8, metalness: 0.9, roughness: 0.3, envMap: env, envMapIntensity: 0.32 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x161922, metalness: 0.7, roughness: 0.42, envMap: env, envMapIntensity: 0.25 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x08122a, metalness: 1, roughness: 0.06, envMap: env, envMapIntensity: 0.9, emissive: 0x1a3fa8, emissiveIntensity: 0.3 });
    const light = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 0.55, 2.0) });
    this.mats.push(hull, dark, glass, light);

    // fuselage: a lathe profile from tail to nose, flattened
    const prof = [
      [0.0, -0.5], [0.06, -0.49], [0.085, -0.42], [0.095, -0.22], [0.09, 0.02], [0.074, 0.22], [0.046, 0.4], [0.016, 0.53], [0.0, 0.56],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const bodyGeo = new THREE.LatheGeometry(prof, 40).rotateX(Math.PI / 2).scale(1, 0.58, 1);
    this.model.add(new THREE.Mesh(bodyGeo, hull));

    // dorsal spine and belly plate
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.5), dark);
    spine.position.set(0, 0.05, -0.1);
    this.model.add(spine);

    // swept wings
    const wing = (side: number) => {
      const s = new THREE.Shape();
      const pts: [number, number][] = [[0.07, 0.14], [0.36, -0.2], [0.385, -0.31], [0.07, -0.33]];
      s.moveTo(pts[0][0] * side, pts[0][1]);
      for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0] * side, pts[i][1]);
      s.closePath();
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.005, bevelSegments: 2 });
      g.rotateX(Math.PI / 2).translate(0, 0.004, 0);
      const m = new THREE.Mesh(g, hull);
      m.rotation.z = side * -0.07;
      this.model.add(m);
      // dark leading-edge stripe and a glowing trim line
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.004, 0.006), light);
      trim.position.set(side * 0.22, 0.012, -0.12);
      trim.rotation.y = side * 0.84;
      this.model.add(trim);
      // tail fin, canted outward
      const f = new THREE.Shape();
      f.moveTo(0, 0);
      f.lineTo(0.13, 0);
      f.lineTo(0.04, 0.12);
      f.lineTo(-0.01, 0.12);
      f.closePath();
      const fg = new THREE.ExtrudeGeometry(f, { depth: 0.008, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(0.004, 0, 0);
      const fin = new THREE.Mesh(fg, dark);
      fin.position.set(side * 0.055, 0.03, -0.46);
      fin.rotation.z = side * -0.38;
      this.model.add(fin);
      // engine nacelle with a glowing nozzle
      const nac = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.04, 0.24, 24).rotateX(Math.PI / 2), dark);
      nac.position.set(side * 0.11, -0.004, -0.36);
      this.model.add(nac);
      const ringM = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.006, 10, 28), light);
      ringM.position.set(side * 0.11, -0.004, -0.48);
      this.model.add(ringM);
      return new THREE.Vector3(side * 0.11, -0.004, -0.49);
    };
    const nozzles = [wing(1), wing(-1)];

    // canopy
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), glass);
    canopy.scale.set(0.046, 0.034, 0.13);
    canopy.position.set(0, 0.038, 0.2);
    this.model.add(canopy);

    // exhaust plumes and glows
    this.exhaust = new THREE.ShaderMaterial({
      vertexShader: exhaustVertex,
      fragmentShader: exhaustFragment,
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    for (const n of nozzles) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.26, 20, 1, true).rotateX(-Math.PI / 2), this.exhaust);
      cone.position.copy(n).add(new THREE.Vector3(0, 0, -0.13));
      cone.renderOrder = 7;
      this.model.add(cone);
      this.addGlow(glow, n, '#6f9dff', 0.22, 0.9);
    }
    // navigation lights
    this.addGlow(glow, new THREE.Vector3(-0.385, 0.01, -0.3), '#ff3b3b', 0.07, 1, 0);
    this.addGlow(glow, new THREE.Vector3(0.385, 0.01, -0.3), '#38ff7a', 0.07, 1, 0);
    this.addGlow(glow, new THREE.Vector3(0, 0.06, -0.45), '#ffffff', 0.05, 1, 0.5);
    this.addGlow(glow, new THREE.Vector3(0, 0.02, 0.56), '#bcd4ff', 0.06, 0.7);

    // ion trail
    const n = 360;
    const tp = new Float32Array(n * 3);
    const tc = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const k = i / n;
      tp.set([(i % 2 ? 0.11 : -0.11) * (1 - k * 0.5), -0.004, -0.58 - k * 1.5], i * 3);
      const b = Math.pow(1 - k, 2.4) * 0.22;
      tc.set([0.35 * b, 0.55 * b, 1.6 * b], i * 3);
    }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(tp, 3));
    tg.setAttribute('color', new THREE.BufferAttribute(tc, 3));
    this.trailMat = new THREE.PointsMaterial({ size: 0.06, map: glow, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.trail = new THREE.Points(tg, this.trailMat);
    this.trail.renderOrder = 6;
    this.model.add(this.trail);

    this.model.scale.setScalar(0.42);
    this.group.add(this.model);
    this.pick = pickSphere(0.3, def.id);
    this.group.add(this.pick);
  }

  private addGlow(tex: THREE.Texture, at: THREE.Vector3, color: string, scale: number, base: number, blink?: number) {
    const m = new THREE.SpriteMaterial({ map: tex, color: new THREE.Color(color).multiplyScalar(2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const s = new THREE.Sprite(m);
    s.position.copy(at);
    s.scale.setScalar(scale);
    s.renderOrder = 7;
    this.model.add(s);
    this.glows.push({ m, base, blink });
  }

  /** Point the nose at a spot in the galaxy (in the parent's space). */
  aim(target: THREE.Vector3) {
    this.model.lookAt(target);
  }

  setFade(v: number) {
    this.fade = v;
    this.group.visible = v > 0.003;
    this.model.scale.setScalar(0.42 * (0.6 + 0.4 * v));
  }
  setEmphasis(v: number) {
    this.emph = v;
  }

  update(_dt: number, time: number, moving: boolean) {
    const k = this.fade * (0.4 + 0.6 * this.emph);
    this.exhaust.uniforms.uTime.value = moving ? time : 0;
    this.exhaust.uniforms.uOpacity.value = k;
    this.trailMat.opacity = k;
    for (const g of this.glows) {
      const on = g.blink === undefined ? 1 : (Math.sin((time + g.blink) * 3.1) > 0.55 ? 1 : 0.12);
      g.m.opacity = g.base * k * on;
    }
    if (moving) this.model.position.y = Math.sin(time * 0.9) * 0.025;
  }
}
