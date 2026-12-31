// Procedural characters. Every model faces +x and is posed from simulation state each frame.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PULL, REEL, SWING, type Enemy, type World } from '../sim/world.ts';
import { charge } from '../sim/ledger.ts';

type Geo = THREE.BufferGeometry;

function paint(g: Geo, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): Geo {
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) data.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(data, 3));
  return g;
}

const Box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const Cyl = (r0: number, r1: number, h: number, s = 10) => new THREE.CylinderGeometry(r0, r1, h, s);
const Ball = (r: number, s = 12) => new THREE.SphereGeometry(r, s, Math.max(6, s - 4));
const Dome = (r: number) => new THREE.SphereGeometry(r, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
const Ring = (R: number, r: number, arc = Math.PI * 2) => new THREE.TorusGeometry(R, r, 6, 16, arc);

const skin = 0xd9a07a;

interface Rig {
  root: THREE.Group;
  body: THREE.Group;
  mat: THREE.MeshStandardMaterial;
  glows: THREE.MeshBasicMaterial[];
}

function rig(): Rig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0.18 });
  return { root, body, mat, glows: [] };
}

function solid(r: Rig, parent: THREE.Object3D, parts: Geo[]): THREE.Mesh {
  const mesh = new THREE.Mesh(mergeGeometries(parts)!, r.mat);
  mesh.castShadow = true;
  parent.add(mesh);
  for (const p of parts) p.dispose();
  return mesh;
}

function pivot(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

function glow(r: Rig, parent: THREE.Object3D, geo: Geo, color: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.MeshBasicMaterial({ color });
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  r.glows.push(m);
  return mesh;
}

type Tint = [r: number, g: number, b: number];
const HIT: Tint = [1, 0.55, 0.3], PAIN: Tint = [1, 0.22, 0.16], WARN: Tint = [1, 0.28, 0.16];

/** A brief glow over the whole model. Kept low so the shape stays readable under bloom. */
function flash(r: Rig, amount: number, tint: Tint = HIT) {
  r.mat.emissive.setRGB(tint[0] * amount, tint[1] * amount, tint[2] * amount);
}

const blob = (() => {
  let geo: THREE.CircleGeometry | null = null;
  let mat: THREE.MeshBasicMaterial | null = null;
  return (radius: number) => {
    geo ??= new THREE.CircleGeometry(1, 20);
    mat ??= new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false });
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.025;
    m.scale.setScalar(radius);
    return m;
  };
})();

// ------------------------------------------------------------------ player

export class PlayerView {
  readonly r = rig();
  private legs: THREE.Group[] = [];
  private armR: THREE.Group;
  private armL: THREE.Group;
  private scarf: THREE.Group;
  private core: THREE.MeshBasicMaterial;
  private halo: THREE.Sprite;
  private gait = 0;

  constructor(glowTex: THREE.Texture) {
    const { r } = this;
    const coat = 0x2f5a6e, trim = 0xc9a25a, leather = 0x4a3426;
    r.root.add(blob(0.55));
    solid(r, r.body, [
      paint(Cyl(0.27, 0.47, 0.8, 12), coat, 0, 0.93, 0),
      paint(Cyl(0.3, 0.31, 0.12, 12), leather, 0, 0.98, 0),
      paint(Box(0.1, 0.1, 0.14), trim, 0.3, 0.98, 0),
      paint(Ring(0.45, 0.035), trim, 0, 0.55, 0, Math.PI / 2),
      paint(Ball(0.24), skin, 0.02, 1.62, 0),
      paint(Dome(0.27), 0x6b2e22, -0.02, 1.64, 0),
      paint(Ball(0.13), 0x6b2e22, -0.27, 1.6, 0),
      paint(Box(0.05, 0.05, 0.3), 0x222222, 0.23, 1.68, 0),
      paint(Cyl(0.17, 0.17, 0.55, 10), 0x8a6a3c, -0.34, 1.1, 0),
      paint(Cyl(0.19, 0.19, 0.08, 10), trim, -0.34, 1.4, 0),
      paint(Cyl(0.19, 0.19, 0.08, 10), trim, -0.34, 0.82, 0),
      paint(Ball(0.16), coat, 0, 1.27, 0.33),
      paint(Ball(0.21), trim, 0, 1.3, -0.35),
      paint(Ring(0.2, 0.09), 0xc04a3a, 0, 1.42, 0, Math.PI / 2),
    ]);
    for (const z of [-0.17, 0.17]) {
      const hip = pivot(r.body, 0, 0.62, z);
      solid(r, hip, [paint(Cyl(0.11, 0.1, 0.5, 8), 0x2a2833, 0, -0.25, 0), paint(Box(0.3, 0.16, 0.2), leather, 0.06, -0.54, 0)]);
      this.legs.push(hip);
    }
    this.scarf = pivot(r.body, -0.18, 1.42, 0.08);
    solid(r, this.scarf, [paint(Box(0.6, 0.14, 0.05), 0xc04a3a, -0.3, 0, 0)]);

    this.armR = pivot(r.body, 0, 1.25, 0.38);
    solid(r, this.armR, [
      paint(Cyl(0.08, 0.075, 0.46, 8), coat, 0.18, -0.12, 0, 0, 0, Math.PI / 2 - 0.5),
      paint(Ball(0.09), skin, 0.4, -0.24, 0),
      paint(Cyl(0.04, 0.04, 1.35, 6), 0x3b3a44, 0.85, -0.22, 0, 0, 0, Math.PI / 2),
      paint(Ring(0.2, 0.05, Math.PI * 1.35), trim, 1.55, -0.02, 0, 0, 0, -1.9),
      paint(Ring(0.11, 0.025), trim, 0.55, -0.22, 0, 0, Math.PI / 2, 0),
    ]);
    this.armL = pivot(r.body, 0, 1.25, -0.4);
    solid(r, this.armL, [
      paint(Cyl(0.09, 0.08, 0.4, 8), coat, 0.05, -0.2, 0, 0, 0, 0.35),
      paint(Cyl(0.19, 0.14, 0.46, 10), trim, 0.22, -0.44, 0, 0, 0, 1.0),
      paint(Box(0.24, 0.2, 0.24), 0x8a6a3c, 0.44, -0.58, 0),
      paint(Cyl(0.03, 0.03, 0.34, 6), 0x777784, 0.2, -0.3, -0.14, 0, 0, 1.0),
    ]);
    this.core = glow(r, this.armL, Ball(0.1, 10), 0x6ff2ff, 0.26, -0.42, -0.17).material as THREE.MeshBasicMaterial;
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x6ff2ff, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.halo.position.set(0.3, -0.45, -0.18);
    this.armL.add(this.halo);
  }

