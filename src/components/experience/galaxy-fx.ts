/**
 * Everything around the galaxy's stars that makes it look photographed:
 * the soft glow of billions of unresolved stars, dark dust lanes along the
 * arms, the bright core, two small satellite galaxies, and the sky behind.
 */
import * as THREE from 'three';
import { GLSL_NOISE, rng, gaussFrom, noise3D } from './noise';
import { ARM_B, ARM_R0, GALAXY_R } from './shapes';
import { glowTexture, smudgeTexture } from './textures';

const DISC = /* glsl */ `
const float ARM_B = ${ARM_B.toFixed(3)};
const float ARM_R0 = ${ARM_R0.toFixed(3)};
const float GALAXY_R = ${GALAXY_R.toFixed(3)};
varying vec2 vP;
float armPhase(vec2 p) {
  float r = max(length(p), 0.05);
  return atan(p.y, p.x) - ARM_B * log(r / ARM_R0);
}
`;

const planeVertex = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** Like planeVertex, plus which side of the core this bit of disc is on, seen from the camera. */
const dustVertex = /* glsl */ `
varying vec2 vP;
varying float vSide;
void main() {
  vP = position.xz;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vSide = mv.z - c.z; // above 0: nearer the camera than the core
  gl_Position = projectionMatrix * mv;
}
`;

/** Diffuse light of the disc: warm core, cream inner disc, blue-violet arms. */
const glowFragment = /* glsl */ `
uniform float uOpacity;
${GLSL_NOISE}
${DISC}
void main() {
  float r = length(vP);
  float cloud = fbm(vec3(vP * 2.1, 1.3));
  float arm = pow(.5 + .5 * cos(2. * armPhase(vP) + .68 * cloud), 3.);
  float disc = exp(-r / 2.05);
  float bulge = exp(-pow(r / 0.4, 2.0)) * 2.0 + exp(-r / 0.6) * 0.4;
  float mott = .62 + .97 * cloud;
  float edge = (1. - smoothstep(GALAXY_R * .62, GALAXY_R, r));
  float lum = disc * (0.25 + 1.6 * arm * smoothstep(0.4, 1.2, r)) * mott * edge;
  vec3 core = vec3(1.0, 0.55, 0.24);
  vec3 col = mix(core, vec3(1.0, 0.84, 0.68), smoothstep(0.0, 0.9, r));
  col = mix(col, vec3(0.33, 0.37, 1.), smoothstep(0.9, 2.4, r));
  col = mix(col, vec3(0.09, 0.36, 1.0), smoothstep(2.2, 4.4, r));
  vec3 e = col * max(0.,lum) * 1.16 + core * bulge * .43;
  gl_FragColor = vec4(e * uOpacity, 1.0);
}
`;

/**
 * Dark dust on the inner edge of each arm, broken up into filaments. It is drawn
 * over the core's glow: on the near side the lanes cut across the bulge, as in
 * photographs of Andromeda; on the far side the bulge stays in front of them.
 */
const dustFragment = /* glsl */ `
uniform float uOpacity;
varying float vSide;
${GLSL_NOISE}
${DISC}
void main() {
  float r = length(vP);
  float grain = fbm(vec3(vP * 4.2, 8.0));
  float phase = armPhase(vP) - .29 + grain * .47;
  float lane = pow(.5 + .5 * cos(2. * phase), 8.) + .32 * pow(.5 + .5 * cos(6. * phase), 6.);
  float fil = smoothstep(-0.35, 0.35, fbm(vec3(vP * 2.4, 3.0)));
  float radial = smoothstep(0.3, 0.95, r) * (1. - smoothstep(GALAXY_R * .6, GALAXY_R * .95, r));
  float wisps = smoothstep(-.03, .68, grain) * .48;
  float a = (lane * fil * 1.6 + wisps * (0.4 + lane)) * radial;
  float behind = (1. - smoothstep(-.25, .25, vSide)) * (1. - smoothstep(.7, 1.7, r));
  a *= 1.0 - 0.75 * behind;
  // a little warm light scattered at the lane edges
  vec3 col = mix(vec3(.003,.002,.007), vec3(.14,.042,.022), (1. - smoothstep(.1,.55,lane)) * fil);
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.92) * uOpacity);
}
`;

