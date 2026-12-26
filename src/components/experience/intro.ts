import * as THREE from 'three';
import { rng } from './noise';
import type { Shape } from './shapes';

/** Lit globe surrounded by the same particles that draw the portrait and screens. */
export class Earth {
  group = new THREE.Group();
  private surface = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { map: { value: null }, alpha: { value: 0 } },
    vertexShader: `
      varying vec2 coords;
      varying vec3 N, V;
      void main() {
        coords = uv;
        N = normalMatrix * normal;
        vec4 eye = modelViewMatrix * vec4(position, 1.);
        V = -eye.xyz;
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: `
      uniform sampler2D map;
      uniform float alpha;
      varying vec2 coords;
      varying vec3 N, V;
      void main() {
        vec3 n = normalize(N);
        float sun = dot(n, normalize(vec3(-.85, .55, .42)));
        float rim = 1. - clamp(dot(n, normalize(V)), 0., 1.);
        vec3 land = texture2D(map, coords).rgb;
        vec3 c = land * (.09 + 1.07 * smoothstep(-.16, .9, sun));
        c += vec3(.018, .085, .22) * (.14 + .66 * max(sun, 0.));
        c += vec3(.09, .48, 1.) * pow(rim, 2.4) * (.4 + 1.6 * max(sun, 0.));
        gl_FragColor = vec4(c, alpha);
      }`,
  });
  private beacon = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xffb14b, blending: THREE.AdditiveBlending, depthWrite: false }));
  private ripple = new THREE.Mesh(new THREE.RingGeometry(.93, 1, 64), new THREE.MeshBasicMaterial({color: 0xffdd94, transparent:true, depthWrite:false}));

  constructor(glow: THREE.Texture) {
    this.group.visible = false;
    const globe = new THREE.Mesh(new THREE.SphereGeometry(2, 96, 64), this.surface);
    globe.rotation.y = THREE.MathUtils.degToRad(-90 - 79.86);
    globe.renderOrder = 4;
    this.group.add(globe);
    const marker = new THREE.Group();
    marker.rotation.x = THREE.MathUtils.degToRad(-6.93);
    this.beacon.material.map = glow;
    this.beacon.position.z = this.ripple.position.z = 2.01;
    this.beacon.renderOrder = this.ripple.renderOrder = 5;
    marker.add(this.beacon, this.ripple);
    this.group.add(marker);
  }

  async load() {
    const map = await new THREE.TextureLoader().loadAsync('/xp/earth.webp');
    map.colorSpace = THREE.SRGBColorSpace;
    this.surface.uniforms.map.value = map;
  }

  show(t: number, duration: number, moving: boolean) {
    const alpha = moving ? THREE.MathUtils.smoothstep(t, .12, .74) * (1 - THREE.MathUtils.smoothstep(t, duration - .23, duration)) : 1;
    this.group.visible = alpha > 0 && !!this.surface.uniforms.map.value;
    this.surface.uniforms.alpha.value = alpha;
    this.group.rotation.set(.04, moving ? -.45 * (1 - THREE.MathUtils.smoothstep(t, 0, 2.35)) : 0, -.16);
    const pulse = moving ? (t * 1.55) % 1 : .45;
    const k = alpha * (moving ? THREE.MathUtils.smoothstep(t, .8, 1.35) : 1);
    this.beacon.scale.setScalar(.22 + .05 * pulse);
    this.beacon.material.opacity = k * 2.5;
    this.ripple.scale.setScalar(.045 + pulse * .21);
    this.ripple.material.opacity = k * (1 - pulse);
  }
}

/** Connect samples of the actual cortex. Each edge carries a moving pulse. */
export function synapses(shape: Shape) {
  const random = rng(120);
  const nodes = Array.from({length: 220}, () => new THREE.Vector3().fromArray(shape.pos, Math.floor(random() * shape.size.length) * 3));
  const edges: THREE.Vector3[] = [];
  for (const [i, a] of nodes.entries()) {
    for (const b of nodes.slice(i + 1)) {
      if (a.distanceToSquared(b) < .235) edges.push(a, b);
    }
  }
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(edges), new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, alpha: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      varying float phase;
      void main() {
        phase = float(gl_VertexID / 2) * .618 + float(gl_VertexID % 2) * .4;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying float phase;
      uniform float time, alpha;
      void main() {
        float pulse = pow(max(0., cos(6.283 * (phase - time))), 14.);
        gl_FragColor = vec4(vec3(.14,.48,1.) * (.16 + pulse * 3.), alpha);
      }`,
  }));
  lines.visible = false;
  lines.renderOrder = 4;
  return lines;
}