  /** Colour of the charge in the gauntlet: it shows whose heat you are carrying. */
  static chargeColor(world: World, out = new THREE.Color()): THREE.Color {
    const h = world.ledger.held;
    const total = charge(world.ledger);
    if (total < 1) return out.setRGB(0.12, 0.16, 0.2);
    const a = new THREE.Color(0xffb84d), b = new THREE.Color(0xff5d6c), c = new THREE.Color(0x6ff2ff);
    return out.setRGB(
      (a.r * h.lantern + b.r * h.underbank + c.r * h.clean) / total,
      (a.g * h.lantern + b.g * h.underbank + c.g * h.clean) / total,
      (a.b * h.lantern + b.b * h.underbank + c.b * h.clean) / total,
    );
  }

  update(world: World, time: number, dt: number) {
    const p = world.player;
    const root = this.r.root;
    root.position.set(p.x, 0, p.z);
    root.rotation.y = -p.facing;
    this.gait += dt * 11 * p.moving;
    const step = Math.sin(this.gait) * p.moving;
    this.legs[0].rotation.z = step * 0.75;
    this.legs[1].rotation.z = -step * 0.75;
    const body = this.r.body;
    body.position.y = Math.abs(step) * 0.07 + Math.sin(time * 2.2) * 0.012;
    body.rotation.set(0, 0, p.dash ? -0.5 : -0.08 * p.moving);
    body.scale.set(p.dash ? 1.25 : 1, p.dash ? 0.82 : 1, p.dash ? 0.9 : 1);
    this.scarf.rotation.set(0, Math.sin(time * 7) * 0.22 * (0.3 + p.moving), -0.5 + p.moving * 0.45);

    this.armR.position.x = 0;
    this.armR.rotation.set(0, -0.35, 0.05 - step * 0.2);
    this.armL.rotation.set(0, 0, step * 0.35);
    if (p.swing) {
      const [wind, rec] = SWING[p.swing.step];
      const s = p.swing.t < wind ? 0 : Math.min(1, (p.swing.t - wind) / (rec * 0.45));
      const ease = 1 - (1 - s) ** 3;
      const w = Math.min(1, p.swing.t / wind);
      if (p.swing.step === PULL.step) {
        // Thrust out, catch, and haul back.
        this.armR.position.x = s > 0 ? 0.55 - ease * 0.85 : -0.3 + w * 0.85;
        this.armR.rotation.set(0, 0, s > 0 ? ease * 0.9 : 0.1);
        this.armL.rotation.set(0, 0, s > 0 ? -0.7 * ease : 0.3);
        body.rotation.z = s > 0 ? -0.45 + ease * 0.75 : -0.45 * w;
      } else if (p.swing.step === 2) {
        this.armR.rotation.set(0, -0.1, s > 0 ? 1.9 - ease * 2.4 : w * 1.9);
        body.rotation.z = s > 0 ? -0.3 * ease : 0.15 * w;
      } else {
        const dir = p.swing.step === 0 ? 1 : -1;
        this.armR.rotation.set(0, s > 0 ? dir * (-1.7 + ease * 3.4) : dir * -1.7 * w, 0.2);
        body.rotation.y = s > 0 ? dir * (-0.5 + ease) : dir * -0.5 * w;
      }
    }
    if (p.cast) this.armL.rotation.set(0, -0.35, 1.45);
    if (p.siphoning) this.armL.rotation.set(0, 0, 1.2 + Math.sin(time * 30) * 0.05);
    if (p.finisher > 0) {
      // Reach in with the gauntlet and tear the core loose.
      const t = 1 - p.finisher / 0.4;
      const reach = t < 0.35 ? t / 0.35 : 1 - (t - 0.35) / 0.65;
      root.rotation.y = -p.finishA;
      this.armL.rotation.set(0, -0.4, 0.3 + reach * 1.3);
      body.rotation.z = t < 0.35 ? -0.4 * reach : -0.4 + (t - 0.35) * 0.9;
    }
    if (p.clang > 0) {
      const k = p.clang / 0.18;
      this.armR.position.x -= 0.3 * k;
      body.rotation.z += 0.18 * k;
    }
    if (p.flash > 0) {
      const k = p.flash / 0.25;
      const from = p.hurtA - p.facing;
      body.rotation.z -= Math.cos(from) * 0.34 * k;
      body.rotation.x += Math.sin(from) * 0.34 * k;
    }

    PlayerView.chargeColor(world, this.core.color);
    const level = charge(world.ledger) / world.capacity();
    (this.halo.material as THREE.SpriteMaterial).color.copy(this.core.color);
    this.halo.scale.setScalar(0.25 + level * 0.9 + (p.siphoning ? 0.5 : 0) + (p.cast ? 0.8 : 0));
    flash(this.r, p.flash > 0 ? p.flash * 2 : 0, PAIN);
    root.visible = !(p.iframes > 0 && !p.dash && p.flash <= 0 && Math.floor(time * 22) % 2 === 0 && p.sinceHurt < 0.5);
  }
}

