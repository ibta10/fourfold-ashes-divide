// Every texture in the game is painted here at load time. No image files, no licences to track.
import * as THREE from 'three';

type Paint = (ctx: CanvasRenderingContext2D, size: number, rnd: () => number) => void;

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(size: number) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

/** Turn a painted height field into a tangent-space normal map. */
function normalFrom(height: HTMLCanvasElement, strength: number): HTMLCanvasElement {
  const n = height.width;
  const src = height.getContext('2d')!.getImageData(0, 0, n, n).data;
  const out = canvas(n);
  const ctx = out.getContext('2d')!;
  const img = ctx.createImageData(n, n);
  const h = (x: number, y: number) => src[(((y + n) % n) * n + ((x + n) % n)) * 4] / 255;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (h(x + 1, y) - h(x - 1, y)) * strength;
      const dy = (h(x, y + 1) - h(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * n + x) * 4;
      img.data[i] = (-dx / len) * 127 + 128;
      img.data[i + 1] = (dy / len) * 127 + 128;
      img.data[i + 2] = (1 / len) * 127 + 128;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

function tex(c: HTMLCanvasElement, color: boolean) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface Surface { map: THREE.Texture; normalMap: THREE.Texture }

function surface(seed: number, size: number, albedo: Paint, height: Paint, strength: number): Surface {
  const a = canvas(size), h = canvas(size);
  albedo(a.getContext('2d')!, size, rng(seed));
  height(h.getContext('2d')!, size, rng(seed));
  return { map: tex(a, true), normalMap: tex(normalFrom(h, strength), false) };
}

const shade = (base: [number, number, number], k: number) =>
  `rgb(${base.map((v) => Math.max(0, Math.min(255, v * k)) | 0).join(',')})`;

function speckle(ctx: CanvasRenderingContext2D, size: number, rnd: () => number, count: number, alpha: number) {
  for (let i = 0; i < count; i++) {
    const v = rnd() < 0.5 ? 0 : 255;
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * rnd()})`;
    ctx.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 2.5, 1 + rnd() * 2.5);
  }
}

/** Rows of blocks with offset joints: used for cobbles, bricks, ashlar and slates. */
function blocks(cols: number, rows: number, base: [number, number, number], round: number, heightMode: boolean): Paint {
  return (ctx, size, rnd) => {
    ctx.fillStyle = heightMode ? '#202020' : shade(base, 0.45);
    ctx.fillRect(0, 0, size, size);
    const bh = size / rows;
    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (size / cols / 2) + (rnd() - 0.5) * 6;
      let x = 0;
      const widths: number[] = [];
      for (let c = 0; c < cols; c++) widths.push(0.75 + rnd() * 0.5);
      const sum = widths.reduce((a, b) => a + b, 0);
      for (let c = 0; c < cols; c++) {
        const bw = (widths[c] / sum) * size;
        const k = 0.78 + rnd() * 0.4;
        const gap = 1.5 + rnd() * 1.5;
        ctx.fillStyle = heightMode ? shade([205, 205, 205], 0.85 + rnd() * 0.3) : shade(base, k);
        for (const wrap of [-size, 0, size]) {
          ctx.beginPath();
          ctx.roundRect(x + offset + wrap + gap, r * bh + gap, bw - gap * 2, bh - gap * 2, round);
          ctx.fill();
        }
        x += bw;
      }
    }
    speckle(ctx, size, rnd, heightMode ? 900 : 2200, heightMode ? 0.25 : 0.12);
  };
}

export function makeSurfaces() {
  const S = 256;
  const make = (seed: number, cols: number, rows: number, base: [number, number, number], round: number, strength: number) =>
    surface(seed, S, blocks(cols, rows, base, round, false), blocks(cols, rows, base, round, true), strength);

  const plate: Paint = (ctx, size, rnd) => {
    ctx.fillStyle = '#625955';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        ctx.fillStyle = shade([120, 106, 94], 0.85 + rnd() * 0.3);
        ctx.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
        ctx.fillStyle = 'rgba(10,8,8,0.75)';
        for (let s = 0; s < 5; s++) ctx.fillRect(x * 64 + 10, y * 64 + 10 + s * 10, 44, 4);
        ctx.fillStyle = '#9a8a70';
        for (const [dx, dy] of [[6, 6], [58, 6], [6, 58], [58, 58]]) ctx.fillRect(x * 64 + dx - 2, y * 64 + dy - 2, 4, 4);
      }
    }
    speckle(ctx, size, rnd, 1500, 0.14);
  };
  const plateHeight: Paint = (ctx, size, rnd) => {
    ctx.fillStyle = '#303030';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        ctx.fillStyle = '#c0c0c0';
        ctx.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
        ctx.fillStyle = '#404040';
        for (let s = 0; s < 5; s++) ctx.fillRect(x * 64 + 10, y * 64 + 10 + s * 10, 44, 4);
        ctx.fillStyle = '#ffffff';
        for (const [dx, dy] of [[6, 6], [58, 6], [6, 58], [58, 58]]) ctx.fillRect(x * 64 + dx - 2, y * 64 + dy - 2, 4, 4);
      }
    }
    speckle(ctx, size, rnd, 400, 0.2);
  };

  return {
    cobble: make(11, 8, 9, [92, 90, 104], 9, 2.6),
    brick: make(23, 5, 12, [128, 66, 52], 2, 2.2),
    ashlar: make(31, 3, 6, [118, 112, 110], 3, 2.0),
    iron: make(47, 4, 4, [74, 70, 72], 2, 1.6),
    slate: make(53, 7, 12, [58, 62, 80], 4, 2.4),
    plank: make(61, 1, 8, [110, 80, 54], 2, 1.6),
    rock: make(71, 4, 5, [52, 46, 58], 14, 3.2),
    grate: surface(83, S, plate, plateHeight, 2.0),
  };
}

function radial(size: number, stops: [number, string][]) {
  const c = canvas(size);
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, col] of stops) g.addColorStop(at, col);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

export const glowTexture = () =>
  tex(radial(128, [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']]), true);

export function puffTexture() {
  const size = 128;
  const c = canvas(size);
  const ctx = c.getContext('2d')!;
  const rnd = rng(97);
  for (let i = 0; i < 46; i++) {
    const a = rnd() * Math.PI * 2, d = rnd() * 36, r = 14 + rnd() * 22;
    const x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.16)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  return tex(c, true);
}

/** Tileable soft cloud, used in layers to give the Divide its depth. */
export function mistTexture() {
  const size = 256;
  const c = canvas(size);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  const rnd = rng(131);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 90; i++) {
    const x = rnd() * size, y = rnd() * size, r = 14 + rnd() * 46, a = 0.05 + rnd() * 0.16;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        g.addColorStop(0, `rgba(255,255,255,${a})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
  }
  return tex(c, true);
}

/** A four-pointed glint, shown at the moment an enemy commits to its attack. */
export function starTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const glow = x.createRadialGradient(64, 64, 0, 64, 64, 40);
  glow.addColorStop(0, 'rgba(255,240,220,1)');
  glow.addColorStop(0.25, 'rgba(255,120,70,0.7)');
  glow.addColorStop(1, 'rgba(255,60,30,0)');
  x.fillStyle = glow;
  x.fillRect(0, 0, 128, 128);
  x.fillStyle = '#fff4e6';
  x.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const r = i % 2 ? 7 : 62;
    x.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
  }
  x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
