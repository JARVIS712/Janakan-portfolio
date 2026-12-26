import * as THREE from 'three';
import { rng } from './noise';

const V = THREE.Vector3;
const tau = 2 * Math.PI;
const orbit = (r: number, a: number, y = 0) => new V(Math.cos(a) * r, y, Math.sin(a) * r);

/** Local geometry, in the same coordinate system as the orbiting projects. */
export function makeWorld(id: string, tint: THREE.Color, reach: number, glow: THREE.Texture) {
  const group = new THREE.Group();
  const edges: THREE.Vector3[] = [];
  const lights: THREE.Vector3[] = [];
  const paths: THREE.Curve<THREE.Vector3>[] = [];
  const random = rng(72);
  const line = (...points: THREE.Vector3[]) => {
    for (let i = 1; i < points.length; i++) edges.push(points[i - 1], points[i]);
  };
  const route = (path: THREE.Curve<THREE.Vector3>) => {
    paths.push(path);
    line(...path.getPoints(56));
  };
  const color = tint.clone().lerp(new THREE.Color(0xffffff), .27);

  let routes: THREE.MeshBasicMaterial;
  if (id === 'we-are-designers') {
    // A drafting grid with a skyline of stepped, illuminated wireframes.
    for (let i = -12; i <= 12; i++) {
      const x = i * .08;
      const length = Math.sqrt(1 - x * x);
      for (let j = -length; j < length; j += .08) {
        line(new V(x, -.18, j), new V(x, -.18, j + .018));
        line(new V(j, -.18, x), new V(j + .018, -.18, x));
      }
    }
    for (let i = 0; i < 40; i++) {
      const base = orbit(.3 + .42 * random(), i * 2.4, -.18);
      const w = .018 + random() * .032;
      const floors = 2 + Math.floor(random() ** 2 * 21);
      const level = (floor: number) => [0, 1, 2, 3, 0].map(n => orbit(w, n * tau / 4 + tau / 8, floor * .022).add(base));
      const roof = level(floors);
      level(0).slice(0, 4).forEach((corner, n) => line(corner, roof[n]));
      line(...roof);
      for (let f = 1; f < floors; f += 2) line(...level(f).slice(0, 3));
      if (floors > 10) lights.push(roof[0]);
    }
  } else if (id === 'ravana-industries') {
    routes = new THREE.MeshBasicMaterial({ color: 0xffedbb, transparent: true, depthWrite: false });
    // SphereGeometry places longitude zero on +X.
    const geo = (lat: number, lon: number) => new V().setFromSphericalCoords(.233, (90 - lat) * tau / 360, (90 + lon) * tau / 360);
    const colombo = geo(6.93, 79.86);
    lights.push(colombo);
    for (const [lat, lon] of [[52.5, 13.4], [43.65, -79.38]]) {
      const end = geo(lat, lon);
      const mid = colombo.clone().add(end).setLength(.49);
      route(new THREE.CubicBezierCurve3(colombo, colombo.clone().add(mid).setLength(.45), end.clone().add(mid).setLength(.45), end));
      group.add(new THREE.Mesh(new THREE.TubeGeometry(paths[paths.length - 1], 48, .0032, 6), routes));
      lights.push(end);
    }
    for (const lat of [-60, -30, 0, 30, 60]) line(...Array.from({length: 97}, (_, i) => geo(lat, i * 3.75)));
    for (let lon = 0; lon < 360; lon += 30) line(...Array.from({length: 49}, (_, i) => geo(i * 3.75 - 90, lon)));
  } else {
    const radio = id === 'aama';
    const nodes = Array.from({length: radio ? 7 : 12}, (_, i) =>
      orbit(reach * (.7 + random() * .32), i * tau / (radio ? 7 : 12), (random() - .5) * .44));
    nodes.forEach((node, i) => {
      const angle = Math.atan2(node.z, node.x);
      const point = (x: number, y: number) => new V(x, y, 0)
        .applyAxisAngle(new V(0, 0, 1), Math.sin(i * 3.6) * .38)
        .applyAxisAngle(new V(0, 1, 0), -angle + tau / 4).add(node);
      const rect = (x: number, y: number, w: number, h: number) =>
        line(point(x,y), point(x+w,y), point(x+w,y+h), point(x,y+h), point(x,y));
      if (radio) {
        rect(-.018, -.029, .036, .058);
        line(point(-.1,0), point(.1,0));
        for (const x of [-.105, .033]) {
          rect(x, -.024, .072, .048);
          for (let k = 1; k < 4; k++) line(point(x + .018*k, -.024), point(x + .018*k, .024));
        }
        line(point(0,.029), point(0,.055));
        for (const r of [.027, .05, .073]) line(...Array.from({length: 13}, (_, j) => point(r * Math.sin((j-6)/7), .045 + r * Math.cos((j-6)/7))));
      } else {
        rect(-.035, -.046, .07, .092);
        for (let n = 0; n < 4; n++) line(point(-.021, .02 - .014*n), point(n === 3 ? .002 : .021, .02 - .014*n));
      }
      lights.push(node);
      route(new THREE.LineCurve3(node, nodes[(i + 1) % nodes.length]));
      if (radio && i % 2 === 0) route(new THREE.LineCurve3(node, new V()));
    });
  }

  const ink = new THREE.LineBasicMaterial({ color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(edges), ink));
  const bulbs = new THREE.PointsMaterial({ map: glow, color: color.clone().multiplyScalar(3), size: .095, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const points = new THREE.BufferGeometry().setFromPoints([...lights, ...paths.map(() => new V())]);
  group.add(new THREE.Points(points, bulbs));
  return {
    group,
    update(t: number, strength: number, rotation: number) {
      group.visible = strength > .001;
      if (!group.visible) return;
      group.rotation.y = id === 'ravana-industries' ? rotation : t * .036;
      ink.opacity = strength * (id === 'we-are-designers' ? .38 : id === 'ravana-industries' ? .28 : .7);
      if (routes) routes.opacity = strength;
      bulbs.opacity = strength;
      const positions = points.getAttribute('position');
      paths.forEach((p, i) => {
        const v = p.getPoint((t * .31 + i * .39) % 1);
        positions.setXYZ(i + lights.length, v.x, v.y, v.z);
      });
      positions.needsUpdate = true;
    },
  };
}

/** One draw call during flight. Reversing the phase retraces the dust trails. */
export function flightTrails() {
  const geometry = new THREE.BufferGeometry();
  const r = rng(419);
  const dust = [];
  for (let i = 0; i < 420; i++) {
    const a = r() * tau, seed = r();
    for (let j = 0; j < 2; j++) dust.push(Math.cos(a), Math.sin(a), seed);
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(dust, 3));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { phase: { value: 0 }, aspect: { value: 1 } },
    vertexShader: `
      uniform float phase, aspect;
      varying float light;
      void main() {
        float speed = sin(3.141593 * phase);
        float end = mod(float(gl_VertexID), 2.);
        float progress = fract(position.z + 1.7 * smoothstep(0., 1., phase));
        float radius = .09 + progress * progress * (1.6 + .65 * aspect);
        vec2 p = position.xy * radius * (1. + end * speed * .19);
        gl_Position = vec4(p.x / aspect - .26 * phase, p.y, 0., 1.);
        light = end * smoothstep(0., .38, progress) * speed * speed;
      }`,
    fragmentShader: `
      varying float light;
      void main() { gl_FragColor = vec4(.62, .78, 1., light * .78); }`,
  });
  const trails = new THREE.LineSegments(geometry, material);
  trails.frustumCulled = trails.visible = false;
  trails.renderOrder = 50;
  return trails;
}

