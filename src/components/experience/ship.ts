/**
 * The visitor's ship: a small homage to the starship Enterprise, built from
 * simple shapes (no outside models). It points at the galactic core, can jump
 * to warp and drop back, and shimmers when someone asks to be beamed up.
 *
 * Model space: the nose points along +z and up is +y, so port (left) is +x.
 */
import * as THREE from 'three';
import { pickSphere, type Anchor, type Body, type SystemDef } from './systems';
import { rng } from './noise';

const SCALE = 0.42;

// Saucer outline as (radius, height), bottom to top; the lathe spins it round the y axis.
const SAUCER_BOTTOM: [number, number][] = [
  [0, -0.046], [0.022, -0.044], [0.042, -0.037], [0.056, -0.031], [0.12, -0.024], [0.2, -0.013], [0.242, -0.005],
];
const SAUCER_TOP: [number, number][] = [
  [0.25, 0], [0.246, 0.008], [0.2, 0.02], [0.12, 0.033], [0.072, 0.041], [0.05, 0.05], [0.034, 0.056], [0.018, 0.061], [0, 0.063],
];
const SAUCER_AT = new THREE.Vector3(0, 0.1, 0.27);

// Engineering hull and nacelles as (radius, position along the length), rear to front.
const ENGINEERING: [number, number][] = [
  [0, -0.24], [0.028, -0.238], [0.034, -0.22], [0.04, -0.16], [0.048, -0.06], [0.055, 0.04], [0.058, 0.11],
  [0.057, 0.16], [0.052, 0.195], [0.042, 0.218], [0.032, 0.226], [0, 0.222],
];
const ENGINEERING_AT = new THREE.Vector3(0, -0.075, -0.17);
const NACELLE: [number, number][] = [
  [0, -0.272], [0.01, -0.268], [0.022, -0.245], [0.028, -0.2], [0.03, -0.12], [0.03, 0.2], [0.029, 0.232], [0.026, 0.246], [0, 0.248],
];

// Warp, in seconds from "engage": spool up, stretch away, gone, then drop back in.
const JUMP = 0.7;
const GONE = 1.0;
const BACK = 3.2;
const ARRIVED = 3.55;
const DONE = 3.8;
const BEAM_END = 2.6;
/** How far the nose and the tail reach along z, so the warp stretch can hold one end still. */
const NOSE = 0.52;
const TAIL = 0.53;
// the transporter column stands over the middle of the ship
const BEAM_AT = new THREE.Vector3(0, 0.12, 0.12);

const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
/** A soft pulse around c, w wide on each side. */
const pulse = (t: number, c: number, w: number) => {
  const x = (t - c) / w;
  return Math.abs(x) >= 1 ? 0 : (1 - x * x) ** 2;
};

/** Height of the saucer's top surface at radius r, relative to its centre. */
function saucerTop(r: number) {
  for (let i = 1; i < SAUCER_TOP.length; i++) {
    const [r0, y0] = SAUCER_TOP[i - 1];
    const [r1, y1] = SAUCER_TOP[i];
    if (r <= r0 && r >= r1) return y0 + (y1 - y0) * ((r0 - r) / (r0 - r1));
  }
  return r > SAUCER_TOP[0][0] ? SAUCER_TOP[0][1] : SAUCER_TOP[SAUCER_TOP.length - 1][1];
}

const outline = (pts: [number, number][]) => pts.map(([r, y]) => new THREE.Vector2(r, y));

/** A body of revolution lying along z with its front at +z, squeezed sideways by `narrow`. */
function alongZ(pts: [number, number][], segments: number, narrow: number) {
  return new THREE.LatheGeometry(outline(pts), segments).rotateX(Math.PI / 2).scale(narrow, 1, 1);
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}

