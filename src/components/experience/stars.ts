/**
 * The morphing star field. Every star has a "from" and a "to" position,
 * colour and size; the GPU blends between them, with a small per-star delay
 * and a curved flight path, so shapes dissolve into each other like a swarm.
 */
import * as THREE from 'three';
import type { Shape } from './shapes';
import { rng, gaussFrom } from './noise';

const vertex = /* glsl */ `
uniform float uMorph;
uniform float uTime;
uniform float uScale;
uniform float uMaxSize;
uniform float uOpacity;
uniform float uSpinAngle;
uniform vec3 uSpinAxis;
uniform float uSwirl;
attribute vec3 posB;
attribute vec3 colA;
attribute vec3 colB;
attribute float sizeA;
attribute float sizeB;
attribute float seed;
attribute vec3 dir;
varying vec3 vColor;

vec3 rotateAxis(vec3 p, vec3 a, float ang) {
  float c = cos(ang), s = sin(ang);
  return p * c + cross(a, p) * s + a * dot(a, p) * (1.0 - c);
}

void main() {
  float k = clamp(uMorph * 1.6 - seed * 0.6, 0.0, 1.0);
  k = k * k * (3.0 - 2.0 * k);
  vec3 p = mix(position, posB, k);
  p += dir * sin(3.14159265 * k) * uSwirl;
  p = rotateAxis(p, uSpinAxis, uSpinAngle);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float twinkle = 0.84 + 0.16 * sin(uTime * (1.3 + seed * 2.7) + seed * 61.0);
  gl_PointSize = min(mix(sizeA, sizeB, k) * twinkle * uScale / max(-mv.z, 0.05), uMaxSize);
  // stars right in front of the lens fade out instead of becoming big blobs
  float nearFade = smoothstep(0.3, 1.5, -mv.z);
  vColor = mix(colA, colB, k) * uOpacity * nearFade;
}
`;