/** Two small constellations, built only once someone finds the corresponding star. */
export function discovery(id: string, reach: number, glow: THREE.Texture) {
  const paint = id === 'first-light';
  const random = rng(paint ? 2019 : 2026);
  const positions: number[] = [], colors: number[] = [];
  const color = new THREE.Color();
  for (let i = 0; i < 5200; i++) {
    const u = random(), v = random(), layer = i % 6;
    if (paint) {
      // A broad stroke in six pigments with a scattering of fine spray.
      const angle = u * tau + .28 * layer;
      const spray = (v - .5) * (.05 + .37 * random() ** 5);
      const p = orbit(.59 + layer * .065 + spray, angle, .32 * Math.sin(2 * angle) + spray);
      positions.push(p.x * reach, p.y * reach, p.z * reach);
      color.setHSL(layer / 6 + .02, .95, .56);
    } else {
      // Fanned pages. Each rib has the curve of a sheet bending away from the spine.
      const side = i % 2 ? -1 : 1;
      const page = Math.floor(layer / 2);
      const z = (i % 7 ? Math.floor(v * 15) / 14 : v) - .5;
      positions.push(side * u * reach * (.84 - page * .055), reach * (u * (.13 + page * .15) + .1 * Math.sin(u * Math.PI) - .18), z * reach * 1.1);
      color.setHSL(.49 + .055 * page, .85, .69);
    }
    colors.push(...color.multiplyScalar(.4 + 1.8 * random()).toArray());
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.Points(geo, new THREE.PointsMaterial({
    map: glow, size: .029, transparent: true, opacity: 0, vertexColors: true,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
}