/** Pale plating with faint panel lines, wrapped round the saucer. */
function platingTexture() {
  const [c, g] = canvas(1024, 256);
  g.fillStyle = '#e6e9ef';
  g.fillRect(0, 0, c.width, c.height);
  const rand = rng(1701);
  for (let i = 0; i < 320; i++) {
    const t = 196 + Math.floor(rand() * 44);
    g.fillStyle = `rgba(${t - 28}, ${t - 22}, ${t - 8}, ${0.05 + rand() * 0.09})`;
    g.fillRect(rand() * c.width, rand() * c.height, 16 + rand() * 64, 5 + rand() * 18);
  }
  g.strokeStyle = 'rgba(78, 88, 108, 0.3)';
  g.lineWidth = 1.4;
  g.beginPath();
  for (let i = 0; i < 36; i++) {
    const x = (i / 36) * c.width;
    g.moveTo(x, 0);
    g.lineTo(x, c.height);
  }
  for (const v of [0.14, 0.3, 0.45, 0.58, 0.7, 0.82]) {
    g.moveTo(0, v * c.height);
    g.lineTo(c.width, v * c.height);
  }
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** The registry, painted across the top of the saucer. */
function registryTexture() {
  const [c, g] = canvas(512, 96);
  g.fillStyle = 'rgba(30, 36, 50, 0.88)';
  g.font = '700 74px "Helvetica Neue", Helvetica, Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.translate(256, 50);
  g.scale(0.86, 1);
  g.fillText('NCC-1701', 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

type Glow = { m: THREE.SpriteMaterial; base: number; blink?: number; flicker?: number };

export class Ship implements Body {
  group = new THREE.Group();
  pick: THREE.Mesh;
  anchors: Anchor[] = [];
  reach = 0.32;
  readonly model = new THREE.Group();
  /** Everything that stretches at warp. */
  private rig = new THREE.Group();
  private glows: Glow[] = [];
  private trails: THREE.Mesh<THREE.ConeGeometry, THREE.ShaderMaterial>[] = [];
  private hull: THREE.MeshStandardMaterial[] = [];
  private windows: THREE.PointsMaterial;
  private flash: THREE.SpriteMaterial;
  private flashSprite: THREE.Sprite;
  private sparkle: THREE.Points;
  private sparkleMat: THREE.PointsMaterial;
  private column: THREE.SpriteMaterial;
  private columnSprite: THREE.Sprite;
  /** Per sparkle: angle, radius, height, phase. */
  private sparkleSeed: Float32Array;
  private fade = 1;
  private emph = 1;
  private warpT = -1;
  private gentle = false;
  private beamT = -1;

  constructor(public def: SystemDef, glow: THREE.Texture, env: THREE.Texture | null) {
    const paint = (color: number, roughness: number, map: THREE.Texture | null = null) => {
      const m = new THREE.MeshStandardMaterial({
        color, map, metalness: 0.25, roughness, envMap: env, envMapIntensity: 0.35,
        emissive: new THREE.Color(0.62, 0.78, 1), emissiveIntensity: 0,
      });
      this.hull.push(m);
      return m;
    };
    const plating = paint(0x8e949e, 0.55, platingTexture());
    const hullMat = paint(0x868d98, 0.52);
    const trim = paint(0x474d58, 0.6);
    const lit = (r: number, g: number, b: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b) });

    // primary hull: the saucer, with the bridge on top and a sensor dome below
    const saucer = new THREE.Mesh(new THREE.LatheGeometry(outline([...SAUCER_BOTTOM, ...SAUCER_TOP]), 72), plating);
    saucer.position.copy(SAUCER_AT);
    this.rig.add(saucer);

    // registry across the front of the saucer, reading forward, bent to follow its curve
    const reg = new THREE.PlaneGeometry(0.17, 0.034, 24, 2);
    const p = reg.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = -p.getX(i);
      const z = 0.125 + p.getY(i);
      p.setXYZ(i, x, saucerTop(Math.hypot(x, z)) + 0.0012, z);
    }
    reg.computeVertexNormals();
    const decal = new THREE.Mesh(
      reg,
      new THREE.MeshStandardMaterial({
        map: registryTexture(), transparent: true, depthWrite: false, metalness: 0.1, roughness: 0.6, envMap: env, envMapIntensity: 0.4,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }),
    );
    decal.position.copy(SAUCER_AT);
    decal.renderOrder = 2;
    this.rig.add(decal);

    // impulse engines at the back of the saucer
    const iy = SAUCER_AT.y + saucerTop(0.165) + 0.004;
    const iz = SAUCER_AT.z - 0.165;
    const impulse = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.016, 0.05), hullMat);
    impulse.position.set(0, iy, iz);
    this.rig.add(impulse);
    const thrust = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.009).rotateY(Math.PI), lit(2.4, 0.5, 0.22));
    thrust.position.set(0, iy, iz - 0.0255);
    this.rig.add(thrust);
    for (const s of [1, -1]) this.addGlow(glow, new THREE.Vector3(0.018 * s, iy, iz - 0.03), '#ff5a2a', 0.07, 0.8);

    // the neck, sloping back and down to the engineering hull
    const neck = new THREE.Shape();
    neck.moveTo(0.17, 0.09);
    neck.lineTo(0.075, 0.09);
    neck.lineTo(-0.13, -0.045);
    neck.lineTo(0, -0.045);
    neck.closePath();
    const neckGeo = new THREE.ExtrudeGeometry(neck, { depth: 0.024, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2 });
    neckGeo.rotateY(-Math.PI / 2).translate(0.012, 0, 0);
    this.rig.add(new THREE.Mesh(neckGeo, hullMat));

    // engineering hull with the deflector dish at the front
    const eng = new THREE.Mesh(alongZ(ENGINEERING, 48, 0.86), hullMat);
    eng.position.copy(ENGINEERING_AT);
    this.rig.add(eng);
    const dishAt = new THREE.Vector3(0, ENGINEERING_AT.y - 0.001, ENGINEERING_AT.z + 0.223);
    const dish = new THREE.Mesh(new THREE.CircleGeometry(0.026, 40), lit(0.55, 0.85, 2.3));
    dish.position.copy(dishAt);
    dish.scale.x = 0.86;
    this.rig.add(dish);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.029, 0.0045, 8, 40), trim);
    rim.position.copy(dishAt);
    rim.scale.x = 0.86;
    this.rig.add(rim);
    this.addGlow(glow, dishAt.clone().setZ(dishAt.z + 0.012), '#8ec5ff', 0.16, 0.9);

    // two warp nacelles on swept pylons
    for (const side of [1, -1]) {
      const base = new THREE.Vector3(0.026 * side, -0.06, -0.24);
      const top = new THREE.Vector3(0.155 * side, 0.088, -0.3);
      const y = top.clone().sub(base);
      const len = y.length();
      y.normalize();
      const z = new THREE.Vector3(0, 0, 1).addScaledVector(y, -y.z).normalize();
      const x = new THREE.Vector3().crossVectors(y, z);
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.011, len, 0.068), hullMat);
      pylon.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
      pylon.position.copy(base).add(top).multiplyScalar(0.5);
      this.rig.add(pylon);

      const at = new THREE.Vector3(0.155 * side, 0.095, -0.255);
      const nacelle = new THREE.Mesh(alongZ(NACELLE, 36, 0.82), hullMat);
      nacelle.position.copy(at);
      this.rig.add(nacelle);
      // blue warp grilles down both sides
      for (const s of [1, -1]) {
        const grille = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.013, 0.36), lit(0.32, 0.6, 2.5));
        grille.position.set(at.x + s * 0.0235, at.y, at.z + 0.02);
        this.rig.add(grille);
      }
      // red bussard collector at the front, and a strobe at the tail
      const bussard = new THREE.Mesh(new THREE.SphereGeometry(0.0262, 28, 18), lit(2.6, 0.34, 0.16));
      bussard.scale.set(0.82, 1, 0.8);
      bussard.position.set(at.x, at.y, at.z + 0.244);
      this.rig.add(bussard);
      this.addGlow(glow, new THREE.Vector3(at.x, at.y, at.z + 0.262), '#ff4628', 0.12, 1, undefined, side);
      this.addGlow(glow, new THREE.Vector3(at.x, at.y, at.z - 0.275), '#ffffff', 0.045, 1, side > 0 ? 0 : 0.4);
      const exhaust = new THREE.Mesh(new THREE.ConeGeometry(.021, .48, 16, 1, true), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        uniforms: { power: { value: 0 } },
        vertexShader: `varying float v; void main(){v=uv.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `varying float v; uniform float power; void main(){gl_FragColor=vec4(.15,.5,1.6,power*(1.-v)*(1.-v));}`,
      }));
      exhaust.position.set(at.x,at.y,at.z-.515);
      exhaust.rotation.x = -Math.PI/2;
      this.rig.add(exhaust);
      this.trails.push(exhaust);
    }

    // running lights: red to port, green to starboard, a white beacon on the bridge
    this.addGlow(glow, new THREE.Vector3(0.252, SAUCER_AT.y, SAUCER_AT.z), '#ff3b3b', 0.05, 0.9);
    this.addGlow(glow, new THREE.Vector3(-0.252, SAUCER_AT.y, SAUCER_AT.z), '#38ff7a', 0.05, 0.9);
    this.addGlow(glow, new THREE.Vector3(0, SAUCER_AT.y + 0.067, SAUCER_AT.z), '#ffffff', 0.035, 0.8, 0.2);

    // lit windows round the saucer rim and along the engineering hull
    const rand = rng(1966);
    const wp: number[] = [];
    const wc: number[] = [];
    const window_ = (x: number, y: number, z: number) => {
      const b = 0.45 + rand() * 0.55;
      wp.push(x, y, z);
      wc.push(1.5 * b, 1.32 * b, 0.95 * b);
    };
    for (let i = 0; i < 84; i++) {
      if (rand() < 0.22) continue;
      const a = (i / 84) * Math.PI * 2;
      window_(SAUCER_AT.x + Math.cos(a) * 0.2515, SAUCER_AT.y + 0.0015, SAUCER_AT.z + Math.sin(a) * 0.2515);
    }
    for (const s of [1, -1]) {
      for (let i = 0; i < 9; i++) {
        const zz = ENGINEERING_AT.z - 0.12 + i * 0.03;
        window_(s * 0.0505, ENGINEERING_AT.y + 0.012, zz);
      }
    }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
    wg.setAttribute('color', new THREE.Float32BufferAttribute(wc, 3));
    this.windows = new THREE.PointsMaterial({ size: 0.0055, map: glow, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const windows = new THREE.Points(wg, this.windows);
    windows.renderOrder = 6;
    this.rig.add(windows);

    // the flash when it jumps to warp or drops out of it
    this.flash = new THREE.SpriteMaterial({ map: glow, color: new THREE.Color(1.5, 1.8, 2.8), transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, opacity: 0 });
    this.flashSprite = new THREE.Sprite(this.flash);
    this.flashSprite.renderOrder = 8;
    this.flashSprite.visible = false;
    this.model.add(this.flashSprite);

    // transporter shimmer: a soft column of light, with sparkles that gather onto the ship
    this.column = new THREE.SpriteMaterial({ map: glow, color: new THREE.Color(0.75, 0.95, 1.7), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
    this.columnSprite = new THREE.Sprite(this.column);
    this.columnSprite.visible = false;
    this.columnSprite.renderOrder = 8;
    this.columnSprite.position.copy(BEAM_AT);
    this.model.add(this.columnSprite);
    const n = 220;
    this.sparkleSeed = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) this.sparkleSeed.set([rand() * Math.PI * 2, 0.02 + 0.2 * Math.sqrt(rand()), rand() * 2 - 1, rand()], i * 4);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    sg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.sparkleMat = new THREE.PointsMaterial({ size: 0.022, map: glow, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.sparkle = new THREE.Points(sg, this.sparkleMat);
    this.sparkle.visible = false;
    this.sparkle.frustumCulled = false;
    this.sparkle.renderOrder = 8;
    this.model.add(this.sparkle);

    this.model.add(this.rig);
    this.model.scale.setScalar(SCALE);
    this.group.add(this.model);
    this.pick = pickSphere(0.3, def.id);
    this.group.add(this.pick);
  }

  private addGlow(tex: THREE.Texture, at: THREE.Vector3, color: string, scale: number, base: number, blink?: number, flicker?: number) {
    const m = new THREE.SpriteMaterial({ map: tex, color: new THREE.Color(color).multiplyScalar(2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const s = new THREE.Sprite(m);
    s.position.copy(at);
    s.scale.setScalar(scale);
    s.renderOrder = 7;
    this.rig.add(s);
    this.glows.push({ m, base, blink, flicker });
  }

  /** Point the nose at a spot in the galaxy (in world space). */
  aim(target: THREE.Vector3) {
    this.model.lookAt(target);
  }

  /** True from "engage" until it's back in place. */
  get warping() {
    return this.warpT >= 0;
  }

  /** True while it's away at warp, so the scene can hide its label. */
  get away() {
    return this.warpT >= GONE && this.warpT < BACK;
  }

  /** Jump to warp and come back a few seconds later. `gentle` skips the stretch. */
  warp(gentle: boolean) {
    if (this.warpT >= 0 || this.fade < 0.9) return false;
    this.warpT = 0;
    this.gentle = gentle;
    return true;
  }

  /** A transporter shimmer gathering onto the ship. */
  beam() {
    if (this.fade < 0.9 || this.away) return false;
    this.beamT = 0;
    this.sparkle.visible = true;
    this.columnSprite.visible = true;
    return true;
  }

  setFade(v: number) {
    this.fade = v;
    this.group.visible = v > 0.003;
    this.model.scale.setScalar(SCALE * (0.6 + 0.4 * v));
  }
  setEmphasis(v: number) {
    this.emph = v;
  }

  update(dt: number, time: number, moving: boolean) {
    const k = this.fade * (0.4 + 0.6 * this.emph);
    const charge = this.stepWarp(dt, k);
    for (const g of this.glows) {
      let on = 1;
      if (g.blink !== undefined) on = Math.sin((time + g.blink) * 3.1) > 0.55 ? 1 : 0.12;
      else if (g.flicker !== undefined && moving) on = 0.84 + 0.16 * Math.sin(time * 9 + g.flicker * 2.1) * Math.sin(time * 5.3 + g.flicker);
      g.m.opacity = g.base * k * on * (1 + 1.6 * charge);
    }
    for (const trail of this.trails) {
      const length = (moving ? .82 + .08 * Math.sin(time * 7) : .82) + charge;
      trail.scale.y = length;
      trail.position.z = -.53 - .24 * length;
      trail.material.uniforms.power.value = k * (.6 + charge);
    }
    this.windows.opacity = k;
    this.stepBeam(dt, k);
    if (moving) this.model.position.y = Math.sin(time * 0.9) * 0.025;
  }

  /** Moves the warp along; returns how charged the engines are (0..1). */
  private stepWarp(dt: number, k: number) {
    if (this.warpT < 0) return 0;
    const t = (this.warpT += dt);
    let z = 0;
    let stretch = 1;
    let glow = 0;
    let charge = 0;
    let flash = 0;
    const flashZ = 0.62;
    if (this.gentle) {
      charge = t < JUMP ? t / JUMP : 0;
      flash = pulse(t, GONE, 0.25) + pulse(t, ARRIVED, 0.25);
    } else if (t < JUMP) {
      const p = t / JUMP;
      z = -0.05 * smooth(p);
      charge = p;
    } else if (t < GONE) {
      // the tail holds while the nose races ahead, then the whole streak goes
      const p = (t - JUMP) / (GONE - JUMP);
      stretch = 1 + 18 * p * p;
      z = -0.05 + 5 * p * p * p + TAIL * (stretch - 1);
      glow = p;
      charge = 1;
      flash = pulse(t, JUMP + 0.08, 0.16);
    } else if (t < BACK) {
      flash = pulse(t, JUMP + 0.08, 0.16);
    } else if (t < ARRIVED) {
      // it arrives nose first, with the streak behind it catching up
      const q = 1 - (t - BACK) / (ARRIVED - BACK);
      stretch = 1 + 10 * q * q;
      z = -4 * q * q * q - NOSE * (stretch - 1);
      glow = 0.6 * q;
      flash = pulse(t, ARRIVED - 0.04, 0.2);
    } else {
      flash = pulse(t, ARRIVED - 0.04, 0.2);
    }
    const done = t >= DONE;
    if (done) this.warpT = -1;
    this.rig.position.z = done ? 0 : z;
    this.rig.scale.z = done ? 1 : stretch;
    this.rig.visible = done || !(t >= GONE && t < BACK);
    for (const m of this.hull) m.emissiveIntensity = done ? 0 : glow * 2.4;
    this.flashSprite.visible = !done && flash > 0.001;
    this.flash.opacity = flash * k;
    this.flashSprite.scale.setScalar(0.1 + 0.55 * flash);
    this.flashSprite.position.set(0, 0.05, flashZ);
    return done ? 0 : charge;
  }

  private stepBeam(dt: number, k: number) {
    if (this.beamT < 0) return;
    const t = (this.beamT += dt);
    if (t >= BEAM_END) {
      this.beamT = -1;
      this.sparkle.visible = false;
      this.columnSprite.visible = false;
      if (this.warpT < 0) this.flashSprite.visible = false;
      return;
    }
    const env = smooth(t / 0.45) * (1 - smooth((t - 1.7) / 0.9));
    const gather = smooth(t / 2.2);
    const pos = this.sparkle.geometry.attributes.position as THREE.BufferAttribute;
    const col = this.sparkle.geometry.attributes.color as THREE.BufferAttribute;
    const s = this.sparkleSeed;
    for (let i = 0; i < pos.count; i++) {
      const a = s[i * 4] + t * 1.2;
      const r = s[i * 4 + 1] * (1 - 0.6 * gather);
      const ph = s[i * 4 + 3];
      pos.setXYZ(i, BEAM_AT.x + Math.cos(a) * r, BEAM_AT.y + s[i * 4 + 2] * 0.55 * (1 - 0.7 * gather), BEAM_AT.z + Math.sin(a) * r);
      const tw = Math.max(0, Math.sin(t * 22 + ph * 60));
      const b = env * (0.15 + 0.85 * tw * tw);
      if (ph < 0.28) col.setXYZ(i, 1.7 * b, 1.35 * b, 0.7 * b);
      else col.setXYZ(i, 1.0 * b, 1.2 * b, 1.8 * b);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    this.sparkleMat.opacity = k;
    this.column.opacity = env * k * (0.32 + 0.08 * Math.sin(t * 31));
    this.columnSprite.scale.set(0.42 * (1 - 0.4 * gather), 1.35 * (1 - 0.55 * gather), 1);
    // a soft glow on the ship as the shimmer settles
    if (this.warpT < 0) {
      const g = pulse(t, 1.95, 0.55) * 0.55;
      this.flashSprite.visible = g > 0.001;
      this.flash.opacity = g * k;
      this.flashSprite.scale.setScalar(0.5 + 0.4 * g);
      this.flashSprite.position.copy(BEAM_AT);
    }
  }
}
