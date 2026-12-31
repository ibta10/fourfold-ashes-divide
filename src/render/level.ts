// Builds the static city from the tile map, and animates the parts the story changes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TILE } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import { forecast, lampPower } from '../sim/ledger.ts';
import { glowTexture, makeSurfaces, mistTexture, rng, type Surface } from './textures.ts';

export type Area = 'lantern' | 'underbank' | 'junction' | 'works' | 'deep';

/** Where the Sleeper shows herself, clear of the shrine island. */
export const EYE = { x: 22, z: 71 };

export interface LightSource {
  x: number; y: number; z: number; color: number; intensity: number; distance: number; area: Area; flicker: number;
}

export const AREA_COLOR: Record<Area, number> = {
  lantern: 0xffbe5c, underbank: 0xff7648, junction: 0xffd49a, works: 0xff9142, deep: 0x8f86ff,
};

export const areaOf = (tx: number, tz: number): Area =>
  tz < 10 ? 'deep' : tz < 16 ? 'works' : tx <= 15 ? 'underbank' : tx >= 32 ? 'lantern' : 'junction';

/** Shared uniforms: walls between the camera and the player dissolve so the fight stays visible. */
export const fade = {
  uFadeCenter: { value: new THREE.Vector2() },
  uFadeRadius: { value: 0 },
  uFadeDepth: { value: 0 },
};

