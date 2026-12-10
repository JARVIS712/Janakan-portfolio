/**
 * The 3D galaxy behind the home page.
 *
 * One particle system (the "mind cloud") morphs between shapes as the intro
 * story plays, then settles as a faint Milky Way around the centre. Company
 * nodes sit around it as glowing stars with slowly turning wireframe glyphs,
 * linked to the centre like a constellation. HTML labels are projected on top
 * so every node stays a real, focusable link.
 */
import * as THREE from 'three';

export type Glyph = 'core' | 'icosa' | 'orbit' | 'octa' | 'dodeca' | 'rings' | 'cluster' | 'nebula' | 'spark' | 'you';

export interface NodeDef {
  id: string;
  label: string;
  glyph: Glyph;
  pos: [number, number, number];
  color: string;
  size: number;
  satellites: number;
  hidden?: boolean;
}

export type ShapeName = 'cloud' | 'point' | 'screens' | 'burst' | 'galaxy' | 'constellation' | 'disc';

const N = 9000;
const BLUE = new THREE.Color('#7b8cff');

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

function glowTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.12, 'rgba(255,255,255,0.85)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.18)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function dotTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.4, 'rgba(255,255,255,0.6)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

export class GalaxyScene {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  world = new THREE.Group();
  nodes = new Map<string, { def: NodeDef; group: THREE.Group; glow: THREE.Sprite; glyph?: THREE.Object3D; line?: THREE.Line; lineMat?: THREE.LineBasicMaterial; satMat?: THREE.PointsMaterial; satLineMat?: THREE.LineBasicMaterial }>();
  labels = new Map<string, HTMLElement>();

  private cloud!: THREE.Points;
  private cloudPos!: Float32Array;
  private from = new Float32Array(N * 3);
  private to = new Float32Array(N * 3);
  private shapes = new Map<ShapeName, Float32Array>();
  private morph = { t: 1, dur: 1 };
  private cloudOpacity = { v: 1, target: 1 };
  private nodesOpacity = { v: 0, target: 0 };

  private cam = { pos: new THREE.Vector3(0, 0, 9), look: new THREE.Vector3(0, 0, 0) };
  private camFrom = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
  private camTo = { pos: new THREE.Vector3(0, 0, 9), look: new THREE.Vector3(0, 0, 0) };
  private camT = { t: 1, dur: 1 };

  private pointer = new THREE.Vector2();
  private drag = { active: false, x: 0, yaw: 0, targetYaw: 0 };
  private clock = new THREE.Clock();
  private focused: string | null = null;
  private youLine?: THREE.Points;
  private glowTex = glowTexture();
  private dotTex = dotTexture();
  private reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  mode: 'gate' | 'story' | 'explore' = 'gate';

  constructor(private canvas: HTMLCanvasElement, private labelLayer: HTMLElement, private defs: NodeDef[]) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor(0x000000, 1);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
    this.scene.add(this.world);
    this.scene.fog = new THREE.FogExp2(0x000000, 0.018);

    this.buildBackground();
    this.buildShapes();
    this.buildCloud();
    this.buildNodes();
    this.resize();

    addEventListener('resize', () => this.resize());
    canvas.addEventListener('pointermove', (e) => this.onMove(e));
    canvas.addEventListener('pointerdown', (e) => { this.drag.active = true; this.drag.x = e.clientX; });
    addEventListener('pointerup', () => (this.drag.active = false));
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /* ---------- building ---------- */