// ------------------------------------------------------------------ people

export interface Look {
  coat: number; trim: number; hair: number; skin?: number; height?: number;
  hat?: 'cap' | 'hood' | 'top' | 'shawl' | 'bare'; apron?: number; goggles?: boolean;
}

export const LOOKS: Record<string, Look> = {
  C: { coat: 0x1f2a5c, trim: 0xe0b85c, hair: 0xd8d8e0, height: 1.08, hat: 'top' },
  T: { coat: 0x8a3f2a, trim: 0x3a2a20, hair: 0x2a1c14, skin: 0xa9714f, height: 1.02, hat: 'cap' },
  F: { coat: 0x3f4a3a, trim: 0xb08a4a, hair: 0x9a9aa4, height: 0.95, hat: 'bare', apron: 0x5a3a22, goggles: true },
  M: { coat: 0x6a3a5e, trim: 0xd9c7a0, hair: 0x4a2a18, skin: 0xc08560, height: 0.96, hat: 'shawl' },
  W: { coat: 0x28356a, trim: 0xc9a25a, hair: 0x1c1410, height: 1.04, hat: 'bare' },
  I: { coat: 0x565562, trim: 0x8f86ff, hair: 0x333333, height: 1.05, hat: 'hood' },
};

export class PersonView {
  readonly r = rig();
  private head: THREE.Group;
  private phase = Math.random() * 6;

  constructor(look: Look) {
    const { r } = this;
    const s = look.skin ?? skin;
    r.root.add(blob(0.52));
    const parts = [
      paint(Cyl(0.27, 0.46, 1.1, 12), look.coat, 0, 0.66, 0),
      paint(Cyl(0.3, 0.3, 0.1, 12), look.trim, 0, 0.98, 0),
      paint(Ring(0.45, 0.03), look.trim, 0, 0.13, 0, Math.PI / 2),
      paint(Ball(0.15), look.coat, 0, 1.2, 0.33),
      paint(Ball(0.15), look.coat, 0, 1.2, -0.33),
      paint(Cyl(0.075, 0.065, 0.58, 8), look.coat, 0.04, 0.93, 0.4, -0.12, 0, 0.1),
      paint(Cyl(0.075, 0.065, 0.58, 8), look.coat, 0.04, 0.93, -0.4, 0.12, 0, 0.1),
      paint(Ball(0.08), s, 0.08, 0.62, 0.43),
      paint(Ball(0.08), s, 0.08, 0.62, -0.43),
    ];
    if (look.apron !== undefined) parts.push(paint(Box(0.06, 0.75, 0.46), look.apron, 0.34, 0.72, 0));
    if (look.hat === 'top') parts.push(paint(Box(0.05, 0.8, 0.12), look.trim, 0.33, 0.95, 0.04, 0.5));
    solid(r, r.body, parts);

    this.head = pivot(r.body, 0, 1.46, 0);
    const head = [paint(Ball(0.22), s, 0, 0, 0), paint(Dome(0.24), look.hair, -0.02, 0.03, 0)];
    if (look.hat === 'top') head.push(paint(Cyl(0.18, 0.2, 0.36, 12), 0x14182c, 0, 0.38, 0), paint(Cyl(0.34, 0.34, 0.05, 14), 0x14182c, 0, 0.2, 0), paint(Ring(0.2, 0.02), look.trim, 0, 0.25, 0, Math.PI / 2));
    if (look.hat === 'cap') head.push(paint(Dome(0.27), 0x40302a, 0, 0.08, 0), paint(Box(0.2, 0.05, 0.28), 0x40302a, 0.24, 0.1, 0));
    if (look.hat === 'hood') head.push(paint(new THREE.ConeGeometry(0.36, 0.6, 12, 1, true), look.coat, -0.07, 0.17, 0, 0, 0, 0.25));
    if (look.hat === 'shawl') head.push(paint(Dome(0.29), look.trim, -0.04, 0.02, 0), paint(Cyl(0.28, 0.38, 0.3, 12), look.trim, -0.04, -0.2, 0));
    if (look.hat === 'bare') head.push(paint(Ball(0.14), look.hair, -0.2, -0.02, 0));
    if (look.goggles) head.push(paint(Ring(0.06, 0.02), look.trim, 0.21, 0.08, 0.08, 0, Math.PI / 2), paint(Ring(0.06, 0.02), look.trim, 0.21, 0.08, -0.08, 0, Math.PI / 2));
    solid(r, this.head, head);
    r.root.scale.setScalar(look.height ?? 1);
  }

