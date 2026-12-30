// Particles, attack telegraphs and short-lived effects.
import * as THREE from 'three';
import type { Enemy, World } from '../sim/world.ts';

interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; grow: number; gravity: number; drag: number; r: number; g: number; b: number; a: number }

class Particles {
  private list: P[] = [];
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  readonly points: THREE.Points;
  private geo = new THREE.BufferGeometry();
  readonly scale = { value: 600 };
  private max: number;

  constructor(map: THREE.Texture, max: number, blending: THREE.Blending) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('tint', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('psize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: map }, scale: this.scale },
      vertexShader: `attribute float psize; attribute vec4 tint; varying vec4 vTint; uniform float scale;
        void main(){ vTint = tint; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = psize * scale / -mv.z; }`,
      fragmentShader: `uniform sampler2D map; varying vec4 vTint;
        void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vTint.rgb, vTint.a * t.a); if (gl_FragColor.a < 0.004) discard; }`,
      transparent: true,
      depthWrite: false,
      blending,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
  }

  add(p: P) {
    if (this.list.length < this.max) this.list.push(p);
  }

  update(dt: number) {
    let n = 0;
    for (let i = 0; i < this.list.length; i++) {
      const p = this.list[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      const damp = 1 - p.drag * dt;
      p.vx *= damp;
      p.vz *= damp;
      p.vy = p.vy * damp - p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.size += p.grow * dt;
      this.list[n] = p;
      const k = p.life / p.max;
      this.pos.set([p.x, p.y, p.z], n * 3);
      this.col.set([p.r, p.g, p.b, p.a * Math.min(1, k * 2.2)], n * 4);
      this.size[n] = p.size;
      n++;
    }
    this.list.length = n;
    this.geo.setDrawRange(0, n);
    for (const name of ['position', 'tint', 'psize']) this.geo.attributes[name].needsUpdate = true;
  }

  clear() { this.list.length = 0; }
}

interface Transient { obj: THREE.Object3D; t: number; dur: number; tick: (k: number) => void }

const DANGER = 0xff4326;

function zone(geo: THREE.BufferGeometry, opacity: number): THREE.Mesh {
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: DANGER, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 2;
  return m;
}

/** Ground marking for one enemy's pending attack: an outline plus a fill that grows until impact. */
interface Telegraph { group: THREE.Group; fill: THREE.Mesh; key: string }

function makeTelegraph(attack: Enemy['attack']): Telegraph {
  const group = new THREE.Group();
  let base: THREE.BufferGeometry, fill: THREE.BufferGeometry;
  if (attack === 'lunge' || attack === 'charge') {
    const len = attack === 'lunge' ? 3.8 : 13;
    const wide = attack === 'lunge' ? 1.3 : 3.2;
    base = new THREE.PlaneGeometry(len, wide).translate(len / 2, 0, 0);
    fill = base.clone();
  } else if (attack === 'baton') {
    base = new THREE.CircleGeometry(2.9, 20, -1.2, 2.4);
    fill = base.clone();
  } else {
    const radius = attack === 'slam' ? 4.4 : 2.3;
    base = new THREE.CircleGeometry(radius, 36);
    fill = base.clone();
    const rim = zone(new THREE.RingGeometry(radius - 0.09, radius, 40), 0.85);
    rim.position.y = 0.01;
    group.add(rim);
  }
  const b = zone(base, 0.16);
  const f = zone(fill, 0.34);
  f.position.y = 0.005;
  group.add(b, f);
  return { group, fill: f, key: attack };
}

export class Effects {
  readonly group = new THREE.Group();
  readonly sparks: Particles;
  readonly mist: Particles;
  readonly flashes: { x: number; y: number; z: number; color: number; intensity: number; distance: number; t: number; dur: number }[] = [];
  shake = 0;
  private transients: Transient[] = [];
  private telegraphs = new Map<number, Telegraph>();
  private flaskMeshes: THREE.Mesh[] = [];
  private fireMeshes: THREE.Mesh[] = [];
  private flaskMarks: Telegraph[] = [];
  private snowClock = 0;
  private emitClock = 0;

  constructor(glow: THREE.Texture, puff: THREE.Texture) {
    this.sparks = new Particles(glow, 2400, THREE.AdditiveBlending);
    this.mist = new Particles(puff, 900, THREE.NormalBlending);
    this.group.add(this.sparks.points, this.mist.points);
  }

  reset() {
    this.sparks.clear();
    this.mist.clear();
    for (const t of this.transients) this.group.remove(t.obj);
    this.transients = [];
    for (const t of this.telegraphs.values()) this.group.remove(t.group);
    this.telegraphs.clear();
    this.flashes.length = 0;
    this.shake = 0;
  }

  /** Sparks in every direction, or sprayed along `dir` when a blow has one. */
  burst(x: number, y: number, z: number, color: number, count: number, speed: number, size = 0.16, life = 0.55, gravity = 9, dir?: number) {
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      const a = dir === undefined ? Math.random() * Math.PI * 2 : dir + (Math.random() - 0.5) * 1.5, up = Math.random();
      const v = speed * (0.35 + Math.random() * 0.65);
      const max = life * (0.6 + Math.random() * 0.7);
      this.sparks.add({ x, y, z, vx: Math.cos(a) * v, vy: up * speed * 0.8, vz: Math.sin(a) * v, life: max, max, size: size * (0.7 + Math.random() * 0.8), grow: -size * 0.5, gravity, drag: 2.2, r: c.r, g: c.g, b: c.b, a: 1 });
    }
  }

  puff(x: number, y: number, z: number, gray: number, count: number, size: number, rise: number, spread: number, life = 1.2, alpha = 0.5) {
    for (let i = 0; i < count; i++) {
      const max = life * (0.7 + Math.random() * 0.6);
      const a = Math.random() * Math.PI * 2;
      this.mist.add({ x: x + Math.cos(a) * 0.2, y, z: z + Math.sin(a) * 0.2, vx: Math.cos(a) * spread * Math.random(), vy: rise * (0.6 + Math.random() * 0.8), vz: Math.sin(a) * spread * Math.random(), life: max, max, size, grow: size * 1.3, gravity: 0, drag: 0.7, r: gray * 0.9, g: gray * 0.92, b: gray, a: alpha });
    }
  }

  flashLight(x: number, y: number, z: number, color: number, intensity: number, distance: number, dur: number) {
    this.flashes.push({ x, y, z, color, intensity, distance, t: 0, dur });
  }

  private transient(obj: THREE.Object3D, dur: number, tick: (k: number) => void) {
    this.group.add(obj);
    this.transients.push({ obj, t: 0, dur, tick });
    tick(0);
  }

  slash(x: number, z: number, aim: number, step: number) {
    if (step === 3) return this.thrust(x, z, aim);
    const heavy = step === 2;
    const outer = heavy ? 2.7 : 2.3;
    const color = heavy ? 0xffd27a : 0xbfe9ff;
    const additive = (c: number) => new THREE.MeshBasicMaterial({ color: c, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    // A soft sweep with a hard bright edge, so the reach of the hook is easy to read.
    const sweep = new THREE.Mesh(new THREE.RingGeometry(1.0, outer, 24, 1, -1.25, 2.5), additive(color));
    const edge = new THREE.Mesh(new THREE.RingGeometry(outer - 0.13, outer, 28, 1, -1.25, 2.5), additive(0xffffff));
    sweep.rotation.x = edge.rotation.x = -Math.PI / 2;
    const holder = new THREE.Group();
    holder.add(sweep, edge);
    holder.position.set(x, 1.0, z);
    holder.rotation.y = -aim;
    const dir = step === 1 ? -1 : 1;
    this.transient(holder, 0.2 + (heavy ? 0.08 : 0), (k) => {
      (sweep.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.55;
      (edge.material as THREE.MeshBasicMaterial).opacity = (1 - k) ** 2;
      sweep.rotation.z = edge.rotation.z = dir * (0.7 - k * 1.2);
    });
  }

  /** The hook pull: a straight thrust instead of a sweep. */
  private thrust(x: number, z: number, aim: number) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.34).translate(0.5, 0, 0), mat);
    mesh.rotation.x = -Math.PI / 2;
    const holder = new THREE.Group();
    holder.add(mesh);
    holder.position.set(x, 1.0, z);
    holder.rotation.y = -aim;
    this.transient(holder, 0.3, (k) => {
      mesh.scale.x = 3.1 * Math.min(1, 0.2 + k * 2.6);
      mat.opacity = (1 - k) * 0.8;
    });
  }

  /** The line between the hook and what it caught. */
  chain(x: number, z: number, tx: number, tz: number, counter: boolean) {
    const length = Math.hypot(tx - x, tz - z);
    const mat = new THREE.MeshBasicMaterial({ color: counter ? 0x9ff4ff : 0xffc870, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(length, 0.07, 0.07), mat);
    mesh.position.set((x + tx) / 2, 1.05, (z + tz) / 2);
    mesh.rotation.y = -Math.atan2(tz - z, tx - x);
    this.transient(mesh, 0.22, (k) => {
      mat.opacity = 1 - k;
      mesh.scale.set(1 - k * 0.6, 1, 1);
    });
    this.burst(tx, 1.05, tz, counter ? 0x9ff4ff : 0xffc870, 10, 5, 0.16, 0.35, 6, Math.atan2(z - tz, x - tx));
  }

  beam(x: number, z: number, aim: number, range: number, color: THREE.Color) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(range, 24, -0.52, 1.04), mat);
    mesh.rotation.x = -Math.PI / 2;
    const holder = new THREE.Group();
    holder.add(mesh);
    holder.position.set(x, 0.8, z);
    holder.rotation.y = -aim;
    this.transient(holder, 0.32, (k) => {
      mat.opacity = (1 - k) * 0.55;
      mesh.scale.setScalar(0.35 + 0.65 * Math.min(1, k * 2.5));
    });
    const c = color.getHex();
    for (let i = 0; i < 120; i++) {
      const a = aim + (Math.random() - 0.5) * 0.95, v = 9 + Math.random() * 16;
      const max = 0.2 + Math.random() * 0.3;
      const col = new THREE.Color(c);
      this.sparks.add({ x: x + Math.cos(aim), y: 0.9 + Math.random() * 0.4, z: z + Math.sin(aim), vx: Math.cos(a) * v, vy: (Math.random() - 0.4) * 2, vz: Math.sin(a) * v, life: max, max, size: 0.28, grow: -0.4, gravity: 0, drag: 2.5, r: col.r, g: col.g, b: col.b, a: 1 });
    }
    this.flashLight(x + Math.cos(aim) * 2.5, 1.6, z + Math.sin(aim) * 2.5, c, 40, 11, 0.3);
    this.shake = Math.max(this.shake, 0.18);
  }

