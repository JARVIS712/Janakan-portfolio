/**
 * The 3D galaxy behind the home page.
 *
 * One swarm of stars morphs through the intro story: a galaxy, a single star,
 * Janakan's face, Earth, interface drawings, his brain full of ideas, and
 * back out into the full galaxy where every company is a solar system.
 * HTML labels are projected on top so every system stays a real, focusable
 * button.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { MorphStars } from './stars';
import { galaxyShape, pointShape, earthShape, screenShape, portraitShape, brainShape, brainPoint, BRAIN_CENTER, type Shape } from './shapes';
import { Earth, synapses } from './intro';
import { flightTrails } from './worlds';
import { GalaxyFX } from './galaxy-fx';
import { StarSystem, Core, Nebula, type Body, type SystemDef } from './systems';
import { Ship } from './ship';
import { glowTexture } from './textures';

export type { SystemDef } from './systems';
export type ShapeKey = 'galaxy' | 'point' | 'earth' | 'screens' | 'portrait' | 'brain';
export type CamKey = 'gate' | 'front' | 'earth' | 'screens' | 'arrival' | 'brain' | 'form' | 'turn' | 'overview';
export type SystemsMode = 'hidden' | 'brain' | 'galaxy' | 'arrival';
export type LabelMode = 'none' | 'founders' | 'all';

export interface StoryStep {
  text: string;
  ms: number;
  shape: ShapeKey;
  cam: CamKey;
  systems: SystemsMode;
  labels?: LabelMode;
  cues?: {at: number; id: string}[];
}

interface Pose {
  target: THREE.Vector3;
  dist: number;
  elev: number;
  azim: number;
  roll: number;
  panX: number;
  panY: number;
}

interface Place {
  p0: THREE.Vector3;
  s0: number;
  f0: number;
  p1: THREE.Vector3;
  s1: number;
  f1: number;
  t: number;
  dur: number;
}

const DEG = Math.PI / 180;
const Y = new THREE.Vector3(0, 1, 0);

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const pose = (target: THREE.Vector3, dist: number, elev: number, azim: number, roll = 0, panX = 0, panY = 0): Pose => ({ target: target.clone(), dist, elev, azim, roll, panX, panY });
const clonePose = (p: Pose): Pose => ({ ...p, target: p.target.clone() });

export type Tier = 'low' | 'medium' | 'high';
const STAR_COUNT: Record<Tier, number> = { low: 30000, medium: 60000, high: 90000 };
const SKY_COUNT: Record<Tier, number> = { low: 3500, medium: 6500, high: 9000 };

export function pickTier(): Tier {
  const q = new URLSearchParams(location.search).get('quality');
  if (q === 'low' || q === 'medium' || q === 'high') return q;
  const coarse = matchMedia('(pointer: coarse)').matches || innerWidth < 760;
  const cores = navigator.hardwareConcurrency ?? 4;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  if (coarse) return cores >= 6 && mem >= 4 ? 'medium' : 'low';
  return cores >= 8 ? 'high' : 'medium';
}

type LabelSide = 'r' | 'l' | 'b' | 't';
const LABEL_SIDES: LabelSide[] = ['r', 'l', 'b', 't'];
/** A planet label can also sit off a planet's corners, which leaves more room in a crowded system. */
type PlanetSide = LabelSide | 'tr' | 'br' | 'tl' | 'bl';
const PLANET_SIDES: PlanetSide[] = ['r', 'l', 'tr', 'br', 'tl', 'bl', 'b', 't'];

/** Bloom as [strength, radius, threshold]. */
type Glow = [number, number, number];
/** Light bloom on the galaxy, so its arms and dust lanes stay sharp, as in a photograph. */
const GLOW_PHOTO: Glow = [0.35, 0.35, 0.45];
/** How long the camera takes to swing behind the ship before it jumps to warp. */
const CHASE_SECS = 2;
/** Stronger, wider bloom for the star portrait, the brain and the single star. */
const glowSoft = (strength: number): Glow => [strength, 0.5, 0.24];