  private buildBackground() {
    // distant stars
    const n = 3500;
    const p = new Float32Array(n * 3);
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(60 + Math.random() * 60);
      p.set([v.x, v.y, v.z], i * 3);
      const warm = Math.random() < 0.3;
      c.set(warm ? [1, 0.92, 0.8] : [0.8, 0.86, 1], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.35, map: this.dotTex, vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false, fog: false }));
    this.scene.add(stars);

    // the Milky Way band across the sky
    const m = 14000;
    const mp = new Float32Array(m * 3);
    const mc = new Float32Array(m * 3);
    const tilt = new THREE.Euler(0.5, 0, -0.45);
    for (let i = 0; i < m; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 90;
      const spread = gauss() * (Math.random() < 0.7 ? 5 : 12);
      const v = new THREE.Vector3(Math.cos(a) * r, spread, Math.sin(a) * r).applyEuler(tilt);
      mp.set([v.x, v.y, v.z], i * 3);
      const k = Math.random();
      mc.set(k < 0.5 ? [0.75, 0.8, 1] : k < 0.85 ? [1, 0.88, 0.72] : [0.85, 0.7, 1], i * 3);
    }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(mp, 3));
    mg.setAttribute('color', new THREE.BufferAttribute(mc, 3));
    this.scene.add(new THREE.Points(mg, new THREE.PointsMaterial({ size: 0.5, map: this.dotTex, vertexColors: true, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));
  }

  private buildShapes() {
    const make = (fn: (i: number, out: THREE.Vector3) => void) => {
      const a = new Float32Array(N * 3);
      const v = new THREE.Vector3();
      for (let i = 0; i < N; i++) { fn(i, v); a.set([v.x, v.y, v.z], i * 3); }
      return a;
    };
    // gate: soft "mind" cloud with lumpy nebulae
    const lumps = Array.from({ length: 7 }, () => new THREE.Vector3().randomDirection().multiplyScalar(0.9 + Math.random() * 0.7));
    this.shapes.set('cloud', make((i, v) => {
      if (i % 3 === 0) v.copy(lumps[i % lumps.length]).add(new THREE.Vector3(gauss(), gauss(), gauss()).multiplyScalar(0.45));
      else v.randomDirection().multiplyScalar(Math.pow(Math.random(), 0.6) * 2.1);
    }));
    this.shapes.set('point', make((_, v) => v.randomDirection().multiplyScalar(Math.pow(Math.random(), 2) * 0.35)));
    // three "screens" (rounded rectangles): designing interfaces
    this.shapes.set('screens', make((i, v) => {
      const s = i % 3;
      const w = s === 1 ? 1.1 : 0.85, h = s === 1 ? 2.1 : 1.7;
      const per = 2 * (w + h);
      let d = Math.random() * per;
      let x: number, y: number;
      if (d < w) { x = d - w / 2; y = h / 2; } else if ((d -= w) < h) { x = w / 2; y = h / 2 - d; } else if ((d -= h) < w) { x = w / 2 - d; y = -h / 2; } else { d -= w; x = -w / 2; y = -h / 2 + d; }
      const jitter = Math.random() < 0.82 ? 0.025 : 0.25;
      v.set(x + (s - 1) * 1.6 + gauss() * jitter, y + gauss() * jitter, (s - 1) * -0.4 + gauss() * 0.05);
    }));
    this.shapes.set('burst', make((_, v) => v.randomDirection().multiplyScalar(3.2 + gauss() * 0.4)));
    const spiral = (scale: number, tiltX: number) => make((i, v) => {
      const disc = Math.random() < 0.2;
      const r = disc ? Math.random() ** 0.7 : Math.random() ** 0.85;
      const arm = i % 4 < 2 ? 0 : 1;
      const t = arm * Math.PI + r * 3.4 + gauss() * (disc ? Math.PI : 0.45 * (1.1 - r * 0.5));
      v.set(Math.cos(t) * r * scale, gauss() * 0.06 * scale * (1 - r), Math.sin(t) * r * scale);
      v.applyAxisAngle(new THREE.Vector3(1, 0, 0), tiltX);
    });
    this.shapes.set('galaxy', spiral(3.4, 1.1));
    this.shapes.set('disc', spiral(2.4, 1.15));
    const visible = this.defs.filter((d) => !d.hidden && d.glyph !== 'you');
    this.shapes.set('constellation', make((i, v) => {
      const d = visible[i % visible.length];
      v.set(...d.pos).add(new THREE.Vector3().randomDirection().multiplyScalar(Math.pow(Math.random(), 2) * 0.55));
    }));
  }

  private buildCloud() {
    this.cloudPos = new Float32Array(this.shapes.get('cloud')!);
    const col = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const k = Math.random();
      col.set(k < 0.6 ? [0.92, 0.93, 1] : k < 0.85 ? [0.7, 0.76, 1] : [1, 0.85, 0.65], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.cloudPos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.cloud = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.045, map: this.dotTex, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.world.add(this.cloud);

    // bright heart of the cloud
    const heart = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    heart.scale.setScalar(1.1);
    heart.name = 'heart';
    this.world.add(heart);
  }

  private glyphFor(def: NodeDef): THREE.Object3D | undefined {
    const mat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 });
    const edges = (geo: THREE.BufferGeometry) => new THREE.LineSegments(new THREE.EdgesGeometry(geo), mat);
    const s = def.size;
    switch (def.glyph) {
      case 'icosa': return edges(new THREE.IcosahedronGeometry(0.42 * s, 1));
      case 'octa': return edges(new THREE.OctahedronGeometry(0.4 * s, 0));
      case 'dodeca': return edges(new THREE.DodecahedronGeometry(0.36 * s, 0));
      case 'orbit': {
        const g = new THREE.Group();
        for (let i = 0; i < 2; i++) {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45 * s, 0.004, 6, 80), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
          ring.rotation.set(i ? 1.2 : -0.5, i ? 0.4 : 0.9, 0);
          g.add(ring);
        }
        return g;
      }
      case 'rings': {
        const g = new THREE.Group();
        for (let i = 1; i <= 3; i++) {
          const ring = new THREE.Mesh(new THREE.RingGeometry(0.18 * i * s, 0.18 * i * s + 0.008, 64), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 - i * 0.1, side: THREE.DoubleSide }));
          g.add(ring);
        }
        return g;
      }
      case 'cluster': return edges(new THREE.BoxGeometry(0.42 * s, 0.42 * s, 0.42 * s));
      default: return undefined;
    }
  }

  private buildNodes() {
    for (const def of this.defs) {
      const group = new THREE.Group();
      group.position.set(...def.pos);
      const color = new THREE.Color(def.color);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.scale.setScalar((def.glyph === 'core' ? 1.4 : def.glyph === 'nebula' ? 2.6 : 0.8) * def.size);
      group.add(glow);

      const glyph = this.glyphFor(def);
      if (glyph) group.add(glyph);

      // planets / satellites around the node
      let satMat: THREE.PointsMaterial | undefined;
      let satLineMat: THREE.LineBasicMaterial | undefined;
      if (def.satellites > 0) {
        const sp = new Float32Array(def.satellites * 3);
        const lines: number[] = [];
        for (let i = 0; i < def.satellites; i++) {
          const a = (i / def.satellites) * Math.PI * 2 + Math.random() * 0.6;
          const r = (def.glyph === 'cluster' ? 1.1 : 0.75) + Math.random() * 0.5;
          const v = new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r * 0.75, gauss() * 0.4);
          sp.set([v.x, v.y, v.z], i * 3);
          lines.push(0, 0, 0, v.x, v.y, v.z);
        }
        const sg = new THREE.BufferGeometry();
        sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
        satMat = new THREE.PointsMaterial({ size: 0.13, map: this.dotTex, color: 0xdde4ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
        group.add(new THREE.Points(sg, satMat));
        const lg = new THREE.BufferGeometry();
        lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
        satLineMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 });
        group.add(new THREE.LineSegments(lg, satLineMat));
      }

      // link to the centre (slightly curved)
      let line: THREE.Line | undefined;
      let lineMat: THREE.LineBasicMaterial | undefined;
      if (def.glyph !== 'core' && def.glyph !== 'you') {
        const end = new THREE.Vector3(...def.pos);
        const mid = end.clone().multiplyScalar(0.5).add(new THREE.Vector3(0, 0.35, 0.3));
        const pts = new THREE.QuadraticBezierCurve3(new THREE.Vector3(), mid, end).getPoints(48);
        lineMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 });
        line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat);
        this.world.add(line);
      }

      if (def.glyph === 'you') {
        // the visitor's dotted blue path into the galaxy
        const start = new THREE.Vector3(...def.pos);
        const pts = new THREE.QuadraticBezierCurve3(start, new THREE.Vector3(start.x * 0.2, start.y * 0.15 + 1.2, 0.6), new THREE.Vector3()).getPoints(70);
        const g = new THREE.BufferGeometry().setFromPoints(pts);
        this.youLine = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.07, map: this.dotTex, color: BLUE, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
        this.world.add(this.youLine);
      }

      group.visible = !def.hidden;
      if (line) line.visible = !def.hidden;
      this.world.add(group);
      this.nodes.set(def.id, { def, group, glow, glyph, line, lineMat, satMat, satLineMat });
      const label = this.labelLayer.querySelector<HTMLElement>(`[data-node="${def.id}"]`);
      if (label) this.labels.set(def.id, label);
    }
  }

  /* ---------- public controls ---------- */

  morphTo(shape: ShapeName, dur = 1.8) {
    this.from.set(this.cloudPos);
    this.to.set(this.shapes.get(shape)!);
    this.morph = { t: 0, dur: this.reduce ? 0.01 : dur };
  }

  setCloudOpacity(v: number) { this.cloudOpacity.target = v; }
  setNodesVisible(on: boolean) { this.nodesOpacity.target = on ? 1 : 0; }

  flyTo(pos: THREE.Vector3, look: THREE.Vector3, dur = 2) {
    this.camFrom.pos.copy(this.cam.pos);
    this.camFrom.look.copy(this.cam.look);
    this.camTo.pos.copy(pos);
    this.camTo.look.copy(look);
    this.camT = { t: 0, dur: this.reduce ? 0.01 : dur };
  }

  gateView() { this.mode = 'gate'; this.flyTo(new THREE.Vector3(0, -1.6, 8.5), new THREE.Vector3(0, -1.6, 0), 0.01); }
  storyView() { this.mode = 'story'; this.flyTo(new THREE.Vector3(0, 0, 7.5), new THREE.Vector3(0, 0, 0), 2.5); }
  overview(dur = 2.4) {
    this.mode = 'explore';
    const narrow = innerWidth < 760;
    this.flyTo(new THREE.Vector3(0.4, narrow ? 1.2 : 0.6, narrow ? 19 : 12.5), new THREE.Vector3(0.4, narrow ? 0.6 : 0.2, 0), dur);
  }

  focus(id: string | null) {
    this.focused = id;
    if (!id) { this.overview(1.8); return; }
    const n = this.nodes.get(id);
    if (!n) return;
    const p = new THREE.Vector3(...n.def.pos).applyMatrix4(this.world.matrixWorld);
    const narrow = innerWidth < 760;
    // keep the focused star left of centre, where the side panel isn't
    const right = new THREE.Vector3(1, 0, 0);
    const look = p.clone().add(right.multiplyScalar(narrow ? 0 : 1.9)).add(new THREE.Vector3(0, narrow ? -1.2 : 0, 0));
    this.flyTo(p.clone().add(new THREE.Vector3(narrow ? 0 : 1.9, narrow ? -0.6 : 0.3, narrow ? 6.5 : 5.2)), look, 1.8);
  }

  revealNode(id: string) {
    const n = this.nodes.get(id);
    if (!n) return;
    n.def.hidden = false;
    n.group.visible = true;
    if (n.line) n.line.visible = true;
  }

  /* ---------- loop ---------- */

  private resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w < 760 ? 62 : 50;
    this.camera.updateProjectionMatrix();
  }

  private onMove(e: PointerEvent) {
    this.pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    if (this.drag.active && this.mode === 'explore') {
      this.drag.targetYaw += (e.clientX - this.drag.x) * 0.004;
      this.drag.targetYaw = Math.max(-0.9, Math.min(0.9, this.drag.targetYaw));
      this.drag.x = e.clientX;
    }
  }

  private frame() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;

    // morph the cloud
    if (this.morph.t < 1) {
      this.morph.t = Math.min(1, this.morph.t + dt / this.morph.dur);
      const k = ease(this.morph.t);
      for (let i = 0; i < N * 3; i++) this.cloudPos[i] = this.from[i] + (this.to[i] - this.from[i]) * k;
      (this.cloud.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
    this.cloudOpacity.v += (this.cloudOpacity.target - this.cloudOpacity.v) * 0.04;
    (this.cloud.material as THREE.PointsMaterial).opacity = this.cloudOpacity.v;
    if (!this.reduce) this.cloud.rotation.y += dt * (this.mode === 'gate' ? 0.06 : 0.02);
    const heart = this.world.getObjectByName('heart') as THREE.Sprite;
    heart.scale.setScalar(0.9 + Math.sin(t * 1.3) * 0.08);

    // nodes fade, glyphs turn, focus colours
    this.nodesOpacity.v += (this.nodesOpacity.target - this.nodesOpacity.v) * 0.05;
    const o = this.nodesOpacity.v;
    for (const [id, n] of this.nodes) {
      const isFocus = this.focused === id;
      const dim = this.focused && !isFocus ? 0.35 : 1;
      (n.glow.material as THREE.SpriteMaterial).opacity = o * dim * (n.def.glyph === 'nebula' ? 0.5 : 1);
      (n.glow.material as THREE.SpriteMaterial).color.lerp(isFocus ? BLUE : new THREE.Color(n.def.color), 0.08);
      if (n.glyph && !this.reduce) { n.glyph.rotation.y += dt * 0.25; n.glyph.rotation.x += dt * 0.08; }
      if (n.glyph) n.glyph.traverse((obj) => {
        const m = (obj as THREE.Mesh).material as THREE.Material & { opacity: number };
        if (m && 'opacity' in m) m.opacity = o * dim * 0.6;
      });
      if (n.satMat) n.satMat.opacity = o * dim * 0.9;
      if (n.satLineMat) n.satLineMat.opacity = o * dim * 0.1;
      if (n.lineMat) {
        n.lineMat.opacity = o * (isFocus ? 0.85 : this.focused ? 0.06 : 0.16);
        n.lineMat.color.lerp(isFocus ? BLUE : new THREE.Color(0xffffff), 0.1);
      }
    }
    if (this.youLine) {
      const m = this.youLine.material as THREE.PointsMaterial;
      m.opacity = o * (0.55 + Math.sin(t * 2) * 0.25);
    }

    // camera tween + gentle parallax + drag yaw
    if (this.camT.t < 1) {
      this.camT.t = Math.min(1, this.camT.t + dt / this.camT.dur);
      const k = ease(this.camT.t);
      this.cam.pos.lerpVectors(this.camFrom.pos, this.camTo.pos, k);
      this.cam.look.lerpVectors(this.camFrom.look, this.camTo.look, k);
    }
    this.drag.yaw += (this.drag.targetYaw - this.drag.yaw) * 0.06;
    this.world.rotation.y = this.drag.yaw + (this.reduce || this.mode !== 'explore' || this.focused ? 0 : Math.sin(t * 0.05) * 0.12);
    const par = this.reduce ? 0 : this.mode === 'explore' ? 0.35 : 0.15;
    this.camera.position.set(this.cam.pos.x + this.pointer.x * par, this.cam.pos.y + this.pointer.y * par * 0.6, this.cam.pos.z);
    this.camera.lookAt(this.cam.look);

    this.renderer.render(this.scene, this.camera);
    this.placeLabels(o);
  }

  private placeLabels(o: number) {
    const v = new THREE.Vector3();
    for (const [id, el] of this.labels) {
      const n = this.nodes.get(id)!;
      if (n.def.hidden || o < 0.05) { el.style.opacity = '0'; el.style.pointerEvents = 'none'; continue; }
      n.group.getWorldPosition(v);
      v.project(this.camera);
      const behind = v.z > 1;
      const x = (v.x * 0.5 + 0.5) * innerWidth;
      const y = (-v.y * 0.5 + 0.5) * innerHeight;
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      const dim = this.focused && this.focused !== id ? 0.35 : 1;
      el.style.opacity = behind ? '0' : String(o * dim);
      el.style.pointerEvents = behind ? 'none' : 'auto';
      el.classList.toggle('is-focus', this.focused === id);
    }
  }
}

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}