  update(x: number, z: number, px: number, pz: number, time: number) {
    this.r.root.position.set(x, 0, z);
    const d = Math.hypot(px - x, pz - z);
    const want = d < 7 ? -Math.atan2(pz - z, px - x) : -Math.PI / 2;
    const cur = this.r.root.rotation.y;
    this.r.root.rotation.y = cur + Math.atan2(Math.sin(want - cur), Math.cos(want - cur)) * 0.08;
    this.r.body.position.y = Math.sin(time * 1.8 + this.phase) * 0.018;
    this.head.rotation.y = Math.sin(time * 0.7 + this.phase) * 0.18;
  }
}

// ------------------------------------------------------------------ enemies

export abstract class EnemyView {
  readonly r = rig();
  protected gait = 0;
  /** Seconds a body stays before it starts to fade, and how long the fade takes. */
  protected linger = 2.2;
  protected fadeFor = 0.7;
  private glint: THREE.Sprite | null = null;
  private faded = false;
  private fall: { x: number; z: number; facing: number } | null = null;
  abstract pose(e: Enemy, time: number, dt: number): void;

  addGlint(map: THREE.Texture, height: number) {
    this.glint = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.glint.position.y = height;
    this.glint.renderOrder = 7;
    this.glint.visible = false;
    this.r.root.add(this.glint);
  }

  update(e: Enemy, time: number, dt: number) {
    this.r.root.position.set(e.x, 0, e.z);
    this.r.root.rotation.y = -e.facing;
    this.gait += dt * 12 * e.moving;
    const body = this.r.body;
    body.position.set(0, 0, 0);
    body.rotation.set(0, 0, 0);
    body.scale.setScalar(1);
    this.pose(e, time, dt);
    const reeling = e.state === 'stagger' || e.state === 'stun';
    if (reeling) {
      body.rotation.z = 0.22 + Math.sin(time * 9) * 0.06;
      body.rotation.x = Math.sin(time * 6) * 0.1;
    }
    if (e.reel > 0) {
      // Rock away from the blow and squash, sharpest on the first frame.
      const k = (e.reel / REEL) ** 2;
      const from = e.hurtA - e.facing;
      const boss = e.kind === 'stoker';
      const tilt = (boss ? 0.06 : e.heavy ? 0.55 : 0.3) * k;
      const squash = (boss ? 0.03 : 0.15) * k;
      body.rotation.z -= Math.cos(from) * tilt;
      body.rotation.x += Math.sin(from) * tilt;
      body.scale.set(body.scale.x * (1 + squash * 0.6), body.scale.y * (1 - squash), body.scale.z * (1 + squash * 0.6));
    }
    // The aim locks at 65% of the wind-up. The glint marks that moment: move now.
    const age = e.state === 'windup' ? e.t - e.dur * 0.65 : -1;
    if (this.glint) {
      const size = age < 0 ? 0 : age < 0.08 ? age / 0.08 : Math.max(0, 1 - (age - 0.08) / 0.22);
      this.glint.visible = size > 0;
      this.glint.scale.setScalar((e.kind === 'stoker' ? 2.6 : 1.25) * (0.35 + size));
      (this.glint.material as THREE.SpriteMaterial).rotation = age * 4;
    }
    const blink = e.state === 'windup' && e.t > e.dur * 0.65 && Math.floor(e.t * 16) % 2 === 0;
    if (e.flash > 0) flash(this.r, e.flash * 1.1);
    else flash(this.r, blink ? 0.16 : 0, WARN);
  }