const fragment = /* glsl */ `
varying vec3 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d2 = dot(c, c) * 4.0;
  if (d2 > 1.0) discard;
  float a = exp(-d2 * 4.5);
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

const easeK = (t: number, seed: number) => {
  let k = Math.min(1, Math.max(0, t * 1.6 - seed * 0.6));
  k = k * k * (3 - 2 * k);
  return k;
};

export class MorphStars {
  readonly points: THREE.Points;
  readonly material: THREE.ShaderMaterial;
  readonly n: number;
  private geo = new THREE.BufferGeometry();
  private posA: Float32Array;
  private posB: Float32Array;
  private colA: Float32Array;
  private colB: Float32Array;
  private sizeA: Float32Array;
  private sizeB: Float32Array;
  private seed: Float32Array;
  private dir: Float32Array;
  private t = 1;
  private dur = 1;
  private swirl = 0;
  spin = { angle: 0, speed: 0, axis: new THREE.Vector3(0, 1, 0) };
  current = '';

  constructor(n: number, initial: Shape, name: string) {
    this.n = n;
    this.posA = new Float32Array(initial.pos);
    this.posB = new Float32Array(initial.pos);
    this.colA = new Float32Array(initial.col);
    this.colB = new Float32Array(initial.col);
    this.sizeA = new Float32Array(initial.size);
    this.sizeB = new Float32Array(initial.size);
    this.seed = new Float32Array(n);
    this.dir = new Float32Array(n * 3);
    const r = rng(99);
    const g = gaussFrom(r);
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      this.seed[i] = r();
      v.set(g(), g(), g()).normalize().multiplyScalar(0.4 + r() * 1.4);
      this.dir.set([v.x, v.y, v.z], i * 3);
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.posA, 3));
    this.geo.setAttribute('posB', new THREE.BufferAttribute(this.posB, 3));
    this.geo.setAttribute('colA', new THREE.BufferAttribute(this.colA, 3));
    this.geo.setAttribute('colB', new THREE.BufferAttribute(this.colB, 3));
    this.geo.setAttribute('sizeA', new THREE.BufferAttribute(this.sizeA, 1));
    this.geo.setAttribute('sizeB', new THREE.BufferAttribute(this.sizeB, 1));
    this.geo.setAttribute('seed', new THREE.BufferAttribute(this.seed, 1));
    this.geo.setAttribute('dir', new THREE.BufferAttribute(this.dir, 3));
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 40);

    this.material = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: {
        uMorph: { value: 1 },
        uTime: { value: 0 },
        uScale: { value: 900 },
        uMaxSize: { value: 24 },
        uOpacity: { value: 1 },
        uSpinAngle: { value: 0 },
        uSpinAxis: { value: this.spin.axis },
        uSwirl: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(this.geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    this.current = name;
  }

  get progress() {
    return this.t;
  }

  /** Start flying every star to a new shape. */
  morphTo(shape: Shape, name: string, dur: number, opts: { spinAxis?: THREE.Vector3; spinSpeed?: number; swirl?: number } = {}) {
    // bake where every star is right now (mid-flight and spin included) into "from"
    const k0 = this.t;
    const axis = this.spin.axis;
    const ang = this.spin.angle;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const arcScale = this.swirl;
    for (let i = 0; i < this.n; i++) {
      const k = easeK(k0, this.seed[i]);
      const arc = Math.sin(Math.PI * k) * arcScale;
      const j = i * 3;
      let x = this.posA[j] + (this.posB[j] - this.posA[j]) * k + this.dir[j] * arc;
      let y = this.posA[j + 1] + (this.posB[j + 1] - this.posA[j + 1]) * k + this.dir[j + 1] * arc;
      let z = this.posA[j + 2] + (this.posB[j + 2] - this.posA[j + 2]) * k + this.dir[j + 2] * arc;
      if (ang !== 0) {
        // Rodrigues rotation, same as the shader
        const d = axis.x * x + axis.y * y + axis.z * z;
        const cx = axis.y * z - axis.z * y;
        const cy = axis.z * x - axis.x * z;
        const cz = axis.x * y - axis.y * x;
        const nx = x * c + cx * s + axis.x * d * (1 - c);
        const ny = y * c + cy * s + axis.y * d * (1 - c);
        const nz = z * c + cz * s + axis.z * d * (1 - c);
        x = nx;
        y = ny;
        z = nz;
      }
      this.posA[j] = x;
      this.posA[j + 1] = y;
      this.posA[j + 2] = z;
      this.colA[j] = this.colA[j] + (this.colB[j] - this.colA[j]) * k;
      this.colA[j + 1] = this.colA[j + 1] + (this.colB[j + 1] - this.colA[j + 1]) * k;
      this.colA[j + 2] = this.colA[j + 2] + (this.colB[j + 2] - this.colA[j + 2]) * k;
      this.sizeA[i] = this.sizeA[i] + (this.sizeB[i] - this.sizeA[i]) * k;
    }
    this.posB.set(shape.pos);
    this.colB.set(shape.col);
    this.sizeB.set(shape.size);
    for (const attr of ['position', 'posB', 'colA', 'colB', 'sizeA', 'sizeB']) {
      (this.geo.getAttribute(attr) as THREE.BufferAttribute).needsUpdate = true;
    }
    this.spin.angle = 0;
    if (opts.spinAxis) this.spin.axis.copy(opts.spinAxis);
    this.spin.speed = opts.spinSpeed ?? 0;
    this.swirl = opts.swirl ?? 0.6;
    this.t = dur <= 0.02 ? 1 : 0;
    this.dur = Math.max(dur, 0.01);
    this.current = name;
  }

  update(dt: number, time: number) {
    if (this.t < 1) this.t = Math.min(1, this.t + dt / this.dur);
    this.spin.angle += dt * this.spin.speed;
    const u = this.material.uniforms;
    u.uMorph.value = this.t;
    u.uTime.value = time;
    u.uSpinAngle.value = this.spin.angle;
    u.uSwirl.value = this.swirl;
  }

  setViewport(heightPx: number, fovDeg: number, pixelRatio: number) {
    this.material.uniforms.uScale.value = (heightPx * 0.5) / Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2);
    this.material.uniforms.uMaxSize.value = 15 * pixelRatio;
  }
}