const skyVertex = /* glsl */ `
attribute float size;
attribute float seed;
uniform float uTime;
uniform float uPixelRatio;
uniform float uDisc;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float tw = 0.86 + 0.14 * sin(uTime * (0.6 + seed * 2.0) + seed * 40.0);
  gl_PointSize = size * uPixelRatio;
  float center = 1. - smoothstep(.15, .92, length(gl_Position.xy / gl_Position.w));
  vColor = color * tw * (1. - center * mix(.975, .58, uDisc));
}
`;
const skyFragment = /* glsl */ `
varying vec3 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d2 = dot(c, c) * 4.0;
  if (d2 > 1.0) discard;
  gl_FragColor = vec4(vColor * (exp(-d2 * 7.) + .07 * exp(-d2 * 2.)), 1.);
}
`;

/** Real star colours, from hot blue to cool red, and how common each is. */
const STAR_TEMPS: [string, number][] = [
  ['#9bb0ff', 0.08],
  ['#aabfff', 0.12],
  ['#cad7ff', 0.18],
  ['#f8f7ff', 0.2],
  ['#fff4ea', 0.16],
  ['#ffe2bf', 0.11],
  ['#ffcc8f', 0.09],
  ['#ffb56c', 0.06],
];

function pickTemp(r: () => number) {
  let u = r();
  for (const [hex, p] of STAR_TEMPS) {
    if ((u -= p) <= 0) return hex;
  }
  return STAR_TEMPS[3][0];
}

export class GalaxyFX {
  /** Turns with the galaxy's stars. */
  readonly disc = new THREE.Group();
  /** Stays put: the sky behind everything. */
  readonly sky = new THREE.Group();
  private glowMat: THREE.ShaderMaterial;
  private dustMat: THREE.ShaderMaterial;
  private skyMat: THREE.ShaderMaterial;
  private sprites: { s: THREE.Sprite; base: number }[] = [];
  private core: THREE.Sprite[] = [];
  private coreNear = 1;
  private opacity = 0;