  /** Play out a death, `t` seconds after the blow. Returns false once the body can be removed. */
  die(t: number, blow: number): boolean {
    const root = this.r.root;
    this.fall ??= { x: root.position.x, z: root.position.z, facing: -root.rotation.y };
    if (this.glint) this.glint.visible = false;
    const slide = this.slide * (1 - (1 - Math.min(1, t / 0.3)) ** 2);
    root.position.set(this.fall.x + Math.cos(blow) * slide, 0, this.fall.z + Math.sin(blow) * slide);
    this.collapse(t, blow - this.fall.facing);
    flash(this.r, t < 0.1 ? 0.35 : 0);
    const gone = (t - this.linger) / this.fadeFor;
    if (gone > 0) this.fade(1 - Math.min(1, gone));
    return gone < 1;
  }

  protected slide = 0.6;

  /** People topple away from the blow and lie where they fall. */
  protected collapse(t: number, from: number) {
    const k = Math.min(1, t / 0.4);
    const ease = k * k;
    this.r.body.rotation.set(Math.sin(from) * 1.5 * ease, 0, -Math.cos(from) * 1.5 * ease);
    this.r.body.position.set(0, Math.sin(k * Math.PI) * 0.25 + ease * 0.22, 0);
    this.r.body.scale.setScalar(1);
  }

  private fade(opacity: number) {
    this.r.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh || o instanceof THREE.Sprite)) return;
      // The ground blob shares one material between all characters, so shrink it instead.
      if (o instanceof THREE.Mesh && o.geometry.type === 'CircleGeometry') return void o.scale.setScalar(0.6 * opacity);
      const m = o.material as THREE.Material;
      if (!this.faded) {
        m.transparent = true;
        m.needsUpdate = true;
      }
      m.opacity = opacity;
    });
    this.faded = true;
  }
}

class TenderView extends EnemyView {
  private legs: THREE.Group[] = [];
  private claws: THREE.Group[] = [];
  private core: THREE.Mesh;
  private halo: THREE.Sprite;
  private lit: THREE.Color[] | null = null;
  protected linger = 1.2;

  constructor(glowTex: THREE.Texture) {
    super();
    const { r } = this;
    const iron = 0x6a6675, brass = 0xb78c4c;
    r.root.add(blob(0.75));
    const hull = Ball(0.5, 14);
    hull.scale(1.05, 0.72, 1);
    solid(r, r.body, [
      paint(hull, iron, 0, 0.72, 0),
      paint(Ring(0.52, 0.055), brass, 0, 0.72, 0, Math.PI / 2),
      paint(Cyl(0.14, 0.18, 0.3, 8), brass, -0.18, 1.12, 0),
      paint(Cyl(0.2, 0.2, 0.06, 10), iron, -0.18, 1.3, 0),
      paint(Ring(0.2, 0.05), brass, 0.45, 0.7, 0, 0, Math.PI / 2),
    ]);
    this.core = glow(r, r.body, Ball(0.16, 10), 0x6ff2ff, 0.46, 0.7, 0);
    glow(r, r.body, Ball(0.055, 8), 0xff4030, 0.4, 0.98, 0.14);
    glow(r, r.body, Ball(0.055, 8), 0xff4030, 0.4, 0.98, -0.14);
    for (const [x, z] of [[0.3, 0.42], [-0.34, 0.42], [0.3, -0.42], [-0.34, -0.42]]) {
      const hip = pivot(r.body, x, 0.66, z);
      const out = Math.sign(z);
      solid(r, hip, [
        paint(Cyl(0.06, 0.07, 0.46, 6), iron, 0, 0.02, out * 0.18, out * 1.15),
        paint(Cyl(0.05, 0.03, 0.66, 6), brass, 0, -0.28, out * 0.45, out * -0.2),
        paint(Ball(0.085, 8), brass, 0, 0.08, out * 0.38),
      ]);
      this.legs.push(hip);
    }
    for (const z of [0.3, -0.3]) {
      const a = pivot(r.body, 0.4, 0.58, z);
      solid(r, a, [paint(Cyl(0.05, 0.05, 0.4, 6), iron, 0.18, 0, 0, 0, 0, Math.PI / 2), paint(Ring(0.14, 0.045, Math.PI * 1.3), brass, 0.48, 0, 0, Math.PI / 2, 0, -2.0)]);
      this.claws.push(a);
    }
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x6ff2ff, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.halo.position.set(0.55, 0.7, 0);
    r.body.add(this.halo);
  }

  pose(e: Enemy, time: number) {
    this.legs.forEach((l, i) => {
      l.rotation.y = Math.sin(this.gait + (i % 3 === 0 ? 0 : Math.PI)) * 0.4 * e.moving;
      l.position.y = 0.66 + Math.max(0, Math.sin(this.gait + (i % 3 === 0 ? 0 : Math.PI))) * 0.12 * e.moving;
    });
    const k = e.state === 'windup' ? e.t / e.dur : 0;
    this.r.body.position.y = -k * 0.26 + Math.sin(time * 5 + e.id) * 0.025;
    this.r.body.position.x = e.state === 'windup' ? Math.sin(time * 60) * 0.035 * k : 0;
    if (e.state === 'strike') {
      this.r.body.scale.set(1.3, 0.85, 0.9);
      this.r.body.position.y = 0.2;
    }
    this.claws.forEach((c, i) => (c.rotation.y = (i ? 1 : -1) * (0.15 + k * 0.7 + (e.state === 'strike' ? -0.5 : 0))));
    const reeling = e.state === 'stagger' || e.state === 'stun';
    const pulse = reeling ? 1.6 + Math.sin(time * 14) * 0.5 : 0.8 + k * 0.9;
    this.core.scale.setScalar(reeling ? 1.35 : 1 + k * 0.4);
    this.halo.scale.setScalar(pulse);
  }