  shockwave(x: number, z: number, radius: number, color: number, dur = 0.45) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.78, 1, 40), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.12, z);
    this.transient(mesh, dur, (k) => {
      mesh.scale.setScalar(0.2 + radius * (1 - (1 - k) ** 3));
      mat.opacity = (1 - k) * 0.85;
    });
  }

  update(world: World, time: number, dt: number, focus: THREE.Vector3) {
    this.shake = Math.max(0, this.shake - dt * 1.6);
    for (let i = this.transients.length - 1; i >= 0; i--) {
      const t = this.transients[i];
      t.t += dt;
      if (t.t >= t.dur) {
        this.group.remove(t.obj);
        t.obj.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            o.geometry.dispose();
            (o.material as THREE.Material).dispose();
          }
        });
        this.transients.splice(i, 1);
      } else t.tick(t.t / t.dur);
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      this.flashes[i].t += dt;
      if (this.flashes[i].t >= this.flashes[i].dur) this.flashes.splice(i, 1);
    }

    // Telegraphs mirror the simulation's wind-ups exactly.
    const live = new Set<number>();
    for (const e of world.enemies) {
      if (e.state !== 'windup' || e.attack === 'flask') continue;
      live.add(e.id);
      let t = this.telegraphs.get(e.id);
      if (!t || t.key !== e.attack) {
        if (t) this.group.remove(t.group);
        t = makeTelegraph(e.attack);
        this.telegraphs.set(e.id, t);
        this.group.add(t.group);
      }
      const k = Math.min(1, e.t / e.dur);
      const off = e.attack === 'slam' ? 1.4 : 0;
      t.group.position.set(e.x + Math.cos(e.facing) * off, 0.06, e.z + Math.sin(e.facing) * off);
      t.group.rotation.y = -e.facing;
      if (e.attack === 'lunge' || e.attack === 'charge') t.fill.scale.set(k, 1, 1);
      else t.fill.scale.setScalar(Math.max(0.05, k));
      (t.fill.material as THREE.MeshBasicMaterial).opacity = k > 0.65 ? 0.6 : 0.3;
    }
    for (const [id, t] of this.telegraphs) {
      if (!live.has(id)) {
        this.group.remove(t.group);
        this.telegraphs.delete(id);
      }
    }

    // Flasks in flight, their landing circles and the fires they leave.
    while (this.flaskMeshes.length < world.flasks.length) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff9a2a }));
      const mark = makeTelegraph('flask');
      this.group.add(m, mark.group);
      this.flaskMeshes.push(m);
      this.flaskMarks.push(mark);
    }
    this.flaskMeshes.forEach((m, i) => {
      const f = world.flasks[i];
      m.visible = this.flaskMarks[i].group.visible = !!f;
      if (!f) return;
      const k = f.t / f.dur;
      m.position.set(f.sx + (f.tx - f.sx) * k, 1.2 + Math.sin(k * Math.PI) * 3.2 - k, f.sz + (f.tz - f.sz) * k);
      this.flaskMarks[i].group.position.set(f.tx, 0.06, f.tz);
      this.flaskMarks[i].fill.scale.setScalar(Math.max(0.05, k));
      this.sparks.add({ x: m.position.x, y: m.position.y, z: m.position.z, vx: 0, vy: 0.3, vz: 0, life: 0.25, max: 0.25, size: 0.35, grow: -1, gravity: 0, drag: 0, r: 1, g: 0.55, b: 0.15, a: 0.9 });
    });
    while (this.fireMeshes.length < world.fires.length) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(1, 20), new THREE.MeshBasicMaterial({ color: 0xff5a14, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.rotation.x = -Math.PI / 2;
      this.group.add(m);
      this.fireMeshes.push(m);
    }

    this.emitClock += dt;
    const emit = this.emitClock > 0.05;
    if (emit) this.emitClock = 0;
    this.fireMeshes.forEach((m, i) => {
      const f = world.fires[i];
      m.visible = !!f;
      if (!f) return;
      m.position.set(f.x, 0.07, f.z);
      m.scale.setScalar(f.r * (0.9 + Math.random() * 0.15));
      (m.material as THREE.MeshBasicMaterial).opacity = Math.min(0.45, f.t * 0.4);
      if (emit) {
        for (let k = 0; k < 3; k++) {
          const a = Math.random() * 6.28, d = Math.random() * f.r;
          this.sparks.add({ x: f.x + Math.cos(a) * d, y: 0.1, z: f.z + Math.sin(a) * d, vx: 0, vy: 1.4 + Math.random(), vz: 0, life: 0.5, max: 0.5, size: 0.55, grow: -0.9, gravity: 0, drag: 0, r: 1, g: 0.45, b: 0.1, a: 0.8 });
        }
      }
    });

    for (const e of world.enemies) {
      if ((e.state === 'stagger' || e.state === 'stun') && Math.random() < dt * 14) this.burst(e.x, 1.4 + (e.kind === 'stoker' ? 1.6 : 0), e.z, 0xfff0a0, 2, 2.5, 0.12, 0.35, 4);
      if (e.kind === 'stoker' && emit && Math.random() < 0.8) this.puff(e.x - Math.cos(e.facing) * 0.6, 4.7, e.z - Math.sin(e.facing) * 0.6, e.phase === 3 ? 0.55 : 0.32, 1, 0.8, 1.8, 0.3, 1.4);
    }

    // Snow drifting around the camera's focus.
    this.snowClock += dt;
    const indoor = focus.z < 32;
    while (this.snowClock > 0.018) {
      this.snowClock -= 0.018;
      if (indoor) continue;
      const max = 4 + Math.random() * 2;
      this.sparks.add({ x: focus.x + (Math.random() - 0.5) * 34, y: 9 + Math.random() * 3, z: focus.z + (Math.random() - 0.5) * 30, vx: 0.35 + Math.sin(time + max) * 0.2, vy: -1.7, vz: 0.15, life: max, max, size: 0.09, grow: 0, gravity: 0, drag: 0, r: 0.75, g: 0.8, b: 1, a: 0.55 });
    }

    this.sparks.update(dt);
    this.mist.update(dt);
  }
}
