/**
 * The bodies that sit in the galaxy: a solar system for each company (a
 * coloured star with planets for what I did there), a nebula for "Now",
 * and the galactic core for me. The visitor's ship is in ship.ts.
 */
import * as THREE from 'three';
import { makeWorld, discovery } from './worlds';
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

export function pickSphere(radius: number, id: string) {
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
varying vec2 vUv;
void main() {
  vUv = uv;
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
uniform float uWorld;
#ifdef ROUTES
uniform sampler2D uMap;
varying vec2 vUv;
#endif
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
  c *= limb * (0.76 + 0.86 * gran) * (1.0 - 0.48 * spots);
  if (uWorld > .001) {
    float sun = smoothstep(-.4, .9, dot(normalize(vN), normalize(vec3(-.9, .6, .4))));
    float rim = pow(1. - mu, 2.2);
    float land = smoothstep(-.09, .22, gran + .11 * snoise(p * 19.));
    #ifdef ROUTES
      land = smoothstep(.07, .48, texture2D(uMap, vUv).g);
    #endif
    vec3 surface = mix(uColor * .085, uColor * .8 + vec3(.09), land) * (.18 + sun * .85);
    surface += (uColor + .16) * rim * (1.05 + sun) + .06 * uColor;
    c = mix(c, surface, uWorld);
  }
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
    float latitude = p.y * uBands + n * 1.38;
    t = .5 + .35 * sin(latitude) + .15 * cos(4. * latitude + n * 2.);
  } else {
    t = smoothstep(-0.05, 0.12, n);
  }
  vec3 albedo = mix(uA, uB, t);
  float relief = snoise(p * 17. + uSeed);
  albedo *= 1. + .17 * relief;
  if (uBands < .5) {
    float cloud = smoothstep(.24, .7, fbm(p * 4.1 + 2. * n) + .13*relief);
    albedo = mix(albedo, vec3(.95,.96,1.), .82 * cloud);
  }
  float ndl = dot(N, L);
  float lit = pow(max(0., ndl), .68);
  vec3 c = albedo * (0.06 + 1.42 * lit) * uLight;
  float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
  c += uAtmo * rim * (.19 + 1.45 * smoothstep(-.35, .5, ndl));
  if (uBands < .5) c += .53 * (1.-t) * uLight * pow(max(0.,dot(reflect(-L,N), V)), 28.) * lit;
  gl_FragColor = vec4(c * uBright, 1.0);
}
`;

const ringFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uInner;
uniform vec3 uStar;
uniform float uRadius;
varying vec3 toRing;
varying vec3 toStar;
varying vec2 vUv2;
void main() {
  float r = length(vUv2);
  float t = (r - uInner) / (1.0 - uInner);
  if (t < 0.0 || t > 1.0) discard;
  float bands = 0.55 + 0.45 * sin(t * 48.0) * sin(t * 13.0 + 1.3);
  float a = bands * smoothstep(0., .08, t) * (1.-smoothstep(.82,1.,t)) * uOpacity;
  a *= smoothstep(.012,.04,abs(t-.67));
  vec3 light = normalize(toStar);
  float shadow = length(cross(toRing,light)) / uRadius;
  if (dot(toRing,light) < 0.) a *= mix(.08,1.,smoothstep(.94,1.04,shadow));
  gl_FragColor = vec4(uColor, a);
}
`;
const ringVertex = /* glsl */ `
uniform float uOuter;
uniform vec3 uStar;
varying vec3 toRing;
varying vec3 toStar;
varying vec2 vUv2;
void main() {
  vUv2 = position.xy / uOuter;
  toRing = mat3(modelMatrix) * position;
  toStar = uStar - modelMatrix[3].xyz;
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
  private illustration?: ReturnType<typeof discovery>;
  private world?: ReturnType<typeof makeWorld>;
  private approach = 0;
  private hover = 0;
  private background = 0;
  private entryAngles: number[] = [];
  private selected = -1;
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

  constructor(public def: SystemDef, private glow: THREE.Texture) {
    const r = rng(hash(def.id));
    const R = 0.085 * def.size;
    const color = new THREE.Color(def.color);
    // hot stars look whiter in the middle; the red star stays red all the way
    const hsl = { h: 0, s: 0, l: 0 };
    color.getHSL(hsl);
    const white = def.color.toLowerCase() === '#ff2d1a' ? 0.04 : hsl.h > 0.5 && hsl.h < 0.72 ? 0.55 : 0.28;

    const routes = def.id === 'ravana-industries';
    this.starMat = new THREE.ShaderMaterial({
      defines: routes ? { ROUTES: 1 } : {},
      vertexShader: starVertex,
      fragmentShader: starFragment,
      uniforms: {
        uWorld: { value: 0 }, uMap: { value: routes ? new THREE.TextureLoader().load('/xp/earth.webp') : null },
        uColor: { value: color.clone() }, uWhite: { value: white }, uTime: { value: 0 }, uBright: { value: 2.4 } },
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
      const size = 0.033 + r() * 0.023 + (look.bands > 0 ? 0.008 : 0);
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
          uniforms: { uColor: { value: new THREE.Color(look.a).multiplyScalar(0.55) }, uOpacity: { value: 0.4 }, uInner: { value: inner / outer }, uOuter: { value: outer }, uRadius: {value: size}, uStar: {value: this.starWorld} },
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
    if (def.founder) {
      this.world = makeWorld(def.id, color, this.reach, glow);
      this.world.group.visible = false;
      this.group.add(this.world.group);
      if (routes) this.spin.rotation.y = -Math.PI / 2;
    }
    this.pick = pickSphere(Math.max(R * 3.2, 0.26), def.id);
    this.group.add(this.pick);
  }

  /** Space projects around the incoming sightline so the globe doesn't hide them. */
  arrange(azim: number) {
    if (this.def.id === 'classroom' || this.def.id === 'first-light') {
      if (!this.illustration) {
        this.illustration = discovery(this.def.id, this.reach, this.glow);
        this.group.add(this.illustration);
      }
      this.illustration.rotation.y = azim - this.group.parent!.rotation.y;
    }
    if (!this.world && !this.illustration) return;
    this.entryAngles = this.planets.map(({pivot}, i) => {
      const angle = azim - this.group.parent!.rotation.y + .2 + i * 2 * Math.PI / this.planets.length;
      return Math.atan2(Math.sin(angle - pivot.rotation.y), Math.cos(angle - pivot.rotation.y));
    });
    if (this.def.id === 'ravana-industries') this.spin.rotation.y = azim - this.group.parent!.rotation.y - Math.PI / 2;
  }

  setInterest(hovered: boolean, focused: boolean, company: boolean, selected: number, dt: number) {
    const step = Math.min(dt * 3.8, 1);
    this.hover += ((hovered ? 1 : 0) - this.hover) * Math.min(dt * 12, 1);
    this.background += ((company && !focused ? 1 : 0) - this.background) * step;
    this.group.scale.multiplyScalar(1 - .77 * this.background);
    this.approach += ((this.world && focused ? 1 : 0) - this.approach) * step;
    if (focused && this.entryAngles.length) {
      this.entryAngles.forEach((delta, i) => {
        this.planets[i].pivot.rotation.y += delta * step;
        this.entryAngles[i] -= delta * step;
      });
      if (this.approach > .998) this.entryAngles = [];
    }
    if (this.illustration) {
      const ink = this.illustration.material;
      ink.opacity += ((focused ? .92 : 0) - ink.opacity) * step;
      this.illustration.visible = ink.opacity > .005;
    }
    this.selected = selected;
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
    const k = this.fade * this.emph * (1 + .85 * this.hover);
    const f = this.approach;
    this.starMat.uniforms.uWorld.value = f;
    this.spin.scale.setScalar(1 + f * (.23 / (.085 * this.def.size) - 1));
    this.orbitMats.forEach((m, i) => {
      const active = this.selected === i;
      m.opacity = k * (.16 + f * (active ? .49 : .07));
      this.planets[i].mesh.scale.setScalar(1 + f * (active ? .47 : .14));
    });
    // up close, the wide halo would fill the screen: keep only the inner glow
    this.sprites.forEach(({ m, base }, i) => (m.opacity = base * k * (i === 0 ? .42 + .58 * this.near - .35 * f : this.near + f * .35)));
    for (const m of this.ringMats) m.uniforms.uOpacity.value = 0.68 * k;
    this.starMat.uniforms.uBright.value = (1.55 + .85 * this.near) * (.18 + .82 * this.emph);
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
    this.world?.update(time, this.approach, this.spin.rotation.y);
    if (!moving) return;
    if (this.illustration?.visible && this.def.id === 'first-light') this.illustration.rotation.y += dt * .15;
    this.spin.rotation.y += dt * (this.def.id === 'ravana-industries' ? .022 * this.approach : .08);
    for (const p of this.planets) {
      p.pivot.rotation.y += dt * p.speed * (1 - .78 * this.approach);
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