  protected collapse(t: number, from: number) {
    const k = Math.min(1, t / 0.24);
    const bounce = k < 1 ? 0 : Math.max(0, Math.sin(Math.min(1, (t - 0.24) / 0.2) * Math.PI)) * 0.1;
    this.r.body.position.set(0, -0.42 * k * k + bounce, 0);
    this.r.body.rotation.set(Math.sin(from) * 0.35 * k, 0, -Math.cos(from) * 0.35 * k);
    this.r.body.scale.setScalar(1);
    this.legs.forEach((l, i) => (l.rotation.x = (i < 2 ? 1 : -1) * 1.05 * k));
    this.core.scale.setScalar(Math.max(0.01, 1 - t * 1.6));
    this.halo.scale.setScalar(Math.max(0, 1.6 - t * 5));
    const lit = (this.lit ??= this.r.glows.map((m) => m.color.clone()));
    this.r.glows.forEach((m, i) => m.color.copy(lit[i]).multiplyScalar(Math.max(0.05, 1 - Math.max(0, t - 0.3) * 1.6)));
  }
}

class WardenView extends EnemyView {
  private legs: THREE.Group[] = [];
  private shield: THREE.Group;
  private baton: THREE.Group;

  constructor() {
    super();
    const { r } = this;
    const coat = 0x25336b, gold = 0xc9a25a, iron = 0x6f7285;
    r.root.add(blob(0.68));
    solid(r, r.body, [
      paint(Cyl(0.34, 0.5, 0.95, 12), coat, 0, 1.02, 0),
      paint(Cyl(0.37, 0.37, 0.12, 12), 0x2b1f16, 0, 1.05, 0),
      paint(Box(0.3, 0.42, 0.56), iron, 0.14, 1.36, 0),
      paint(Ball(0.22), gold, 0, 1.52, 0.4),
      paint(Ball(0.22), gold, 0, 1.52, -0.4),
      paint(Ball(0.23), skin, 0, 1.82, 0),
      paint(Dome(0.29), iron, 0, 1.84, 0),
      paint(Cyl(0.34, 0.34, 0.05, 14), iron, 0, 1.85, 0),
      paint(Box(0.08, 0.22, 0.05), gold, 0.02, 2.14, 0),
    ]);
    for (const z of [-0.2, 0.2]) {
      const hip = pivot(r.body, 0, 0.62, z);
      solid(r, hip, [paint(Cyl(0.13, 0.11, 0.55, 8), 0x1d1b28, 0, -0.25, 0), paint(Box(0.34, 0.18, 0.22), 0x2b1f16, 0.07, -0.53, 0)]);
      this.legs.push(hip);
    }
    this.shield = pivot(r.body, 0.56, 1.02, -0.16);
    solid(r, this.shield, [
      paint(Box(0.11, 1.35, 0.86), iron, 0, 0, 0),
      paint(Box(0.13, 1.4, 0.08), gold, 0, 0, 0.44),
      paint(Box(0.13, 1.4, 0.08), gold, 0, 0, -0.44),
      paint(Box(0.13, 0.08, 0.9), gold, 0, 0.68, 0),
      paint(Cyl(0.19, 0.19, 0.07, 6), gold, 0.08, 0.12, 0, 0, 0, Math.PI / 2),
    ]);
    this.baton = pivot(r.body, 0.02, 1.42, 0.5);
    solid(r, this.baton, [paint(Cyl(0.085, 0.075, 0.5, 8), coat, 0.22, -0.12, 0, 0, 0, Math.PI / 2 - 0.45), paint(Cyl(0.05, 0.06, 0.95, 8), 0x33303c, 0.86, -0.22, 0, 0, 0, Math.PI / 2)]);
    glow(r, this.baton, Ball(0.1, 8), 0x9fd8ff, 1.36, -0.22, 0);
  }

  pose(e: Enemy) {
    const step = Math.sin(this.gait * 0.8) * e.moving;
    this.legs[0].rotation.z = step * 0.55;
    this.legs[1].rotation.z = -step * 0.55;
    const k = e.state === 'windup' ? e.t / e.dur : 0;
    this.baton.rotation.set(0, -0.3, k * 2.1);
    if (e.state === 'strike' || e.state === 'recover') this.baton.rotation.set(0, 0.6, e.state === 'strike' ? -0.3 : -0.2);
    const open = e.shieldDown > 0 || e.state === 'stagger' || e.state === 'stun';
    const jolt = e.block / 0.2;
    this.shield.position.set((open ? 0.15 : 0.56) - jolt * 0.22, open ? 0.55 : 1.02, open ? -0.75 : -0.16);
    this.shield.rotation.set(open ? -0.7 : 0, open ? 1.0 : 0, Math.sin(jolt * 14) * jolt * 0.16);
  }
}