export class GalaxyScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.05, 500);
  mode: 'gate' | 'story' | 'explore' = 'gate';
  /** Called when a system is clicked in the 3D view. */
  onPick: (id: string) => void = () => {};
  onPlanet: (index: number) => void = () => {};
  onHover: (id: string | null) => void = () => {};
  private overview?: Pose;
  private flight = 0;
  private trails = flightTrails();
  private selected = 0;
  private pointerTarget: HTMLElement | null = null;
  private fine = matchMedia('(hover: hover) and (pointer: fine)');
  /** Longest step per frame, so a hiccup doesn't make things jump. */
  maxDt = 0.05;

  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private bloomTarget: Glow = GLOW_PHOTO;
  private stars: MorphStars;
  private fx: GalaxyFX;
  private earth: Earth;
  private links?: ReturnType<typeof synapses>;
  private lit = new Set<string>();
  private fxTarget = 1;
  private fxAngle = 0;
  private systems = new THREE.Group();
  private path = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({
    color: 0xa7cfff, transparent: true, opacity: .82, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  private beacon: THREE.Sprite;
  private previewIds: string[] = [];
  guiding = false;
  private bodies = new Map<string, Body>();
  private places = new Map<string, Place>();
  private labels = new Map<string, HTMLElement>();
  private planetLabels = new Map<string, { el: HTMLElement; anchor: THREE.Object3D }[]>();
  private labelMode: LabelMode = 'none';
  private systemsMode: SystemsMode = 'hidden';
  private shapes: Partial<Record<ShapeKey, Shape>> = {};
  private n: number;
  private tier: Tier;
  private pr = 1;
  private maxPr = 2;
  private slowFrames = 0;
  private frames = 0;

  private pose: Pose = pose(new THREE.Vector3(), 10, 0.3, 0);
  private poseFrom: Pose = clonePose(this.pose);
  private poseTo: Pose = clonePose(this.pose);
  private poseT = 1;
  private poseDur = 1;
  private user = { azim: 0, elev: 0, zoom: 1 };
  private pointer = new THREE.Vector2();
  private smoothPointer = new THREE.Vector2();
  private drag = { down: false, moved: 0, x: 0, y: 0 };
  private hover: string | null = null;
  private focused: string | null = null;
  private raycaster = new THREE.Raycaster();
  private timer = new THREE.Timer();
  private reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private warpPlan: { stage: 'chase' | 'jump' | 'return'; t: number } | null = null;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  /** Label sizes, read once; and which side of its star each label sits on. */
  private labelSizes = new WeakMap<HTMLElement, [number, number]>();
  private labelSide = new Map<string, LabelSide>();
  private planetSide = new WeakMap<HTMLElement, PlanetSide>();
  private tucked = new WeakSet<HTMLElement>();

  constructor(
    private canvas: HTMLCanvasElement,
    private labelLayer: HTMLElement,
    private planetLayer: HTMLElement,
    private defs: SystemDef[],
  ) {
    this.tier = pickTier();
    this.n = STAR_COUNT[this.tier];
    this.maxPr = this.tier === 'low' ? 1.5 : 2;
    this.pr = Math.min(devicePixelRatio || 1, this.maxPr);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.setPixelRatio(this.pr);
    this.renderer.setClearColor(0x010105, 1);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    // stars of the galaxy (the swarm that morphs through the story)
    this.shapes.galaxy = galaxyShape(this.n);
    this.shapes.point = pointShape(this.n);

    this.stars = new MorphStars(this.n, this.shapes.galaxy, 'galaxy');
    this.scene.add(this.stars.points);

    this.fx = new GalaxyFX(SKY_COUNT[this.tier]);
    this.scene.add(this.fx.sky, this.fx.disc, this.trails);
    this.fx.setOpacity(1);

    // light for the ship (the only lit object)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    const key = new THREE.DirectionalLight(0xfff1dc, 1.1);
    key.position.set(0, 3, 0);
    const rim = new THREE.DirectionalLight(0x7d93ff, 0.9);
    rim.position.set(-8, 2, 8);
    this.scene.add(key, rim, new THREE.AmbientLight(0x6f7aa0, 0.25));

    // solar systems, the nebula, the core and the ship
    const glow = glowTexture();
    this.beacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.beacon.scale.setScalar(.42);
    this.path.add(this.beacon);
    this.path.visible = false;
    this.systems.add(this.path);
    this.earth = new Earth(glow);
    this.scene.add(this.earth.group);
    this.scene.add(this.systems);
    for (const def of defs) {
      const body: Body =
        def.kind === 'core' ? new Core(def) : def.kind === 'nebula' ? new Nebula(def, glow) : def.kind === 'ship' ? new Ship(def, glow, env) : new StarSystem(def, glow);
      body.group.position.set(...def.pos);
      body.group.scale.setScalar(0.001);
      body.setFade(0);
      this.systems.add(body.group);
      this.bodies.set(def.id, body);
      const label = labelLayer.querySelector<HTMLElement>(`[data-node="${def.id}"]`);
      if (label) this.labels.set(def.id, label);
      if (body.anchors.length) {
        this.planetLabels.set(
          def.id,
          body.anchors.map((a, index) => {
            const el = document.createElement(def.founder ? 'button' : 'span');
            el.inert = true;
            if (el instanceof HTMLButtonElement) {
              el.type = 'button';
              el.style.setProperty('--c', def.color);
              el.setAttribute('aria-controls', 'panel');
              el.addEventListener('click', () => this.onPlanet(index));
            }
            el.className = 'plabel';
            el.textContent = a.name;
            if (a.sub && !def.founder) {
              const small = document.createElement('small');
              a.sub.split(' · ').forEach((part, i) => {
                const piece = document.createElement('span');
                piece.textContent = part;
                small.append(...(i ? [' ', piece] : [piece]));
              });
              el.append(small);
            }
            planetLayer.append(el);
            return { el, anchor: a.obj };
          }),
        );
      }
    }

    // bloom, then tone mapping and sRGB
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), ...GLOW_PHOTO);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.resize();
    addEventListener('resize', () => this.resize());
    // re-measure labels once the display font has loaded
    void document.fonts?.ready.then(() => (this.labelSizes = new WeakMap()));
    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    addEventListener('pointermove', (e) => this.onMove(e), { passive: true });
    addEventListener('pointerup', (e) => this.onUp(e));
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /* ---------------- preparing the heavy shapes ---------------- */

  /** Build the face and the brain in the background, so the story runs smoothly. */
  async prepare() {
    const idle = () => new Promise<void>((r) => ('requestIdleCallback' in window ? requestIdleCallback(() => r(), { timeout: 600 }) : setTimeout(r, 30)));
    const earth = this.earth.load().catch(() => {});
    try {
      const img = new Image();
      img.src = '/xp/portrait-map.jpg';
      await img.decode();
      await idle();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(img, 0, 0);
      this.shapes.portrait = portraitShape(this.n, g.getImageData(0, 0, c.width, c.height));
    } catch {
      // Keep the opening star when the portrait fails to load.
    }
    await idle();
    this.shapes.earth ??= earthShape(this.n);
    this.shapes.screens ??= screenShape(this.n);
    this.shapes.brain ??= brainShape(this.n);
    this.links = synapses(this.shapes.brain);
    this.scene.add(this.links);
    await earth;
  }

  private shape(key: ShapeKey): { shape: Shape; key: ShapeKey } {
    if (key === 'portrait' && !this.shapes.portrait) return { shape: this.shapes.point!, key: 'point' };
    if (key === 'earth') this.shapes.earth ??= earthShape(this.n);
    if (key === 'screens') this.shapes.screens ??= screenShape(this.n);
    if (key === 'brain' && !this.shapes.brain) this.shapes.brain = brainShape(this.n);
    return { shape: this.shapes[key]!, key };
  }

  /* ---------------- camera poses ---------------- */

  private get narrow() {
    return innerWidth <= 760;
  }

  private poseFor(cam: CamKey): Pose {
    const m = this.narrow;
    const O = new THREE.Vector3();
    switch (cam) {
      case 'gate':
        return m ? pose(O, 15.2, 27 * DEG, -12 * DEG, 32 * DEG, 0, 2.65) : pose(O, 10.3, 29 * DEG, -12 * DEG, 17 * DEG, 0, 2.09);
      case 'front':
        return pose(O, m ? 10.6 : 8.7, 0, 0, 0, 0, m ? 1.1 : .59);
      case 'earth':
        return pose(O, m ? 9.5 : 7.35, 0, 0, 0, 0, m ? .95 : .7);
      case 'screens':
        return pose(O, m ? 16 : 7.3, .08, -.12, -.045, 0, m ? 1.25 : .57);
      case 'arrival':
        return pose(O, m ? 19 : 12, 24 * DEG, 0, 0, 0, m ? 2.7 : 1.15);
      case 'brain':
        return pose(BRAIN_CENTER, m ? 6.8 : 4.8, 6 * DEG, 12 * DEG, 0, 0, .36);
      case 'form':
        return pose(O, m ? 18 : 12, 30 * DEG, -24 * DEG, 0, 0, m ? 1.4 : 0.7);
      case 'turn':
        return pose(O, m ? 19.8 : 12.2, 38 * DEG, 8 * DEG, 2 * DEG, 0, m ? 2.6 : 1.3);
      case 'overview':
      default:
        return pose(O, m ? 21 : 13.8, 38 * DEG, 0, 0, 0, m ? .85 : .42);
    }
  }

  /** Where the camera sits to look at one system, keeping it clear of the side panel. */
  private focusPose(body: Body): Pose {
    const at = body.group.getWorldPosition(new THREE.Vector3());
    const id = body.def.id;
    const curAzim = this.pose.azim + this.user.azim;
    let dist = clamp(body.reach * 3.1, 1.6, 4.2);
    let elev = 32 * DEG;
    // look outward from the galaxy, so the bright core stays behind the camera,
    // turning no further than needed from where the visitor is looking now
    const outward = Math.atan2(at.x, at.z) + Math.PI;
    let off = (curAzim - outward) % (Math.PI * 2);
    if (off > Math.PI) off -= Math.PI * 2;
    if (off < -Math.PI) off += Math.PI * 2;
    let azim = outward + clamp(off, -40 * DEG, 40 * DEG);
    if (id === 'janakan') {
      dist = 7;
      elev = 40 * DEG;
      azim = curAzim;
    } else if (body.def.kind === 'ship') {
      dist = 1.05;
      elev = 20 * DEG;
      azim = Math.atan2(at.x, at.z) + 128 * DEG;
    }
    const discovery = id === 'first-light' || id === 'classroom';
    if (body.def.founder || discovery) {
      const width = this.narrow ? innerWidth : innerWidth - Math.min(576, innerWidth * .44);
      const radius = Math.min(width * .40, innerHeight * (this.narrow ? .225 : .365));
      dist = body.reach * this.pxPerUnit(1) / radius;
      if (discovery) dist *= 1.12;
      elev = (this.narrow ? 47 : 36) * DEG;
    } else if (this.narrow) dist *= 1.25;
    const halfH = Math.tan((this.camera.fov * DEG) / 2) * dist;
    const panel = Math.min(576 / innerWidth, .44);
    const panX = this.narrow ? 0 : -(body.def.founder ? panel : .42) * halfH * this.camera.aspect;
    const panY = this.narrow ? (body.def.founder ? .51 : .5) * halfH : 0;
    return pose(at, dist, elev, azim, 0, panX, panY);
  }

  private setPose(to: Pose, dur: number) {
    this.flight = 0;
    // fold the visitor's own orbit into the start, so nothing jumps
    this.pose.azim += this.user.azim;
    this.pose.elev = clamp(this.pose.elev + this.user.elev, -1.3, 1.36);
    this.pose.dist *= this.user.zoom;
    this.user = { azim: 0, elev: 0, zoom: 1 };
    this.poseFrom = clonePose(this.pose);
    this.poseTo = clonePose(to);
    let d = (to.azim - this.poseFrom.azim) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    this.poseTo.azim = this.poseFrom.azim + d;
    if (this.reduce || dur <= 0.02) {
      this.pose = clonePose(this.poseTo);
      this.poseT = 1;
    } else {
      this.poseT = 0;
      this.poseDur = dur;
    }
  }

  private applyCamera() {
    const p = this.pose;
    const elev = clamp(p.elev + this.user.elev, -1.3, 1.36);
    const azim = p.azim + this.user.azim;
    const dist = p.dist * this.user.zoom;
    const ce = Math.cos(elev);
    const pos = this.tmp.set(ce * Math.sin(azim), Math.sin(elev), ce * Math.cos(azim)).multiplyScalar(dist).add(p.target);
    const f = this.tmp2.copy(p.target).sub(pos).normalize();
    const r = new THREE.Vector3().crossVectors(f, Y).normalize();
    const u = new THREE.Vector3().crossVectors(r, f);
    const cr = Math.cos(p.roll);
    const sr = Math.sin(p.roll);
    const up = u.clone().multiplyScalar(cr).addScaledVector(r, sr);
    const right = r.clone().multiplyScalar(cr).addScaledVector(u, -sr);
    // a little parallax from the pointer
    const par = this.reduce ? 0 : this.focused ? .31 : this.mode === 'explore' ? 0.3 : 0.14;
    const shift = right.clone().multiplyScalar(-p.panX + this.smoothPointer.x * par * (dist / 10)).addScaledVector(up, -p.panY + this.smoothPointer.y * par * 0.6 * (dist / 10));
    this.camera.position.copy(pos).add(shift);
    this.camera.up.copy(up);
    this.camera.lookAt(this.tmp2.copy(p.target).add(shift));
  }

  /* ---------------- systems ---------------- */

  private placeSystems(mode: SystemsMode, dur: number) {
    this.systemsMode = mode;
    for (const [id, body] of this.bodies) {
      const def = body.def;
      let p1: THREE.Vector3;
      let s1 = 1;
      let f1 = 1;
      if (mode === 'brain') {
        p1 = def.brain ? brainPoint(...def.brain) : new THREE.Vector3(...def.pos);
        s1 = def.brain ? 0.4 : 0.001;
        f1 = def.brain ? 1 : 0;
      } else if (mode === 'arrival' && def.kind === 'ship') {
        // Place the ship on the sight line to the core, under the camera.
        const m = this.narrow;
        p1 = new THREE.Vector3(0, m ? 2.62 : 1.74, m ? 14.65 : 8.15).applyAxisAngle(Y, -this.stars.spin.angle);
        s1 = m ? 2.2 : 1.75;
      } else if (mode === 'galaxy' || mode === 'arrival') {
        const away = def.hidden || (def.kind === 'ship' && this.mode !== 'explore');
        p1 = new THREE.Vector3(...def.pos);
        f1 = away ? 0 : 1;
        s1 = away ? 0.001 : 1;
      } else {
        p1 = body.group.position.clone();
        s1 = 0.001;
        f1 = 0;
      }
      const cur = this.places.get(id);
      const f0 = cur ? this.fadeOf(cur) : 0;
      const p0 = f0 < 0.02 ? p1.clone() : body.group.position.clone();
      this.places.set(id, { p0, s0: f0 < 0.02 ? 0.001 : body.group.scale.x, f0, p1, s1, f1, t: this.reduce ? 1 : 0, dur: Math.max(dur, 0.01) });
    }
  }

  private fadeOf(pl: Place) {
    return pl.f0 + (pl.f1 - pl.f0) * ease(Math.min(1, pl.t));
  }

  /** These arcs live in galaxy space so they stay attached as the camera turns. */
  traceRoute(ids: string[]) {
    if (!ids.length && !this.previewIds.length) return;
    this.previewIds = ids;
    for (const [id, el] of this.labels) el.classList.toggle('is-linked', ids.includes(id));
    this.path.visible = ids.length > 1;
    if (!this.path.visible) return;
    const points: THREE.Vector3[] = [];
    const positions = ids.map(id => this.bodies.get(id)!.group.position);
    for (let i = 1; i < positions.length; i++) {
      const a = positions[i - 1], b = positions[i];
      const mid = a.clone().lerp(b, .5).addScaledVector(Y, a.distanceTo(b) * .28);
      points.push(...new THREE.QuadraticBezierCurve3(a, mid, b).getPoints(64));
    }
    this.path.geometry.dispose();
    this.path.geometry = new THREE.BufferGeometry().setFromPoints(points);
  }

  revealNode(id: string) {
    const b = this.bodies.get(id);
    if (!b) return;
    b.def.hidden = false;
    if (this.systemsMode === 'galaxy') this.placeSystems('galaxy', 2);
  }

  /* ---------------- the story ---------------- */

  /** The galaxy as it is at the gate: tilted like a photo of a real galaxy. */
  gate() {
    this.mode = 'gate';
    this.stars.morphTo(this.shapes.galaxy!, 'galaxy', 0.01, { spinAxis: Y, spinSpeed: this.reduce ? 0 : 0.022 });
    this.fxTarget = 1;
    this.fx.setOpacity(1);
    this.bloomTarget = GLOW_PHOTO;
    this.labelMode = 'none';
    this.placeSystems('hidden', 0.01);
    this.focused = null;
    this.setPose(this.poseFor('gate'), 0.01);
  }

  collapse() {
    this.traceRoute([]);
    this.mode = 'story';
    this.focused = null;
    this.overview = undefined;
    this.labelMode = 'none';
    this.lit.clear();
    this.placeSystems('hidden', .38);
    this.stars.morphTo(this.shapes.point!, 'point', this.reduce ? .01 : .5, { swirl: .17 });
    this.fxTarget = 0;
    this.bloomTarget = glowSoft(.6);
    this.setPose(this.poseFor('front'), .55);
  }

  applyStep(step: StoryStep, secs: number) {
    const { shape, key } = this.shape(step.shape);
    const galaxy = key === 'galaxy';
    this.earth.group.visible = false;
    if (this.links) this.links.visible = false;
    if (this.stars.current !== key) {
      const dur = galaxy ? 1.95 : key === 'portrait' ? .87 : 1.04;
      this.stars.morphTo(shape, key, this.reduce ? .01 : dur, {
        spinAxis: Y, spinSpeed: galaxy && !this.reduce ? .046 : 0, swirl: galaxy ? 1.25 : .29,
      });
    }
    if (step.cam === 'arrival') this.stars.spin.speed = 0;
    this.fxTarget = galaxy ? 1 : 0;
    this.bloomTarget = galaxy ? GLOW_PHOTO : glowSoft(key === 'earth' ? .085 : key === 'portrait' ? .15 : .25);
    this.setPose(this.poseFor(step.cam), Math.min(secs * .91, 3.4));
    if (step.systems !== this.systemsMode) this.placeSystems(step.systems, galaxy ? 1.75 : .95);
    this.labelMode = step.labels ?? 'none';
    for (const body of this.bodies.values()) body.setEmphasis(1);
  }

  storyTime(step: StoryStep, t: number, duration: number) {
    if (step.shape === 'earth') this.earth.show(t, duration, !this.reduce);
    if (step.shape === 'brain' && this.links) {
      this.links.visible = true;
      const u = this.links.material.uniforms;
      u.alpha.value = this.reduce ? 1 : THREE.MathUtils.smoothstep(t, .52, 1.13);
      u.time.value = this.reduce ? 0 : t * .93;
    }
    if (step.cues) {
      const active = step.cues.findLast(cue => t >= cue.at);
      for (const cue of step.cues) if (t >= cue.at) this.lit.add(cue.id);
      for (const [id, b] of this.bodies) {
        const pulse = active?.id === id ? 1 - THREE.MathUtils.smoothstep(t - active.at, 0, .85) : 0;
        b.setEmphasis(active?.id === id ? 1 + (this.reduce ? 0 : pulse * 1.8) : this.lit.has(id) ? .68 : .23);
      }
    }
  }

  explore() {
    this.mode = 'explore';
    this.earth.group.visible = false;
    if (this.links) this.links.visible = false;
    if (this.stars.current !== 'galaxy') this.stars.morphTo(this.shapes.galaxy!, 'galaxy', this.reduce ? 0.01 : 2.6, { spinAxis: Y, spinSpeed: 0, swirl: 0.9 });
    else this.stars.spin.speed = 0;
    this.fxTarget = 1;
    this.bloomTarget = GLOW_PHOTO;
    this.placeSystems('galaxy', 2.4);
    this.labelMode = 'all';
    this.focus(null);
  }

  focus(id: string | null) {
    const previous = this.focused;
    this.pointerTarget = null;
    this.focused = id;
    for (const [bid, b] of this.bodies) b.setEmphasis(id && bid !== id ? 0.4 : 1);
    if (!id) {
      if (this.mode === 'explore') this.setPose(this.overview ?? this.poseFor('overview'), previous ? 1.65 : 2);
      this.flight = previous ? -1 : 0;
      this.overview = undefined;
      return;
    }
    const b = this.bodies.get(id);
    if (!b) return;
    const settled = this.poseT === 1;
    this.setPose(this.focusPose(b), 1.95);
    if (b instanceof StarSystem) b.arrange(this.poseTo.azim);
    if (!previous) this.overview = settled ? clonePose(this.poseFrom) : this.poseFor('overview');
    this.flight = 1;
  }

  selectPlanet(index: number) {
    this.selected = index;
    if (!this.focused) return;
    this.planetLabels.get(this.focused)?.forEach(({el}, i) => {
      el.setAttribute('aria-pressed', String(i === index));
    });
  }

  /**
   * Easter egg: swing round behind the visitor's ship, watch it jump to warp towards the core,
   * then come back round to see it drop out of warp. Returns the seconds until the jump, or null.
   */
  warp(): number | null {
    const ship = this.ship();
    if (!ship || ship.warping || this.warpPlan || this.mode !== 'explore') return null;
    if (this.reduce) return ship.warp(true) ? 0 : null;
    this.warpPlan = { stage: 'chase', t: 0 };
    this.setPose(this.chasePose(ship), CHASE_SECS);
    return CHASE_SECS;
  }

  /** Behind the ship and a little to one side, looking past it towards the core. */
  private chasePose(ship: Ship): Pose {
    const p = this.focusPose(ship);
    p.azim = Math.atan2(p.target.x, p.target.z) + 4 * DEG;
    p.elev = 11 * DEG;
    p.dist *= 1.15;
    p.panX *= 1.15;
    p.panY *= 1.15;
    return p;
  }

  private stepWarpPlan(dt: number) {
    const plan = this.warpPlan;
    const ship = this.ship();
    if (!plan || !ship) return;
    plan.t += dt;
    if (plan.stage === 'chase' && plan.t >= CHASE_SECS) {
      ship.warp(false);
      plan.stage = 'jump';
      plan.t = 0;
    } else if (plan.stage === 'jump' && plan.t >= 1.15) {
      // come back round to the front while it's away, to watch it drop back in
      if (this.focused === ship.def.id) this.setPose(this.focusPose(ship), 1.8);
      plan.stage = 'return';
    } else if (plan.stage === 'return' && !ship.warping) {
      this.warpPlan = null;
    }
  }

  /** Easter egg: a transporter shimmer round the visitor's ship. */
  beam() {
    return this.ship()?.beam() ?? false;
  }

  private ship() {
    for (const b of this.bodies.values()) if (b instanceof Ship) return b;
    return null;
  }

  /* ---------------- input ---------------- */

  private onDown(e: PointerEvent) {
    this.drag = { down: true, moved: 0, x: e.clientX, y: e.clientY };
  }

  private onMove(e: PointerEvent) {
    this.pointerTarget = e.pointerType === 'mouse' && e.target instanceof HTMLElement ? e.target : null;
    this.pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    if (!this.drag.down) return;
    const dx = e.clientX - this.drag.x;
    const dy = e.clientY - this.drag.y;
    this.drag.moved += Math.abs(dx) + Math.abs(dy);
    this.drag.x = e.clientX;
    this.drag.y = e.clientY;
    if (this.mode !== 'explore') return;
    this.user.azim -= dx * 0.005;
    const base = this.pose.elev;
    this.user.elev = clamp(this.user.elev + dy * 0.004, 0.1 - base, 1.3 - base);
  }

  private onUp(e: PointerEvent) {
    if (!this.drag.down) return;
    this.drag.down = false;
    if (this.drag.moved > 8 || this.mode !== 'explore') return;
    const ndc = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    const planet = this.planetAt(ndc);
    if (planet >= 0) this.onPlanet(planet);
    else {
      const id = this.pickAt(ndc);
      if (id) this.onPick(id);
    }
  }

  private onWheel(e: WheelEvent) {
    if (this.mode !== 'explore') return;
    e.preventDefault();
    this.user.zoom = clamp(this.user.zoom * Math.exp(e.deltaY * 0.001), this.focused ? 0.6 : 0.55, this.focused ? 2.2 : 1.5);
  }

  /** Let touch targets extend past the small planet meshes. */
  private planetAt(ndc: THREE.Vector2) {
    const body = this.focused && this.bodies.get(this.focused);
    if (!body || !body.def.founder || this.poseT < .85) return -1;
    let best = -1, distance = 25;
    body.anchors.forEach(({obj}, i) => {
      const v = obj.getWorldPosition(this.tmp).project(this.camera);
      const d = Math.hypot((v.x - ndc.x) * innerWidth / 2, (v.y - ndc.y) * innerHeight / 2);
      if (v.z < 1 && d < distance) { best = i; distance = d; }
    });
    return best;
  }

  private pickAt(ndc: THREE.Vector2): string | null {
    if (this.focused && this.bodies.get(this.focused)?.def.founder) return null;
    this.raycaster.setFromCamera(ndc, this.camera);
    const picks = [...this.bodies.values()].filter((b) => b.group.visible && !b.def.hidden).map((b) => b.pick);
    const hit = this.raycaster.intersectObjects(picks, false)[0];
    return hit ? (hit.object.userData.id as string) : null;
  }

  /* ---------------- frame loop ---------------- */

  private sizeOf(el: HTMLElement): [number, number] {
    let size = this.labelSizes.get(el);
    if (!size) {
      size = [el.offsetWidth, el.offsetHeight];
      if (size[0]) this.labelSizes.set(el, size);
    }
    return size;
  }

  private resize() {
    this.labelSizes = new WeakMap();
    const w = innerWidth;
    const h = innerHeight;
    const oldAspect = this.camera.aspect;
    this.camera.aspect = w / h;
    this.camera.fov = this.narrow ? 62 : 50;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.pr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.pr);
    this.composer.setSize(w, h);
    this.stars.setViewport(h * this.pr, this.camera.fov, this.pr);
    if (this.mode === 'gate') this.setPose(this.poseFor('gate'), 0);
    if (this.focused && this.mode === 'explore' && this.overview && this.camera.aspect !== oldAspect) {
      this.overview = this.poseFor('overview');
      this.setPose(this.focusPose(this.bodies.get(this.focused)!), 0);
    }
  }

  /** Drop resolution on slow devices so the galaxy keeps moving smoothly. */
  private adapt(dt: number) {
    if (++this.frames < 90) return;
    if (dt > 1 / 38) this.slowFrames++;
    else this.slowFrames = Math.max(0, this.slowFrames - 1);
    if (this.slowFrames > 45 && this.pr > 1) {
      this.pr = Math.max(1, this.pr - 0.25);
      this.slowFrames = 0;
      this.resize();
    }
  }

  private frame() {
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), this.mode === 'story' ? .25 : this.maxDt);
    const t = this.reduce ? 0 : this.timer.getElapsed();
    this.adapt(dt);
    const moving = !this.reduce;

    this.stars.update(dt, t);
    if (this.stars.current === 'galaxy') this.fxAngle = this.stars.spin.angle;
    this.fx.disc.rotation.y = this.fxAngle;
    const fxNow = this.fx.currentOpacity;
    const company = this.focused && this.bodies.get(this.focused)?.def.founder;
    const fxTarget = company ? .45 : this.fxTarget;
    const fxRate = fxTarget > fxNow ? 1.35 : 8;
    this.fx.setOpacity(fxNow + (fxTarget - fxNow) * (1 - Math.exp(-dt * fxRate)));
    this.fx.update(t, this.pr, this.camera);
    const dim = company ? .14 : this.focused && this.focused !== 'janakan' ? .34 : 1;
    const opacity = this.stars.material.uniforms.uOpacity;
    opacity.value += (dim - opacity.value) * (1 - Math.exp(-dt * 3));
    const kb = 1 - Math.exp(-dt * 2);
    const [bs, br, bt] = this.bloomTarget;
    this.bloom.strength += (bs - this.bloom.strength) * kb;
    this.bloom.radius += (br - this.bloom.radius) * kb;
    this.bloom.threshold += (bt - this.bloom.threshold) * kb;

    // systems turn with the galaxy while it forms, and stay put inside the brain
    this.systems.rotation.y = this.stars.current === 'galaxy' ? this.stars.spin.angle : 0;
    for (const [id, body] of this.bodies) {
      const pl = this.places.get(id);
      if (pl) {
        if (pl.t < 1) pl.t = Math.min(1, pl.t + dt / pl.dur);
        const k = ease(pl.t);
        body.group.position.lerpVectors(pl.p0, pl.p1, k);
        body.group.scale.setScalar(pl.s0 + (pl.s1 - pl.s0) * k);
        if (body instanceof StarSystem) {
          body.setInterest(this.hover === id || this.previewIds.includes(id), this.focused === id, !!company, this.selected, moving ? dt : 1);
        }
        body.setFade(this.fadeOf(pl));
      }
      if (body instanceof Ship) body.aim(this.tmp.set(0, 0, 0));
      body.update(dt, t, moving, this.camera);
    }
    if (this.path.visible) {
      const points = this.path.geometry.getAttribute('position');
      const progress = this.reduce ? .5 : (t * .38) % 1;
      this.beacon.position.fromBufferAttribute(points, Math.floor(progress * (points.count - 1)));
      this.beacon.visible = !this.reduce;
    }
    this.stepWarpPlan(dt);

    // camera
    if (this.poseT < 1) {
      this.poseT = Math.min(1, this.poseT + dt / this.poseDur);
      const k = this.flight ? THREE.MathUtils.smootherstep(this.poseT, 0, 1) : ease(this.poseT);
      const a = this.poseFrom;
      const b = this.poseTo;
      this.pose.target.lerpVectors(a.target, b.target, k);
      this.pose.dist = a.dist + (b.dist - a.dist) * k;
      this.pose.elev = a.elev + (b.elev - a.elev) * k;
      this.pose.azim = a.azim + (b.azim - a.azim) * k;
      this.pose.roll = a.roll + (b.roll - a.roll) * k;
      this.pose.panX = a.panX + (b.panX - a.panX) * k;
      this.pose.panY = a.panY + (b.panY - a.panY) * k;
    }
    this.trails.visible = this.flight !== 0 && this.poseT < 1;
    if (this.trails.visible) {
      this.trails.material.uniforms.phase.value = this.flight > 0 ? this.poseT : 1 - this.poseT;
      this.trails.material.uniforms.aspect.value = this.camera.aspect;
    }
    if (moving) {
      if (this.mode === 'explore' && !this.focused && this.poseT === 1 && !this.drag.down && !this.hover) this.user.azim += dt * 0.018;
      if (this.mode === 'gate') this.pose.azim += dt * 0.004;
      this.smoothPointer.lerp(this.pointer, 1 - Math.exp(-dt * 2.5));
    }
    this.applyCamera();

    if (this.mode === 'explore' && this.frames % 3 === 0) {
      const target = this.fine.matches && !this.drag.down ? this.pointerTarget : null;
      const onCanvas = target === this.canvas;
      const planet = onCanvas ? this.planetAt(this.pointer) : -1;
      const label = target?.closest<HTMLElement>('[data-node]') ?? this.labelLayer.querySelector<HTMLElement>(':focus-visible');
      const id = this.focused || this.poseT < .85 ? null : label?.dataset.node ?? (onCanvas ? this.pickAt(this.pointer) : null);
      if (id !== this.hover) {
        this.hover = id;
        this.onHover(id);
      }
      if (this.focused) this.planetLabels.get(this.focused)?.forEach(({el}, i) => el.classList.toggle('is-hover', i === planet));
      this.canvas.style.cursor = id || planet >= 0 ? 'pointer' : '';
    }

    this.composer.render(dt);
    this.placeLabels();
  }

  /* ---------------- labels ---------------- */

  private pxPerUnit(depth: number) {
    return innerHeight / 2 / Math.tan((this.camera.fov * DEG) / 2) / Math.max(depth, 0.01);
  }

  private placeLabels() {
    const w = innerWidth;
    const h = innerHeight;
    const v = this.tmp;
    const camPos = this.camera.position;
    const taken: number[][] = [];
    const shown: { id: string; el: HTMLElement; x: number; y: number; off: number; rank: number }[] = [];
    for (const [id, el] of this.labels) {
      const b = this.bodies.get(id)!;
      const pl = this.places.get(id);
      const fade = pl ? this.fadeOf(pl) : 0;
      const wanted =
        !b.def.hidden &&
        fade > 0.6 &&
        !(b instanceof Ship && b.away) &&
        (this.labelMode === 'all' || (this.labelMode === 'founders' && this.lit.has(id))) &&
        !this.focused && !(this.flight < 0 && this.poseT < .78);
      b.group.getWorldPosition(v);
      const depth = v.distanceTo(camPos);
      v.project(this.camera);
      const behind = v.z > 1 || v.z < -1;
      if (!wanted || behind) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        el.tabIndex = -1;
        continue;
      }
      const x = (v.x * 0.5 + 0.5) * w;
      const y = (-v.y * 0.5 + 0.5) * h;
      const off = Math.min(0.085 * b.group.scale.x * 3.4 * this.pxPerUnit(depth), 60);
      // Leave room for stars even when their names are hidden.
      const radius = b.def.kind === 'core' ? Math.max(off, Math.min(w, h) * .085) : off * .6;
      taken.push([x - radius, y - radius, x + radius, y + radius]);
      // Keep secondary stars keyboard-accessible without labelling the whole sky at rest.
      if (this.mode === 'explore' && !b.def.founder && this.hover !== id &&
          document.activeElement !== el && !this.previewIds.includes(id)) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        el.tabIndex = 0;
        continue;
      }
      shown.push({ id, el, x, y, off, rank: b.def.kind === 'core' ? 0 : b.def.founder ? 1 : 2 });
    }

    // Each label takes the first side of its star (keeping last frame's if it still fits) where
    // it stays on screen and covers no other label or star. On a phone the galaxy fills the width.
    shown.sort((a, b) => a.rank - b.rank);
    for (const L of shown) {
      const [lw, lh] = this.sizeOf(L.el);
      const at: Record<LabelSide, [number, number]> = {
        r: [L.x + L.off, L.y - lh / 2],
        l: [L.x - L.off - lw, L.y - lh / 2],
        b: [L.x - lw / 2, L.y + L.off * 0.8],
        t: [L.x - lw / 2, L.y - L.off * 0.8 - lh],
      };
      const prev = this.labelSide.get(L.id) ?? 'r';
      let side = prev;
      let best = Infinity;
      for (const s of [prev, ...LABEL_SIDES]) {
        const [lx, ly] = at[s];
        let cost = (Math.max(0, 6 - lx) + Math.max(0, lx + lw - (w - 6))) * lh * 4;
        cost += (Math.max(0, 6 - ly) + Math.max(0, ly + lh - (h - 6))) * lw * 4;
        for (const [a, b, c, d] of taken) {
          const ox = Math.min(lx + lw + 4, c) - Math.max(lx - 4, a);
          const oy = Math.min(ly + lh, d) - Math.max(ly, b);
          if (ox > 0 && oy > 0) cost += ox * oy;
        }
        if (cost < best) {
          best = cost;
          side = s;
          if (cost === 0) break;
        }
      }
      this.labelSide.set(L.id, side);
      const lx = Math.min(Math.max(at[side][0], 6), w - lw - 6);
      let ly = at[side][1];
      // In a narrow orbit, reserve another row rather than overlaying two names.
      if (best > 0) {
        for (const delta of [-1, 1, -2, 2, -3, 3, -4, 4, -5, 5]) {
          const y = ly + delta * (lh + 2);
          if (y >= 6 && y + lh < h - 6 && !taken.some(([a,b,c,d]) => lx < c + 3 && lx + lw + 3 > a && y < d && y + lh > b)) {
            ly = y;
            break;
          }
        }
      }
      taken.push([lx, ly, lx + lw, ly + lh]);
      const el = L.el;
      el.classList.toggle('is-flip', side === 'l');
      el.style.transform = `translate(${lx.toFixed(1)}px, ${(ly + lh / 2).toFixed(1)}px)`;
      el.style.opacity = '1';
      el.style.pointerEvents = this.mode === 'explore' ? 'auto' : 'none';
      el.tabIndex = this.mode === 'explore' ? 0 : -1;
      el.classList.toggle('is-hover', this.hover === L.id);
    }

    // Keep planet names in the part of the sky left uncovered by the detail panel.
    const right = this.narrow ? w : w - Math.min(576, w * .44);
    const world = this.focused && this.bodies.get(this.focused)?.def.founder;
    const bottom = this.narrow ? h * (world ? .43 : .38) : h - (this.guiding ? 95 : 0);
    const top = this.narrow && this.guiding ? 115 : world ? (this.narrow ? 61 : 74) : 6;
    // Planet labels: each one can sit at one of eight spots around its planet. The planets keep orbiting,
    // so every frame looks for the spots, for all of a system's labels together, that overlap least.
    // Moving a label costs a little, so labels only move when that clearly helps. When two planets pass
    // so close that no set of spots is free, the smaller label fades out until they part.
    for (const [id, list] of this.planetLabels) {
      const show = this.focused === id && this.poseT > 0.85;
      if (!show) {
        for (const { el } of list) if (!el.inert) { el.style.opacity = '0'; el.inert = true; }
        continue;
      }
      const items: { el: HTMLElement; x: number; y: number; rad: number; size: [number, number] }[] = [];
      for (const { el, anchor } of list) {
        anchor.getWorldPosition(v);
        const depth = v.distanceTo(camPos);
        v.project(this.camera);
        if (v.z > 1) {
          el.inert = true;
          el.style.opacity = '0';
          continue;
        }
        const r = ((anchor as THREE.Mesh).geometry as THREE.SphereGeometry).parameters.radius;
        const rad = r * anchor.getWorldScale(this.tmp2).x * this.pxPerUnit(depth);
        items.push({ el, x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, rad, size: this.sizeOf(el) });
      }
      items.sort((a, b) => b.size[0] * b.size[1] - a.size[0] * a.size[1]);
      const discs = items.map(({ x, y, rad }) => [x - rad, y - rad, x + rad, y + rad]);
      if (world) {
        const center = this.bodies.get(id)!.group.getWorldPosition(v);
        const r = .235 * this.pxPerUnit(center.distanceTo(camPos));
        center.project(this.camera);
        const x = (center.x + 1) * w / 2, y = (1 - center.y) * h / 2;
        discs.push([x - r, y - r, x + r, y + r]);
      }
      // How much box a, kept 4px clear at the sides and 2px above and below, covers box b.
      const hit = (a: number[], b: number[]) => {
        const ox = Math.min(a[2] + 4, b[2]) - Math.max(a[0] - 4, b[0]);
        const oy = Math.min(a[3] + 2, b[3]) - Math.max(a[1] - 2, b[1]);
        return ox > 0 && oy > 0 ? ox * oy : 0;
      };
      const spots = items.map((P) => {
        const [lw, lh] = P.size;
        const k = P.rad * 0.72;
        const at: Record<PlanetSide, [number, number]> = {
          r: [P.x + P.rad + 8, P.y - lh / 2],
          l: [P.x - P.rad - 8 - lw, P.y - lh / 2],
          tr: [P.x + k + 4, P.y - k - 4 - lh],
          br: [P.x + k + 4, P.y + k + 4],
          tl: [P.x - k - 4 - lw, P.y - k - 4 - lh],
          bl: [P.x - k - 4 - lw, P.y + k + 4],
          b: [P.x - lw / 2, P.y + P.rad + 5],
          t: [P.x - lw / 2, P.y - P.rad - 5 - lh],
        };
        const prev = this.planetSide.get(P.el) ?? 'r';
        return PLANET_SIDES.map((side) => {
          const [ax, ly] = at[side];
          const lx = Math.min(Math.max(ax, 6), right - lw - 6);
          const box = [lx, ly, lx + lw, ly + lh];
          let cost = side === prev ? 0 : 60;
          cost += (Math.max(0, 6 - ax) + Math.max(0, ax + lw - (right - 6))) * lh * 4;
          cost += (Math.max(0, top - ly) + Math.max(0, ly + lh - (bottom - 6))) * lw * 4;
          for (const d of discs) cost += hit(box, d);
          return { side, box, cost };
        }).sort((a, b) => a.cost - b.cost);
      });
      // Try the combinations, cheapest spots first, and drop a branch as soon as it costs more than the
      // best full set so far. Leaving every label where it was is the first bound, so a calm frame ends
      // almost at once; the step budget keeps a crowded frame cheap too.
      const n = items.length;
      let best = spots.map((list, i) => list.findIndex((o) => o.side === (this.planetSide.get(items[i].el) ?? 'r')));
      let bound = 0;
      best.forEach((a, i) => {
        bound += spots[i][a].cost;
        for (let j = 0; j < i; j++) bound += hit(spots[i][a].box, spots[j][best[j]].box);
      });
      const pick = new Array<number>(n).fill(0);
      let budget = 3000;
      const search = (i: number, acc: number) => {
        if (i === n) {
          bound = acc;
          best = pick.slice();
          return;
        }
        for (let a = 0; a < spots[i].length && budget > 0; a++) {
          budget--;
          let c = acc + spots[i][a].cost;
          if (c >= bound) break;
          for (let j = 0; j < i && c < bound; j++) c += hit(spots[i][a].box, spots[j][pick[j]].box);
          if (c >= bound) continue;
          pick[i] = a;
          search(i + 1, c);
        }
      };
      search(0, 0);
      const boxes = best.map((a, i) => spots[i][a].box);
      items.forEach((P, i) => {
        const { side, box } = spots[i][best[i]];
        const [lx, ly, , ly1] = box;
        // A label hides while it truly overlaps a bigger one that is showing, and comes back once
        // there is clear space again.
        let tuck = ly < 0 || ly1 > bottom || lx < 0;
        for (let j = 0; j < i; j++) {
          if (this.tucked.has(items[j].el)) continue;
          const B = boxes[j];
          const touching = Math.min(box[2], B[2]) > Math.max(box[0], B[0]) && Math.min(box[3], B[3]) > Math.max(box[1], B[1]);
          if (touching || (this.tucked.has(P.el) && hit(box, B) > 0)) tuck = true;
        }
        if (tuck) this.tucked.add(P.el);
        else this.tucked.delete(P.el);
        this.planetSide.set(P.el, side);
        P.el.classList.toggle('is-flip', side === 'l' || side === 'tl' || side === 'bl');
        P.el.classList.toggle('is-stack', side === 'b' || side === 't');
        P.el.classList.toggle('is-tucked', tuck);
        P.el.style.transform = `translate(${lx.toFixed(1)}px, ${((ly + ly1) / 2).toFixed(1)}px)`;
        if (P.el.inert !== tuck) P.el.inert = tuck;
        P.el.style.opacity = tuck ? '0' : '1';
      });
    }
  }
}

export function webglAvailable(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}