function occludable<T extends THREE.Material>(m: T): T {
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, fade);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vFadeDepth;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvFadeDepth = -mvPosition.z;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFadeDepth;\nuniform vec2 uFadeCenter;\nuniform float uFadeRadius;\nuniform float uFadeDepth;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if (vFadeDepth < uFadeDepth) {
          float fd = distance(gl_FragCoord.xy, uFadeCenter) / max(uFadeRadius, 1.0);
          if (fd < 1.0) {
            float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            if (noise > mix(0.12, 1.0, smoothstep(0.55, 1.0, fd))) discard;
          }
        }`);
  };
  m.customProgramCacheKey = () => 'occludable';
  return m;
}

// ------------------------------------------------------------------ geometry helpers

type Geo = THREE.BufferGeometry;

function quad(p: number[][], uv: number[][]): Geo {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p.flat(), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv.flat(), 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.computeVertexNormals();
  return g;
}

const UV = 0.25;
const floorQuad = (x0: number, z0: number, x1: number, z1: number, y = 0) =>
  quad([[x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]], [[x0 * UV, -z0 * UV], [x0 * UV, -z1 * UV], [x1 * UV, -z1 * UV], [x1 * UV, -z0 * UV]]);

/** Vertical face from a to b; its normal is to the right of the walk direction. */
function wallQuad(ax: number, az: number, bx: number, bz: number, y0: number, y1: number): Geo {
  const u0 = (ax + az) * UV, u1 = u0 + Math.hypot(bx - ax, bz - az) * UV;
  return quad([[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]], [[u0, y0 * UV], [u1, y0 * UV], [u1, y1 * UV], [u0, y1 * UV]]);
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): Geo =>
  new THREE.BoxGeometry(w, h, d).rotateY(ry).translate(x, y, z);
const cyl = (r0: number, r1: number, h: number, x: number, y: number, z: number, seg = 10): Geo =>
  new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y, z);
const ring = (R: number, r: number, x: number, y: number, z: number, flat = true): Geo => {
  const g = new THREE.TorusGeometry(R, r, 6, 20);
  if (flat) g.rotateX(Math.PI / 2);
  return g.translate(x, y, z);
};

class Batcher {
  private parts = new Map<string, Geo[]>();
  add(mat: string, x: number, z: number, ...geos: Geo[]) {
    const key = `${mat}|${Math.floor(x / 20)}|${Math.floor(z / 20)}`;
    if (!this.parts.has(key)) this.parts.set(key, []);
    this.parts.get(key)!.push(...geos);
  }
  build(group: THREE.Group, mats: Record<string, THREE.Material>) {
    for (const [key, list] of this.parts) {
      const name = key.split('|')[0];
      const merged = mergeGeometries(list);
      if (!merged) throw new Error(`could not merge ${key}`);
      const mesh = new THREE.Mesh(merged, mats[name]);
      mesh.receiveShadow = true;
      mesh.castShadow = !['cobble', 'plate', 'plank', 'ground', 'rock'].includes(name);
      group.add(mesh);
      for (const g of list) g.dispose();
    }
  }
}

function wheel(R: number, tube: number, spokes: number, mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.TorusGeometry(R, tube, 8, 28), mat));
  for (let i = 0; i < spokes; i++) {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(tube * 0.55, tube * 0.55, R * 2, 6), mat);
    s.rotation.z = (i / spokes) * Math.PI;
    g.add(s);
  }
  g.add(new THREE.Mesh(new THREE.SphereGeometry(tube * 1.8, 10, 8), mat));
  g.traverse((o) => { o.castShadow = true; });
  return g;
}

function eyeTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const x = c.getContext('2d')!;
  x.scale(2, 2);
  const rand = rng(41);
  const almond = () => {
    x.beginPath();
    x.moveTo(6, 128);
    x.quadraticCurveTo(256, -40, 506, 128);
    x.quadraticCurveTo(256, 296, 6, 128);
    x.closePath();
  };

  x.save();
  almond();
  x.clip();
  const sclera = x.createRadialGradient(256, 128, 60, 256, 128, 250);
  sclera.addColorStop(0, 'rgba(150,200,255,0.85)');
  sclera.addColorStop(0.45, 'rgba(70,86,200,0.55)');
  sclera.addColorStop(1, 'rgba(24,12,60,0)');
  x.fillStyle = sclera;
  x.fillRect(0, 0, 512, 256);
  // Veins run in from the corners.
  x.strokeStyle = 'rgba(190,150,255,0.22)';
  x.lineWidth = 0.8;
  for (let i = 0; i < 26; i++) {
    const side = i % 2 ? 1 : -1;
    let px = 256 + side * (150 + rand() * 80), py = 128 + (rand() - 0.5) * 70;
    x.beginPath();
    x.moveTo(px, py);
    for (let s = 0; s < 5; s++) {
      px -= side * (8 + rand() * 9);
      py += (rand() - 0.5) * 14;
      x.lineTo(px, py);
    }
    x.stroke();
  }
  // The lids shade the eye, which gives it a curve.
  for (const [width, alpha] of [[70, 0.25], [40, 0.35], [16, 0.5]] as const) {
    almond();
    x.lineWidth = width;
    x.strokeStyle = `rgba(2,0,12,${alpha})`;
    x.stroke();
  }

  const iris = x.createRadialGradient(256, 128, 10, 256, 128, 84);
  iris.addColorStop(0, '#ffe9a8');
  iris.addColorStop(0.4, '#e8892c');
  iris.addColorStop(0.82, '#8a3416');
  iris.addColorStop(1, 'rgba(60,12,20,0.95)');
  x.fillStyle = iris;
  x.beginPath();
  x.arc(256, 128, 84, 0, Math.PI * 2);
  x.fill();
  for (let i = 0; i < 220; i++) {
    const a = rand() * Math.PI * 2, r0 = 16 + rand() * 22, r1 = r0 + 14 + rand() * 40;
    x.strokeStyle = rand() < 0.65 ? `rgba(255,214,130,${0.12 + rand() * 0.3})` : `rgba(50,8,4,${0.25 + rand() * 0.35})`;
    x.lineWidth = 0.5 + rand() * 1.3;
    x.beginPath();
    x.moveTo(256 + Math.cos(a) * r0, 128 + Math.sin(a) * r0);
    x.lineTo(256 + Math.cos(a) * Math.min(80, r1), 128 + Math.sin(a) * Math.min(80, r1));
    x.stroke();
  }
  x.lineWidth = 5;
  x.strokeStyle = 'rgba(26,4,30,0.85)';
  x.beginPath();
  x.arc(256, 128, 84, 0, Math.PI * 2);
  x.stroke();

  // Slit pupil with a soft rim, and one catch light.
  x.shadowColor = '#05020a';
  x.shadowBlur = 16;
  x.fillStyle = '#05020a';
  x.beginPath();
  x.ellipse(256, 128, 13, 74, 0, 0, Math.PI * 2);
  x.fill();
  x.shadowBlur = 10;
  x.shadowColor = '#ffffff';
  x.fillStyle = 'rgba(255,255,255,0.85)';
  x.beginPath();
  x.ellipse(229, 100, 9, 6, -0.5, 0, Math.PI * 2);
  x.fill();
  x.restore();

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ------------------------------------------------------------------ level

interface WindowSet { mesh: THREE.InstancedMesh; thresholds: number[]; tones: number[] }

export class Level {
  readonly group = new THREE.Group();
  readonly lights: LightSource[] = [];
  readonly steamVents: { x: number; y: number; z: number }[] = [];
  readonly chimneys: { x: number; y: number; z: number }[] = [];
  private windows = new Map<Area, WindowSet>();
  private doors: { ch: string; mesh: THREE.Object3D }[] = [];
  private lanterns: { glow: THREE.Sprite; pool: THREE.Mesh; area: Area; light: LightSource }[] = [];
  private taps: { fluid: THREE.Mesh; district: 'lantern' | 'underbank'; light: LightSource }[] = [];
  private greatWheel!: THREE.Group;
  private drainWheel!: THREE.Group;
  private pages: { id: number; mesh: THREE.Object3D; x: number; z: number }[] = [];
  private tag: THREE.Object3D | null = null;
  private valveWheels: THREE.Group[] = [];
  private chasm!: THREE.Mesh;
  private mists: THREE.Mesh[] = [];
  private eye!: THREE.Mesh;
  private eyeOpen = 0;
  private power: Record<Area, number> = { lantern: 1, underbank: 1, junction: 1, works: 1, deep: 1 };
  private shown: Partial<Record<Area, number>> = {};
  private glowTex = glowTexture();

  constructor(world: World) {
    const s = makeSurfaces();
    const std = (surf: Surface | null, color: number, roughness = 0.85, metalness = 0.05) =>
      new THREE.MeshStandardMaterial({ map: surf?.map ?? null, normalMap: surf?.normalMap ?? null, color, roughness, metalness });
    const mats: Record<string, THREE.Material> = {
      cobble: std(s.cobble, 0xd4d2e6, 0.62, 0.12),
      plate: std(s.grate, 0xc9c2bc, 0.55, 0.45),
      plank: std(s.plank, 0xd8c2a8),
      brickU: occludable(std(s.brick, 0xd9b6a8)),
      stoneL: occludable(std(s.ashlar, 0xd6d0c4)),
      stoneJ: occludable(std(s.ashlar, 0x9a98ac)),
      works: occludable(std(s.brick, 0x8d7f86, 0.8, 0.1)),
      deepwall: occludable(std(s.rock, 0x8b86b8)),
      roof: occludable(std(s.slate, 0xc9d4f2, 0.75)),
      iron: occludable(std(s.iron, 0xb9b4c2, 0.5, 0.65)),
      ironLow: std(s.iron, 0xb9b4c2, 0.5, 0.65),
      brass: std(null, 0xc69a52, 0.32, 0.85),
      copper: occludable(std(null, 0xb56a45, 0.38, 0.8)),
      wood: std(s.plank, 0xa98561),
      rock: std(s.rock, 0x6b6684, 0.95),
      dark: occludable(std(null, 0x2c2838, 0.9)),
      red: std(null, 0xa8382c, 0.45, 0.4),
      cloth: std(null, 0x6e3a4a, 0.95),
      paper: std(null, 0xd9ceb0, 0.9),
      ground: std(s.rock, 0x23212f, 1),
      back: std(s.brick, 0x3a3548, 0.95),
      snow: occludable(std(null, 0x626b92, 0.95)),
    };
    const b = new Batcher();
    const g = world.grid;
    const rand = rng(1229);
    const isWall = (c: string) => c === '#' || c === '=';
    const heightAt = (tx: number, tz: number) => {
      const c = g.at(tx, tz);
      if (c === '#') return tz < 10 ? 3.6 : 3.2;
      if (c !== '=') return 0;
      const h = rng(Math.floor(tx / 2) * 7919 + Math.floor(tz / 2) * 104729 + 5)();
      // Low blocks in the middle of the streets keep the view open.
      const central = tx > 2 && tx < 45 && tz > 18 && tz < 27;
      return central ? 2.4 + h * 1.4 : 3.6 + h * 3.2;
    };

    const windowSlots = new Map<Area, THREE.Matrix4[]>();
    const frameList: THREE.Matrix4[] = [];
    const slot = (area: Area, x: number, y: number, z: number, ry: number) => {
      if (!windowSlots.has(area)) windowSlots.set(area, []);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry);
      const n = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
      windowSlots.get(area)!.push(new THREE.Matrix4().compose(new THREE.Vector3(x + n.x * 0.05, y, z + n.z * 0.05), q, new THREE.Vector3(1, 1, 1)));
      frameList.push(new THREE.Matrix4().compose(new THREE.Vector3(x + n.x * 0.025, y, z + n.z * 0.025), q, new THREE.Vector3(1, 1, 1)));
    };

    for (let tz = 0; tz < g.h; tz++) {
      for (let tx = 0; tx < g.w; tx++) {
        const c = g.at(tx, tz);
        const x0 = tx * TILE, x1 = x0 + TILE, z0 = tz * TILE, z1 = z0 + TILE;
        const cx = x0 + 1, cz = z0 + 1;
        const area = areaOf(tx, tz);

        if (isWall(c)) {
          const h = heightAt(tx, tz);
          const mat = c === '#' ? (tz < 10 ? 'deepwall' : 'works') : area === 'underbank' ? 'brickU' : area === 'lantern' ? 'stoneL' : 'stoneJ';
          const sides: [number, number, number, number, number, number, number][] = [
            [0, 1, x0, z1, x1, z1, 0],
            [0, -1, x1, z0, x0, z0, Math.PI],
            [1, 0, x1, z1, x1, z0, Math.PI / 2],
            [-1, 0, x0, z0, x0, z1, -Math.PI / 2],
          ];
          for (const [dx, dz, ax, az, bx, bz, ry] of sides) {
            const nh = heightAt(tx + dx, tz + dz);
            if (nh >= h - 0.05) continue;
            b.add(mat, cx, cz, wallQuad(ax, az, bx, bz, nh, h));
            const openSide = !isWall(g.at(tx + dx, tz + dz));
            if (openSide && g.at(tx + dx, tz + dz) !== ' ') {
              // Plinth and cornice give the walls a silhouette.
              const mx = (ax + bx) / 2, mz = (az + bz) / 2;
              b.add(c === '#' ? 'ironLow' : 'stoneJ', cx, cz, box(2.04, 0.3, 0.16, mx, 0.15, mz, ry));
              b.add(c === '#' ? 'iron' : 'snow', cx, cz, box(2.08, 0.14, 0.24, mx, h - 0.05, mz, ry));
            }
            if (c === '=' && openSide && dz !== -1) {
              const tangent = new THREE.Vector2(bx - ax, bz - az).normalize();
              for (let y = 1.5; y < h - 0.6; y += 1.45) {
                for (const k of [0.5, 1.5]) slot(area, ax + tangent.x * k, y, az + tangent.y * k, ry);
              }
            }
          }
          b.add(c === '#' ? 'dark' : 'roof', cx, cz, floorQuad(x0, z0, x1, z1, h));
          if (c === '=' && rand() < 0.16) {
            const sx = cx + (rand() - 0.5), sz = cz + (rand() - 0.5);
            b.add('brickU', cx, cz, box(0.5, 1.1, 0.5, sx, h + 0.55, sz));
            if (this.chimneys.length < 40) this.chimneys.push({ x: sx, y: h + 1.25, z: sz });
          } else if (c === '=' && rand() < 0.07) {
            b.add('iron', cx, cz, cyl(0.7, 0.7, 1.0, cx, h + 0.8, cz), cyl(0.05, 0.75, 0.4, cx, h + 1.5, cz));
          }
          if (c === '#' && tz >= 10 && rand() < 0.35) {
            b.add('copper', cx, cz, new THREE.CylinderGeometry(0.16, 0.16, 2, 8).rotateZ(Math.PI / 2).translate(cx, h + 0.2, cz));
          }
          continue;
        }

        if (c === ' ') continue;
        if (c === '~') continue;

        // Floor under every walkable tile and object.
        const nearPlate = [[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dz]) => g.at(tx + dx, tz + dz) === ',');
        const floor = c === '-' ? 'plank' : c === ',' || (nearPlate && c !== '.') || '123'.includes(c) ? 'plate' : 'cobble';
        b.add(floor, cx, cz, floorQuad(x0, z0, x1, z1, 0));

        // Cliff edges drop into the Divide.
        const edges: [number, number, number, number, number, number][] = [
          [0, 1, x0, z1, x1, z1], [0, -1, x1, z0, x0, z0], [1, 0, x1, z1, x1, z0], [-1, 0, x0, z0, x0, z1],
        ];
        for (const [dx, dz, ax, az, bx, bz] of edges) {
          if (g.at(tx + dx, tz + dz) !== '~') continue;
          if (c === '-') {
            b.add('wood', cx, cz, box(0.12, 0.9, 0.12, (ax + bx) / 2, 0.45, (az + bz) / 2), box(dz ? 2 : 0.07, 0.07, dx ? 2 : 0.07, (ax + bx) / 2, 0.85, (az + bz) / 2));
          } else {
            b.add('rock', cx, cz, wallQuad(ax, az, bx, bz, -16, 0));
            b.add('ironLow', cx, cz, box(dz ? 2 : 0.18, 0.18, dx ? 2 : 0.18, (ax + bx) / 2, 0.05, (az + bz) / 2));
          }
        }

        const src = (y: number, color: number, intensity: number, distance: number, flicker = 0.05): LightSource => {
          const l = { x: cx, y, z: cz, color, intensity, distance, area, flicker };
          this.lights.push(l);
          return l;
        };

        switch (c) {
          case '_':
            for (const ox of [0.35, 1.65]) b.add('ironLow', cx, cz, box(0.12, 1.1, 0.12, x0 + ox, 0.55, z1 - 0.15));
            b.add('ironLow', cx, cz, box(2, 0.1, 0.14, cx, 1.08, z1 - 0.15), box(2, 0.06, 0.08, cx, 0.6, z1 - 0.15));
            break;
          case 'P': {
            const top = tz < 16 ? 3.4 : 4.4;
            b.add('copper', cx, cz, cyl(0.48, 0.48, top, cx, top / 2, cz, 14), ring(0.56, 0.11, cx, 0.3, cz), ring(0.56, 0.09, cx, top * 0.55, cz), ring(0.56, 0.11, cx, top - 0.15, cz));
            b.add('copper', cx, cz, new THREE.SphereGeometry(0.55, 12, 8).translate(cx, top, cz));
            this.steamVents.push({ x: cx + 0.45, y: top * 0.6, z: cz });
            break;
          }
          case 'V': {
            b.add('ironLow', cx, cz, cyl(0.34, 0.44, 1.0, cx, 0.5, cz), cyl(0.5, 0.5, 0.16, cx, 0.08, cz));
            const wh = wheel(0.55, 0.08, 3, mats.red);
            wh.position.set(cx, 1.2, cz);
            wh.rotation.x = Math.PI / 2;
            this.group.add(wh);
            this.valveWheels.push(wh);
            break;
          }
          case 'c':
            b.add('wood', cx, cz, box(1.15, 1.0, 1.15, cx - 0.25, 0.5, cz - 0.2, rand() * 0.5), box(0.8, 0.8, 0.8, cx + 0.5, 0.4, cz + 0.45, rand()), box(0.7, 0.7, 0.7, cx - 0.2, 1.35, cz - 0.15, rand()));
            break;
          case 'l': {
            const y = 3.1;
            b.add('dark', cx, cz, box(7, 0.04, 0.04, cx, 4.05, cz), box(0.04, 0.8, 0.04, cx, 3.65, cz));
            b.add('brass', cx, cz, cyl(0.06, 0.24, 0.18, cx, y + 0.28, cz, 6), cyl(0.18, 0.1, 0.1, cx, y - 0.24, cz, 6));
            const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: AREA_COLOR[area], transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
            glow.position.set(cx, y, cz);
            glow.scale.setScalar(1.7);
            const pool = new THREE.Mesh(new THREE.PlaneGeometry(6.5, 6.5), new THREE.MeshBasicMaterial({ map: this.glowTex, color: AREA_COLOR[area], transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending }));
            pool.rotation.x = -Math.PI / 2;
            pool.position.set(cx, 0.03, cz);
            this.group.add(glow, pool);
            this.lanterns.push({ glow, pool, area, light: src(y - 0.2, AREA_COLOR[area], 16, 11) });
            break;
          }
          case 'L':
          case 'U': {
            const district = c === 'L' ? 'lantern' : 'underbank';
            const color = c === 'L' ? 0xffb340 : 0xff5a52;
            b.add('ironLow', cx, cz, cyl(0.8, 0.9, 0.3, cx, 0.15, cz, 12), cyl(0.16, 0.16, 2.3, cx - 0.55, 1.3, cz), cyl(0.16, 0.16, 2.3, cx + 0.55, 1.3, cz), box(1.5, 0.18, 0.5, cx, 2.5, cz));
            b.add('brass', cx, cz, cyl(0.46, 0.46, 0.16, cx, 0.45, cz, 14), cyl(0.46, 0.46, 0.16, cx, 2.3, cz, 14), ring(0.34, 0.05, cx, 2.75, cz, false));
            const fluid = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.7, 14), new THREE.MeshBasicMaterial({ color }));
            fluid.position.set(cx, 1.38, cz);
            const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 1.72, 14, 1, true), new THREE.MeshStandardMaterial({ color: 0xaaccdd, transparent: true, opacity: 0.18, roughness: 0.1, metalness: 0.2, depthWrite: false }));
            glass.position.set(cx, 1.38, cz);
            this.group.add(fluid, glass);
            this.taps.push({ fluid, district, light: src(1.8, color, 10, 8) });
            break;
          }
          case 'f':
            b.add('ironLow', cx, cz, cyl(0.62, 0.72, 1.1, cx, 0.55, cz, 12), ring(0.66, 0.08, cx, 1.1, cz), ring(0.68, 0.07, cx, 0.3, cz));
            {
              const fire = new THREE.Mesh(new THREE.CircleGeometry(0.55, 14), new THREE.MeshBasicMaterial({ color: 0xff8a30 }));
              fire.rotation.x = -Math.PI / 2;
              fire.position.set(cx, 1.12, cz);
              this.group.add(fire);
            }
            src(1.8, 0xff7a2a, 18, 10, 0.3);
            break;
          case 'Q': {
            b.add('ironLow', cx, cz, box(1.5, 1.1, 0.9, cx, 0.55, cz), box(1.6, 0.12, 1.0, cx, 1.16, cz));
            b.add('brass', cx, cz, cyl(0.14, 0.14, 0.12, cx - 0.4, 1.28, cz), cyl(0.14, 0.14, 0.12, cx + 0.05, 1.28, cz), box(0.08, 0.5, 0.08, cx + 0.5, 1.45, cz));
            src(1.9, 0x66f0ff, 5, 6);
            break;
          }
          case 'S':
            b.add('stoneL', cx, cz, box(1.2, 0.3, 1.2, cx, 0.15, cz), box(0.5, 1.7, 0.4, cx, 1.1, cz), box(0.8, 0.2, 0.6, cx, 2.0, cz));
            for (const ox of [-0.4, 0.05, 0.42]) {
              b.add('paper', cx, cz, cyl(0.05, 0.05, 0.24, cx + ox, 0.42, cz + 0.45, 6));
              const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffb060, depthWrite: false, blending: THREE.AdditiveBlending }));
              flame.position.set(cx + ox, 0.62, cz + 0.45);
              flame.scale.setScalar(0.35);
              this.group.add(flame);
            }
            src(1.2, 0xffa050, 6, 6, 0.3);
            break;
          case 'p': {
            const page = new THREE.Group();
            const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.66), new THREE.MeshBasicMaterial({ color: 0xf2e6c4, side: THREE.DoubleSide }));
            sheet.rotation.x = -Math.PI / 2;
            const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xfff0c0, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
            halo.scale.setScalar(1.3);
            halo.position.y = 0.25;
            page.add(sheet, halo);
            page.position.set(cx, 0.06, cz);
            this.group.add(page);
            this.pages.push({ id: this.pages.length, mesh: page, x: cx, z: cz });
            break;
          }
          case 'k': {
            const t = new THREE.Group();
            const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 12), mats.brass);
            const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffd080, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
            halo.position.y = 0.2;
            t.add(disc, halo);
            t.position.set(cx, 0.08, cz);
            this.group.add(t);
            this.tag = t;
            break;
          }
          case '1':
          case '2':
          case '3': {
            const gate = new THREE.Group();
            const alongX = true;
            for (let i = 0; i < 5; i++) {
              const bar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.9, 0.16), mats.ironLow);
              bar.position.set((i - 2) * 0.42, 1.45, 0);
              bar.castShadow = true;
              gate.add(bar);
            }
            for (const y of [0.5, 1.5, 2.5]) {
              const rail = new THREE.Mesh(new THREE.BoxGeometry(alongX ? 2 : 0.2, 0.2, 0.22), c === '3' ? mats.copper : mats.brass);
              rail.position.y = y;
              gate.add(rail);
            }
            gate.position.set(cx, 0, cz);
            this.group.add(gate);
            this.doors.push({ ch: c, mesh: gate });
            break;
          }
          default:
            break;
        }
      }
    }

    this.buildLandmarks(world, b, mats, rand);
    this.buildBackdrop(world, b, rand, slot);
    b.build(this.group, mats);
    this.buildWindows(windowSlots, frameList, rand);
    this.buildDivide(world);
  }

  private buildLandmarks(world: World, b: Batcher, mats: Record<string, THREE.Material>, rand: () => number) {
    const gv = world.grid.markers.filter((m) => m.ch === 'G');
    const gx = (gv[0].x + gv[gv.length - 1].x) / 2, gz = gv[0].z;
    b.add('stoneL', gx, gz, box(4.2, 0.35, 2.4, gx, 0.17, gz), box(2.2, 2.2, 0.9, gx, 1.45, gz - 0.55));
    b.add('copper', gx, gz, cyl(0.42, 0.42, 3.6, gx - 1.7, 1.8, gz - 0.4), cyl(0.42, 0.42, 3.6, gx + 1.7, 1.8, gz - 0.4), ring(0.52, 0.1, gx - 1.7, 2.9, gz - 0.4), ring(0.52, 0.1, gx + 1.7, 2.9, gz - 0.4));
    b.add('copper', gx, gz, new THREE.CylinderGeometry(0.3, 0.3, 3.4, 10).rotateZ(Math.PI / 2).translate(gx, 3.3, gz - 0.55));
    this.greatWheel = wheel(1.55, 0.17, 4, mats.brass);
    this.greatWheel.position.set(gx, 2.0, gz + 0.05);
    this.group.add(this.greatWheel);
    for (const [dx, area] of [[-1.7, 'underbank'], [1.7, 'lantern']] as const) {
      const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: AREA_COLOR[area], depthWrite: false, blending: THREE.AdditiveBlending }));
      lamp.position.set(gx + dx, 4.0, gz - 0.4);
      lamp.scale.setScalar(1.6);
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), new THREE.MeshBasicMaterial({ map: this.glowTex, color: AREA_COLOR[area], transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending }));
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(gx + dx, 0.04, gz + 1.4);
      this.group.add(lamp, pool);
      const light = { x: gx + dx, y: 3.6, z: gz + 0.6, color: AREA_COLOR[area], intensity: 16, distance: 10, area: area as Area, flicker: 0.04 };
      this.lights.push(light);
      this.lanterns.push({ glow: lamp, pool, area, light });
    }

    const d = world.marker('D');
    b.add('ironLow', d.x, d.z, ring(1.5, 0.22, d.x, 0.12, d.z), ring(2.1, 0.1, d.x, 0.06, d.z));
    this.drainWheel = wheel(1.05, 0.12, 3, mats.brass);
    this.drainWheel.rotation.x = Math.PI / 2;
    const holder = new THREE.Group();
    holder.add(this.drainWheel);
    holder.position.set(d.x, 0.75, d.z);
    this.group.add(holder);
    const pit = new THREE.Mesh(new THREE.CircleGeometry(1.5, 24), new THREE.MeshBasicMaterial({ color: 0x6a5cff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    pit.rotation.x = -Math.PI / 2;
    pit.position.set(d.x, 0.04, d.z);
    this.group.add(pit);
    this.lights.push({ x: d.x, y: 1.6, z: d.z, color: 0x8f86ff, intensity: 16, distance: 12, area: 'deep', flicker: 0.1 });

    // Cracks in the boss floor with a little sleep-light showing through. Dark first, so they read as
    // broken stone and not as lightning when seen from a distance.
    const crack = document.createElement('canvas');
    crack.width = crack.height = 512;
    const cx = crack.getContext('2d')!;
    cx.lineCap = cx.lineJoin = 'round';
    const lines: [number, number][][] = [];
    for (let i = 0; i < 7; i++) {
      let x = 256, y = 256, a = (i / 7) * Math.PI * 2 + rand();
      const line: [number, number][] = [[x, y]];
      for (let s = 0; s < 7; s++) {
        a += (rand() - 0.5) * 1.3;
        x += Math.cos(a) * 22;
        y += Math.sin(a) * 22;
        line.push([x, y]);
        if (s === 2 || s === 4) {
          const b = a + (rand() > 0.5 ? 1 : -1) * (0.7 + rand() * 0.6);
          const bx = x + Math.cos(b) * 20, by = y + Math.sin(b) * 20;
          lines.push([[x, y], [bx, by], [bx + Math.cos(b + 0.5) * 18, by + Math.sin(b + 0.5) * 18]]);
        }
      }
      lines.push(line);
    }
    for (const [width, style] of [[6, 'rgba(4,3,10,0.8)'], [1.3, 'rgba(128,110,236,0.6)']] as const) {
      cx.lineWidth = width;
      cx.strokeStyle = style;
      for (const [first, ...rest] of lines) {
        cx.beginPath();
        cx.moveTo(...first);
        for (const pt of rest) cx.lineTo(...pt);
        cx.stroke();
      }
    }
    const cracks = new THREE.Mesh(new THREE.PlaneGeometry(19, 11), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(crack), transparent: true, opacity: 0.85, depthWrite: false }));
    cracks.rotation.x = -Math.PI / 2;
    cracks.position.set(world.marker('B').x, 0.05, world.marker('B').z);
    this.group.add(cracks);
    for (const [ox, oz] of [[-12, -2], [12, -2], [-12, 6], [12, 6]]) {
      this.lights.push({ x: world.marker('B').x + ox, y: 2.6, z: world.marker('B').z + oz, color: 0x7ad0ff, intensity: 14, distance: 13, area: 'deep', flicker: 0.12 });
    }
    // Wall lamps in the Pump House: along the hall and down both entry corridors.
    for (const [tx, tz] of [[12, 10], [17, 10], [24, 10], [30, 10], [10, 13], [21, 13], [26, 13], [15, 12], [30, 12]]) {
      const x = tx * TILE + 1, z = tz * TILE + 0.3;
      b.add('brass', x, z, box(0.4, 0.3, 0.3, x, 2.4, z));
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: AREA_COLOR.works, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.position.set(x, 2.4, z + 0.25);
      glow.scale.setScalar(1.3);
      this.group.add(glow);
      this.lights.push({ x, y: 2.7, z: z + 1.3, color: AREA_COLOR.works, intensity: 20, distance: 12, area: 'works', flicker: 0.12 });
    }
  }

  /** Buildings beyond the playable streets, so the city does not stop at the walls. */
  private buildBackdrop(world: World, b: Batcher, rand: () => number, slot: (a: Area, x: number, y: number, z: number, ry: number) => void) {
    const g = world.grid;
    const W = g.w * TILE;
    const nearSolid = (tx: number, tz: number) => {
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (g.at(tx + dx, tz + dz) !== ' ') return true;
      return false;
    };
    b.add('ground', 0, 0, floorQuad(-40, -44, W + 40, 29 * TILE, -0.06));
    b.add('rock', 0, 58, wallQuad(-40, 29 * TILE, 0, 29 * TILE, -16, 0), wallQuad(W, 29 * TILE, W + 40, 29 * TILE, -16, 0));
    for (let z = -36; z < 29 * TILE - 4; z += 5.5) {
      for (let x = -36; x < W + 36; x += 5.5) {
        const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE);
        const inMap = tx >= 0 && tz >= 0 && tx < g.w && tz < g.h;
        if (inMap && (nearSolid(tx, tz) || nearSolid(tx + 2, tz) || nearSolid(tx, tz + 2) || nearSolid(tx + 2, tz + 2))) continue;
        if (!inMap && x > -6 && x < W + 1 && z > -6 && z < 29 * TILE) continue;
        if (rand() < 0.28) continue;
        const w = 2.6 + rand() * 2.2, d = 2.6 + rand() * 2.2, h = 1.5 + rand() * rand() * 6;
        const px = x + rand() * 1.5, pz = z + rand() * 1.5;
        if (rand() < 0.14) {
          b.add('back', px, pz, cyl(w / 2.2, w / 2.2, h, px + w / 2, h / 2, pz + d / 2, 12), cyl(0.2, w / 2.1, 0.8, px + w / 2, h + 0.4, pz + d / 2, 12));
        } else {
          b.add('back', px, pz, box(w, h, d, px + w / 2, h / 2, pz + d / 2));
          b.add('snow', px, pz, box(w + 0.15, 0.12, d + 0.15, px + w / 2, h + 0.06, pz + d / 2));
          if (rand() < 0.5) {
            for (let y = 1.1; y < h - 0.4; y += 1.6) if (rand() < 0.55) slot('works', px + 0.6 + rand() * (w - 1.2), y, pz + d, 0);
          }
        }
        if (rand() < 0.12) {
          const top = h + 2 + rand() * 4;
          b.add('back', px, pz, cyl(0.32, 0.45, top, px + 0.6, top / 2, pz + 0.6));
          if (this.chimneys.length < 70) this.chimneys.push({ x: px + 0.6, y: top + 0.2, z: pz + 0.6 });
        }
      }
    }
  }

  private buildWindows(slots: Map<Area, THREE.Matrix4[]>, frames: THREE.Matrix4[], rand: () => number) {
    const frame = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.52, 0.74), occludable(new THREE.MeshStandardMaterial({ color: 0x1a1520, roughness: 0.8 })), frames.length);
    frames.forEach((m, i) => frame.setMatrixAt(i, m));
    this.group.add(frame);
    for (const [area, list] of slots) {
      const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.36, 0.58), occludable(new THREE.MeshBasicMaterial({ color: 0xffffff })), list.length);
      const thresholds: number[] = [], tones: number[] = [];
      list.forEach((m, i) => {
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, new THREE.Color(0x0d0f1c));
        thresholds.push(rand() < 0.5 ? rand() * 0.95 : 2); // half the windows are never lit
        tones.push(0.45 + rand() * 0.45);
      });
      this.group.add(mesh);
      this.windows.set(area, { mesh, thresholds, tones });
    }
  }

  private buildDivide(world: World) {
    const W = world.grid.w * TILE;
    const mist = mistTexture();
    const sheet = (y: number, color: number, opacity: number, repeat: number) => {
      const map = mist.clone();
      map.needsUpdate = true;
      map.repeat.set(repeat, repeat * 0.45);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.3, 46), new THREE.MeshBasicMaterial({ map, color, transparent: true, opacity, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(W / 2, y, 58 + 23);
      this.group.add(m);
      return m;
    };
    this.chasm = sheet(-15, 0x5a50d8, 0.9, 3);
    this.mists = [sheet(-9, 0x3446a8, 0.4, 4), sheet(-4, 0x2a3a80, 0.26, 6)];
    this.eye = new THREE.Mesh(new THREE.PlaneGeometry(24, 12), new THREE.MeshBasicMaterial({ map: eyeTexture(), transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
    this.eye.rotation.x = -Math.PI / 2;
    this.eye.position.set(EYE.x, -8, EYE.z);
    this.eye.renderOrder = 3;
    this.group.add(this.eye);
  }

  /** Brightness of each area's lamps, 0..1, after the player's choices. */
  areaPower(world: World): Record<Area, number> {
    const l = world.ledger;
    let lantern = lampPower(l, 'lantern'), underbank = lampPower(l, 'underbank');
    if (world.story.ending) {
      const f = forecast(l, world.story.ending);
      const level = { warm: 1, thin: 0.55, dark: 0.08 };
      lantern = level[f.lantern.level];
      underbank = level[f.underbank.level];
    }
    return { lantern, underbank, junction: (lantern + underbank) / 2, works: 0.85, deep: 1 };
  }

  update(world: World, time: number, dt: number) {
    const target = this.areaPower(world);
    for (const a of Object.keys(target) as Area[]) {
      this.power[a] += (target[a] - this.power[a]) * Math.min(1, dt * 2.5);
      const q = Math.round(this.power[a] * 40) / 40;
      const set = this.windows.get(a);
      if (set && this.shown[a] !== q) {
        this.shown[a] = q;
        const warm = new THREE.Color(AREA_COLOR[a]), off = new THREE.Color(0x0d0f1c), col = new THREE.Color();
        set.thresholds.forEach((th, i) => set.mesh.setColorAt(i, th < q ? col.copy(warm).multiplyScalar(set.tones[i]) : off));
        set.mesh.instanceColor!.needsUpdate = true;
      }
    }
    for (const l of this.lanterns) {
      const p = this.power[l.area];
      (l.glow.material as THREE.SpriteMaterial).opacity = 0.15 + 0.85 * p;
      (l.pool.material as THREE.MeshBasicMaterial).opacity = 0.2 * p;
    }
    for (const tap of this.taps) {
      const left = Math.max(0.03, (100 - world.ledger.drawn[tap.district] + world.ledger.gifted[tap.district]) / 100);
      const h = Math.min(1, left);
      tap.fluid.scale.y = h;
      tap.fluid.position.y = 0.53 + (1.7 * h) / 2;
    }
    for (const d of this.doors) {
      const down = world.grid.open.has(d.ch) ? -2.95 : 0;
      d.mesh.position.y += (down - d.mesh.position.y) * Math.min(1, dt * 3);
      d.mesh.visible = d.mesh.position.y > -2.9;
    }
    world.valves.forEach((v, i) => {
      if (this.valveWheels[i]) this.valveWheels[i].rotation.z += v.cd > 9 ? dt * 9 : 0;
    });
    if (world.story.ending) this.greatWheel.rotation.z += dt * 0.9;
    if (world.ledger.drainClosed) this.drainWheel.rotation.z = Math.min(Math.PI * 2, this.drainWheel.rotation.z + dt * 2.4);
    for (const p of this.pages) {
      const near = world.grid.markers.find((m) => m.ch === 'p' && m.x === p.x && m.z === p.z)!;
      p.mesh.visible = !world.story.pages.includes(pageIdAt(near.tx, near.tz));
      p.mesh.position.y = 0.08 + Math.sin(time * 2 + p.id) * 0.04;
    }
    if (this.tag) this.tag.visible = !world.story.flags.patrol_tag;

    // Six breaths an hour is the lore; this is faster so that players can see it.
    const breath = 0.72 + 0.28 * Math.sin(time * (world.ledger.drainClosed ? 1.6 : 0.6));
    (this.chasm.material as THREE.MeshBasicMaterial).opacity = breath;
    [this.chasm, ...this.mists].forEach((m, i) => {
      const map = (m.material as THREE.MeshBasicMaterial).map!;
      map.offset.set(time * 0.006 * (i + 1) * (i % 2 ? -1 : 1), time * 0.004 * (i + 1));
    });
    this.eyeOpen += ((world.ledger.drainClosed ? 1 : 0) - this.eyeOpen) * Math.min(1, dt * 0.5);
    (this.eye.material as THREE.MeshBasicMaterial).opacity = this.eyeOpen * 0.95;
    this.eye.scale.y = 0.04 + this.eyeOpen * 0.96;
  }

  dispose() {
    this.group.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
      const m = o as THREE.Mesh;
      // Every sprite shares one built-in geometry, so only meshes own theirs.
      if (o instanceof THREE.Mesh) m.geometry.dispose();
      for (const mat of [m.material].flat()) {
        if (!mat) continue;
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
        mat.dispose();
      }
    });
  }

  lightPower(l: LightSource): number {
    return l.area === 'works' || l.area === 'deep' ? 1 : 0.2 + 0.8 * this.power[l.area];
  }
}

/** Which ledger page lies at a tile: they are one per zone, matching the simulation. */
function pageIdAt(tx: number, tz: number): string {
  if (tz < 10) return 'notebook';
  if (tz >= 29) return 'rule';
  return tx <= 15 ? 'chalk' : 'minute';
}