class SapperView extends EnemyView {
  private legs: THREE.Group[] = [];
  private arm: THREE.Group;
  private flask: THREE.Mesh;

  constructor() {
    super();
    const { r } = this;
    const cloak = 0x5b4a32, dark = 0x2a2520;
    r.root.add(blob(0.55));
    solid(r, r.body, [
      paint(Cyl(0.24, 0.45, 0.85, 10), cloak, 0, 0.85, 0),
      paint(Ball(0.21), skin, 0.1, 1.38, 0),
      paint(new THREE.ConeGeometry(0.34, 0.55, 10, 1, true), cloak, 0.02, 1.56, 0, 0, 0, 0.3),
      paint(Box(0.28, 0.34, 0.42), dark, -0.3, 0.95, 0),
      paint(Ring(0.34, 0.04), 0x8a6a3c, 0, 1.0, 0, Math.PI / 2),
    ]);
    glow(r, r.body, Ball(0.045, 6), 0x9dff7a, 0.3, 1.41, 0.08);
    glow(r, r.body, Ball(0.045, 6), 0x9dff7a, 0.3, 1.41, -0.08);
    for (const z of [-0.14, 0.14]) glow(r, r.body, Cyl(0.055, 0.07, 0.18, 6), 0xff9a3a, -0.3, 1.2, z);
    for (const z of [-0.15, 0.15]) {
      const hip = pivot(r.body, 0, 0.5, z);
      solid(r, hip, [paint(Cyl(0.09, 0.08, 0.45, 8), dark, 0, -0.2, 0), paint(Box(0.26, 0.12, 0.17), 0x18140f, 0.05, -0.44, 0)]);
      this.legs.push(hip);
    }
    this.arm = pivot(r.body, 0, 1.14, 0.34);
    solid(r, this.arm, [paint(Cyl(0.07, 0.06, 0.55, 8), cloak, 0.22, -0.1, 0, 0, 0, Math.PI / 2 - 0.4), paint(Ball(0.075, 8), skin, 0.48, -0.2, 0)]);
    this.flask = glow(r, this.arm, Ball(0.13, 8), 0xff8a2a, 0.56, -0.16, 0);
  }

  pose(e: Enemy) {
    const step = Math.sin(this.gait) * e.moving;
    this.legs[0].rotation.z = step * 0.7;
    this.legs[1].rotation.z = -step * 0.7;
    const k = e.state === 'windup' ? e.t / e.dur : 0;
    this.arm.rotation.z = k * 2.6 - (e.state === 'strike' ? 0.4 : 0);
    this.r.body.rotation.z = -0.15 + k * 0.3;
    this.flask.visible = e.state === 'windup' || e.cd < 0.4;
  }
}

class StokerView extends EnemyView {
  private legs: THREE.Group[] = [];
  private arms: THREE.Group[] = [];
  private maw: THREE.MeshBasicMaterial;
  private halo: THREE.Sprite;
  protected linger = 5;
  protected fadeFor = 1.5;
  protected slide = 0;

