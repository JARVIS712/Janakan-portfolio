/** Procedural sprite textures (no image files to download). */
import * as THREE from 'three';

function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** Bright core with a long soft falloff: stars, coronas, glows. */
export const glowTexture = () =>
  canvasTexture(256, (g, s) => {
    const h = s / 2;
    const grd = g.createRadialGradient(h, h, 0, h, h, h);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.05, 'rgba(255,255,255,0.92)');
    grd.addColorStop(0.14, 'rgba(255,255,255,0.5)');
    grd.addColorStop(0.3, 'rgba(255,255,255,0.18)');
    grd.addColorStop(0.55, 'rgba(255,255,255,0.05)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, s, s);
  });

/** Even, cloudy puff for nebulae. */
export const puffTexture = () =>
  canvasTexture(128, (g, s) => {
    const h = s / 2;
    const grd = g.createRadialGradient(h, h, 0, h, h, h);
    grd.addColorStop(0, 'rgba(255,255,255,0.9)');
    grd.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    grd.addColorStop(0.7, 'rgba(255,255,255,0.1)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, s, s);
  });

/** A small elliptical smudge: a galaxy far away. */
export const smudgeTexture = () =>
  canvasTexture(128, (g, s) => {
    const h = s / 2;
    g.translate(h, h);
    g.scale(1, 0.38);
    const grd = g.createRadialGradient(0, 0, 0, 0, 0, h);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.15, 'rgba(255,255,255,0.55)');
    grd.addColorStop(0.5, 'rgba(255,255,255,0.12)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(-h, -h * 3, s, s * 3);
  });