  constructor(skyCount: number) {
    const size = GALAXY_R * 2.3;
    const plane = new THREE.PlaneGeometry(size, size, 1, 1).rotateX(-Math.PI / 2);

    this.glowMat = new THREE.ShaderMaterial({
      vertexShader: planeVertex,
      fragmentShader: glowFragment,
      uniforms: { uOpacity: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const glow = new THREE.Mesh(plane, this.glowMat);
    glow.renderOrder = 1;
    this.disc.add(glow);

    this.dustMat = new THREE.ShaderMaterial({
      vertexShader: dustVertex,
      fragmentShader: dustFragment,
      uniforms: { uOpacity: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const dust = new THREE.Mesh(plane, this.dustMat);
    dust.renderOrder = 3;
    this.disc.add(dust);

    // the bright core, round from every angle
    const tex = glowTexture();
    const sprite = (color: string, scale: number, base: number, pos = new THREE.Vector3(), aspect = 1, order = 4) => {
      const m = new THREE.SpriteMaterial({ map: tex, color: new THREE.Color(color), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
      const s = new THREE.Sprite(m);
      s.scale.set(scale, scale * aspect, 1);
      s.position.copy(pos);
      s.renderOrder = order;
      this.disc.add(s);
      this.sprites.push({ s, base });
      return s;
    };
    // drawn before the dust (order 3), so the near-side lanes can cross it
    const O = new THREE.Vector3();
    this.core.push(sprite('#ffb877', 2.0, 0.22, O, 1, 2.5), sprite('#ffd7a3', 0.9, 0.55, O, 1, 2.5), sprite('#fff3e2', 0.36, 0.95, O, 1, 2.5));
    // satellite galaxies: a compact one just off the disc, a larger faint one further out
    sprite('#ffe3c4', 0.4, 0.5, new THREE.Vector3(-0.4, 0.75, -1.0));
    sprite('#ffd9b0', 0.14, 0.8, new THREE.Vector3(-0.4, 0.75, -1.0));
    sprite('#f3dccb', 1.1, 0.16, new THREE.Vector3(-3.9, 1.4, -3.0), 1.6);
    sprite('#fff0e0', 0.25, 0.25, new THREE.Vector3(-3.9, 1.4, -3.0));

    // the sky: real star colours, mostly faint, a few bright
    const r = rng(41);
    const g = gaussFrom(r);
    const pos = new Float32Array(skyCount * 3);
    const col = new Float32Array(skyCount * 3);
    const siz = new Float32Array(skyCount);
    const seed = new Float32Array(skyCount);
    const v = new THREE.Vector3();
    const c = new THREE.Color();
    for (let i = 0; i < skyCount; i++) {
      v.set(g(), g(), g()).normalize().multiplyScalar(36 + r() * 105);
      pos.set([v.x, v.y, v.z], i * 3);
      const mag = Math.pow(r(), 5); // most stars are faint
      c.set(pickTemp(r));
      const k = 0.09 + mag * 1.74;
      col.set([c.r * k, c.g * k, c.b * k], i * 3);
      siz[i] = 1.47 + mag * 3.6;
      seed[i] = r();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(siz, 1));
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: skyVertex,
      fragmentShader: skyFragment,
      uniforms: { uTime: { value: 0 }, uPixelRatio: { value: 1 }, uDisc: {value: 1} },
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const stars = new THREE.Points(geo, this.skyMat);
    stars.frustumCulled = false;
    stars.renderOrder = 0;
    this.sky.add(stars);

    // Bake a turbulent cloud once. Offset layers give depth as the camera turns.
    const noise = noise3D(rng(89));
    const data = new Uint8Array(256 * 256);
    for (let i = 0; i < data.length; i++) {
      const x = (i % 256) / 128 - 1, y = (i >> 8) / 128 - 1;
      let f = 0;
      for (let j = 1; j <= 32; j *= 2) f += noise(2*x*j, 2*y*j, j) / j;
      data[i] = Math.min(255, 84 * Math.pow(Math.max(0, .9 + f) * Math.max(0, 1-x*x-y*y), 2));
    }
    const mist = new THREE.DataTexture(data, 256, 256, THREE.RedFormat);
    mist.magFilter = mist.minFilter = THREE.LinearFilter;
    mist.needsUpdate = true;
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(105, 42), new THREE.ShaderMaterial({
        uniforms: { tex: { value: mist }, tint: { value: new THREE.Color(['#537bff','#8152bf','#c96554'][i%3]).multiplyScalar(.043) } },
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: `varying vec2 v; void main(){v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `uniform sampler2D tex; uniform vec3 tint; varying vec2 v; void main(){gl_FragColor=vec4(tint*texture2D(tex,v).r,1.);}`,
      }));
      sheet.position.set(Math.sin(a)*80, Math.sin(a*3)*24, -Math.cos(a)*80);
      sheet.lookAt(0,0,0);
      sheet.rotateZ(.52 * Math.cos(a*2));
      this.sky.add(sheet);
    }

    // a handful of far-away galaxies
    const smudge = smudgeTexture();
    for (let i = 0; i < 16; i++) {
      v.set(g(), g() * 0.7, g()).normalize().multiplyScalar(85 + r() * 25);
      const m = new THREE.SpriteMaterial({
        map: smudge,
        color: new THREE.Color(r() < 0.5 ? '#ffe6cc' : '#cdd8ff').multiplyScalar(0.35 + r() * 0.35),
        rotation: r() * Math.PI,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const s = new THREE.Sprite(m);
      s.position.copy(v);
      s.scale.setScalar(1.2 + r() * 2.4);
      s.renderOrder = 0;
      this.sky.add(s);
    }
  }

  /** Fade the disc effects in or out (they hide while the stars form a face or a brain). */
  setOpacity(v: number) {
    this.opacity = v;
    this.skyMat.uniforms.uDisc.value = v;
    this.glowMat.uniforms.uOpacity.value = v;
    this.dustMat.uniforms.uOpacity.value = v;
    for (const { s, base } of this.sprites) s.material.opacity = base * v * (this.core.includes(s) ? this.coreNear : 1);
    this.disc.visible = v > 0.002;
  }

  get currentOpacity() {
    return this.opacity;
  }

  update(time: number, pixelRatio: number, camera: THREE.Camera) {
    this.skyMat.uniforms.uTime.value = time;
    this.skyMat.uniforms.uPixelRatio.value = pixelRatio;
    // the core's glow would swallow the view up close
    const d = camera.position.length();
    this.coreNear = THREE.MathUtils.smoothstep(d, 1.5, 6.5);
  }
}