  constructor(glowTex: THREE.Texture) {
    super();
    const { r } = this;
    const iron = 0x4d4a58, copper = 0xa8603a, brass = 0xc69a52;
    r.root.add(blob(1.9));
    r.root.userData.vents = true;
    const parts = [
      paint(Cyl(1.15, 1.3, 1.9, 18), iron, 0, 2.15, 0),
      paint(Dome(1.15), iron, 0, 3.1, 0),
      paint(Ring(1.26, 0.09), copper, 0, 1.5, 0, Math.PI / 2),
      paint(Ring(1.2, 0.09), copper, 0, 2.95, 0, Math.PI / 2),
      paint(Cyl(0.24, 0.3, 1.1, 10), iron, -0.6, 4.1, 0.45),
      paint(Cyl(0.2, 0.26, 0.8, 10), iron, -0.7, 3.95, -0.45),
      paint(Ring(0.26, 0.06), copper, -0.6, 4.65, 0.45, Math.PI / 2),
      paint(Box(0.3, 0.9, 1.3), brass, 1.14, 1.95, 0),
      paint(Cyl(0.3, 0.3, 0.14, 12), brass, 1.14, 2.85, 0, 0, 0, Math.PI / 2),
      paint(Box(0.9, 0.5, 1.5), iron, 0, 1.05, 0),
    ];
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      parts.push(paint(Ball(0.06, 6), brass, Math.cos(a) * 1.24, 1.72, Math.sin(a) * 1.24));
    }
    solid(r, r.body, parts);
    this.maw = glow(r, r.body, Box(0.06, 0.66, 1.05), 0xff7a20, 1.3, 1.95, 0).material as THREE.MeshBasicMaterial;
    solid(r, r.body, [-0.32, 0, 0.32].map((z) => paint(Box(0.08, 0.72, 0.08), 0x1c1a22, 1.35, 1.95, z)));
    glow(r, r.body, Ball(0.11, 8), 0x9ff4ff, 1.24, 2.86, 0);
    for (const z of [-0.75, 0.75]) {
      const hip = pivot(r.body, 0, 1.1, z);
      solid(r, hip, [paint(Cyl(0.28, 0.24, 0.9, 10), copper, 0, -0.4, 0), paint(Cyl(0.17, 0.17, 0.4, 8), 0x9a9aa8, 0, -0.75, 0), paint(Box(0.9, 0.26, 0.62), iron, 0.12, -0.97, 0)]);
      this.legs.push(hip);
    }
    for (const z of [-1.5, 1.5]) {
      const sh = pivot(r.body, 0, 2.6, z);
      solid(r, sh, [
        paint(Ball(0.42, 12), copper, 0, 0, 0),
        paint(Cyl(0.2, 0.18, 1.1, 10), iron, 0.35, -0.55, 0, 0, 0, 0.6),
        paint(Cyl(0.16, 0.2, 0.9, 10), brass, 1.0, -1.15, 0, 0, 0, 1.15),
        paint(Cyl(0.46, 0.46, 0.85, 12), iron, 1.5, -1.45, 0, Math.PI / 2),
        paint(Ring(0.47, 0.07), copper, 1.5, -1.45, 0.28),
        paint(Ring(0.47, 0.07), copper, 1.5, -1.45, -0.28),
      ]);
      this.arms.push(sh);
    }
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xff7a20, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.halo.position.set(1.6, 1.95, 0);
    r.body.add(this.halo);
  }

  pose(e: Enemy, time: number) {
    const step = Math.sin(this.gait * 0.55) * e.moving;
    this.legs[0].rotation.z = step * 0.4;
    this.legs[1].rotation.z = -step * 0.4;
    this.r.body.position.y = Math.abs(step) * 0.14;
    const k = e.state === 'windup' ? e.t / e.dur : 0;
    let arm = -0.1 + step * 0.2;
    if (e.attack === 'slam') {
      if (e.state === 'windup') arm = k * 2.3;
      if (e.state === 'strike') arm = -0.35;
      if (e.state === 'recover') arm = -0.3;
    }
    if (e.attack === 'charge') {
      if (e.state === 'windup') {
        this.r.body.rotation.z = k * 0.25;
        this.r.body.position.x = Math.sin(time * 55) * 0.07 * k;
      }
      if (e.state === 'strike') this.r.body.rotation.z = -0.38;
    }
    for (const a of this.arms) a.rotation.z = arm;
    const hot = e.phase === 3 ? 0xff3018 : 0xff7a20;
    this.maw.color.setHex(hot);
    (this.halo.material as THREE.SpriteMaterial).color.setHex(hot);
    this.halo.scale.setScalar(1.8 + e.phase * 0.5 + k * 1.4 + Math.sin(time * 12) * 0.12);
  }

  protected collapse(t: number) {
    const k = Math.min(1, t / 1.6) ** 2;
    const shudder = Math.max(0, 1 - t / 1.4);
    this.r.body.position.set(Math.sin(t * 47) * 0.09 * shudder, -0.85 * k, Math.sin(t * 31) * 0.05 * shudder);
    this.r.body.rotation.set(0.24 * k, 0, -0.45 * k);
    this.r.body.scale.setScalar(1);
    this.arms.forEach((a, i) => {
      a.rotation.z = -0.1 - 0.55 * k;
      a.rotation.x = (i ? -0.35 : 0.35) * k;
    });
    this.legs.forEach((l, i) => (l.rotation.x = (i ? -0.7 : 0.7) * k));
    this.maw.color.setRGB(1, 0.2, 0.05).multiplyScalar(Math.max(0.04, 1 - t / 2.2) * (shudder > 0 && Math.sin(t * 26) > 0 ? 1.4 : 1));
    this.halo.scale.setScalar(Math.max(0, 3 - t * 1.8));
  }
}

export function makeEnemyView(kind: Enemy['kind'], glowTex: THREE.Texture, starTex: THREE.Texture): EnemyView {
  const view = kind === 'tender' || kind === 'borer' ? new TenderView(glowTex) : kind === 'warden' ? new WardenView() : kind === 'sapper' ? new SapperView() : new StokerView(glowTex);
  view.addGlint(starTex, { tender: 1.6, warden: 2.5, sapper: 2.05, stoker: 4.6, borer: 1.6, sounder: 4.6 }[kind]);
  return view;
}

export function disposeView(root: THREE.Object3D) {
  root.traverse((o) => {
    if (o instanceof THREE.Sprite) o.material.dispose();
    if (o instanceof THREE.Mesh && o.geometry.type !== 'CircleGeometry') {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  });
}
