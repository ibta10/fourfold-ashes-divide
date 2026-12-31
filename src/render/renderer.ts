// Scene, camera, lights and post-processing. Reads the simulation; never changes it.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { World } from '../sim/world.ts';
import { TILE, type ChapterId, type SimEvent } from '../sim/types.ts';
import { EYE, Level, fade, type LightSource } from './level.ts';
import { EnemyView, LOOKS, PersonView, PlayerView, disposeView, makeEnemyView } from './actors.ts';
import { Effects } from './fx.ts';
import { glowTexture, puffTexture, starTexture } from './textures.ts';

export type Quality = 'low' | 'medium' | 'high';
export type Shot = 'play' | 'title' | 'eye' | 'finale';

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uHurt: { value: 0 }, uCold: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; uniform float uHurt; uniform float uCold; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 d = vUv - 0.5;
      float r = dot(d, d);
      float lum = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb += vec3(-0.006, 0.0, 0.022) * (1.0 - smoothstep(0.0, 0.45, lum));
      c.rgb = mix(c.rgb, vec3(lum) * vec3(0.82, 0.9, 1.08), uCold * 0.6);
      c.rgb *= 1.0 - smoothstep(0.12, 0.62, r) * 0.55;
      c.rgb = mix(c.rgb, vec3(0.55, 0.03, 0.02), uHurt * smoothstep(0.08, 0.5, r));
      c.rgb += (fract(sin(dot(vUv * (uTime + 1.0), vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.028;
      gl_FragColor = c;
    }`,
};

function markerTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  x.fillStyle = '#ffd36a';
  x.strokeStyle = '#3a2408';
  x.lineWidth = 5;
  x.beginPath();
  x.moveTo(32, 4);
  x.lineTo(52, 32);
  x.lineTo(32, 60);
  x.lineTo(12, 32);
  x.closePath();
  x.fill();
  x.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 1, 0.5, 260);
  readonly fx: Effects;
  level!: Level;
  private shownChapter: ChapterId | null = null;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private grade: ShaderPass;
  private moon = new THREE.DirectionalLight(0xa9bcff, 1.15);
  private pool: THREE.PointLight[] = [];
  private focus = new THREE.Vector3(48, 0, 52);
  private lookFrom = new THREE.Vector3(0, 16, 11.8);
  private player!: PlayerView;
  private people: { ch: string; view: PersonView; mark: THREE.Sprite; x: number; z: number }[] = [];
  private enemies = new Map<number, EnemyView>();
  /** Bodies still playing out their deaths. */
  private dying: { view: EnemyView; t: number; blow: number }[] = [];
  private starTex = starTexture();
  private beacons: THREE.Mesh[] = [];
  private arrow: THREE.Mesh;
  private glowTex = glowTexture();
  private markTex = markerTexture();
  private ray = new THREE.Raycaster();
  private hurt = 0;
  private fogNear = 26;
  private fogFar = 62;
  quality: Quality = 'medium';
  shakeEnabled = true;
  shot: Shot = 'title';
  shotTime = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.18;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.gl.info.autoReset = false; // count every pass of a frame, for the performance report
    this.scene.background = new THREE.Color(0x070812);
    this.scene.fog = new THREE.Fog(0x0b0c1c, this.fogNear, this.fogFar);
    this.scene.add(new THREE.HemisphereLight(0x7885c8, 0x2c1e30, 1.15));
    this.moon.castShadow = true;
    const s = this.moon.shadow.camera;
    s.left = s.bottom = -22;
    s.right = s.top = 22;
    s.near = 1;
    s.far = 70;
    this.moon.shadow.bias = -0.0006;
    this.moon.shadow.normalBias = 0.04;
    this.scene.add(this.moon, this.moon.target);
    this.fx = new Effects(this.glowTex, puffTexture());
    this.scene.add(this.fx.group);
    this.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.6, 3), new THREE.MeshBasicMaterial({ color: 0xffd36a, transparent: true, opacity: 0.85, depthTest: false }));
    this.arrow.renderOrder = 5;
    this.scene.add(this.arrow);
    for (let i = 0; i < 2; i++) {
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 8, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd36a, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
      this.scene.add(beam);
      this.beacons.push(beam);
    }
    this.composer = new EffectComposer(this.gl);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.62, 0.5, 0.86);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.setQuality('medium');
  }

  setQuality(q: Quality) {
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    const ratio = q === 'low' ? Math.min(dpr, 1) * 0.75 : q === 'medium' ? Math.min(dpr, 1) : Math.min(dpr, 1.5);
    this.gl.setPixelRatio(ratio);
    this.composer.setPixelRatio(ratio);
    this.bloom.enabled = q !== 'low';
    this.moon.castShadow = q !== 'low';
    const map = q === 'high' ? 2048 : 1024;
    this.moon.shadow.mapSize.set(map, map);
    this.moon.shadow.map?.dispose();
    this.moon.shadow.map = null;
    const lights = q === 'low' ? 6 : 10;
    while (this.pool.length < lights) {
      const l = new THREE.PointLight(0xffffff, 0, 10, 1.7);
      this.scene.add(l);
      this.pool.push(l);
    }
    while (this.pool.length > lights) this.scene.remove(this.pool.pop()!);
    this.resize();
  }

  resize() {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    this.gl.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** (Re)build everything tied to a particular world. */
  load(world: World) {
    this.fx.reset();
    for (const v of this.enemies.values()) this.drop(v);
    this.enemies.clear();
    for (const d of this.dying) this.drop(d.view);
    this.dying = [];
    if (!this.player) {
      this.player = new PlayerView(this.glowTex);
      this.scene.add(this.player.r.root);
    }
    if (this.shownChapter !== world.chapter.id) {
      this.shownChapter = world.chapter.id;
      if (this.level) {
        this.scene.remove(this.level.group);
        this.level.dispose();
      }
      for (const n of this.people) {
        this.scene.remove(n.view.r.root, n.mark);
        disposeView(n.view.r.root);
      }
      this.people = [];
      this.level = new Level(world);
      this.scene.add(this.level.group);
      for (const ch of Object.keys(world.chapter.npcs)) {
        const m = world.marker(ch);
        const view = new PersonView(LOOKS[ch]);
        const mark = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.markTex, depthTest: false }));
        mark.scale.set(0.55, 0.55, 1);
        mark.renderOrder = 6;
        this.scene.add(view.r.root, mark);
        this.people.push({ ch, view, mark, x: m.x, z: m.z });
      }
    }
    this.focus.set(world.player.x, 0, world.player.z);
  }

  private drop(view: EnemyView) {
    this.scene.remove(view.r.root);
    disposeView(view.r.root);
  }

  setShot(shot: Shot) {
    this.shot = shot;
    this.shotTime = 0;
  }

  event(e: SimEvent, world: World) {
    const fx = this.fx;
    const tone = { lantern: 0xffb84d, underbank: 0xff5d6c, clean: 0x6ff2ff, deep: 0xa98cff };
    switch (e.t) {
      case 'swing': fx.slash(e.x, e.z, e.aim, e.step); break;
      case 'hit':
        if (e.who === 'shield') {
          fx.burst(e.x, 1.2, e.z, 0xcfe4ff, 14, 7, 0.14, 0.3);
          fx.shake = Math.max(fx.shake, 0.1);
        } else if (e.who === 'enemy') {
          fx.burst(e.x, 1.0, e.z, 0xffc870, e.heavy ? 24 : 12, e.heavy ? 12 : 8, 0.17, 0.4, 9, e.angle);
          fx.burst(e.x, 1.0, e.z, 0xfff0d0, 4, 2.5, 0.34, 0.16, 0);
          // Held above the two fighters, so neither one is washed out.
          fx.flashLight(e.x - Math.cos(e.angle) * 0.4, 2.8, e.z - Math.sin(e.angle) * 0.4 + 0.6, 0xffb050, e.heavy ? 8 : 4, 6, 0.12);
          if (e.heavy) fx.shake = Math.max(fx.shake, 0.22);
        } else {
          fx.burst(e.x, 1.1, e.z, 0xff4a3a, 18, 6, 0.18, 0.45);
          fx.shake = Math.max(fx.shake, e.heavy ? 0.45 : 0.28);
          this.hurt = 0.75;
        }
        break;
      case 'discharge': fx.beam(e.x, e.z, e.aim, e.range, new THREE.Color(tone[e.tone])); break;
      case 'dodge': fx.puff(e.x, 0.25, e.z, 0.45, 8, 0.6, 0.4, 2.2, 0.6, 0.45); break;
      case 'siphon': {
        const p = world.player;
        const c = new THREE.Color(tone[e.source]);
        for (let i = 0; i < 2; i++) {
          const life = 0.45;
          const sx = e.x + (Math.random() - 0.5) * 0.6, sz = e.z + (Math.random() - 0.5) * 0.6, sy = 1 + Math.random() * 1.4;
          fx.sparks.add({ x: sx, y: sy, z: sz, vx: (p.x - sx) / life, vy: (1 - sy) / life, vz: (p.z - sz) / life, life, max: life, size: 0.3, grow: -0.3, gravity: 0, drag: 0, r: c.r, g: c.g, b: c.b, a: 1 });
        }
        break;
      }
      case 'rupture':
        fx.puff(e.x, 1.2, e.z, 0.85, 46, 1.3, 1.4, 6, 1.3, 0.6);
        fx.shockwave(e.x, e.z, e.radius, 0xbfe0ff);
        fx.flashLight(e.x, 2, e.z, 0xcfe8ff, 30, 11, 0.35);
        fx.shake = Math.max(fx.shake, 0.3);
        break;
      case 'explode':
        fx.burst(e.x, 0.4, e.z, 0xff8a2a, 70, 9, 0.3, 0.6);
        fx.puff(e.x, 0.5, e.z, 0.25, 14, 1.1, 1.4, 2.2, 1.2, 0.55);
        fx.shockwave(e.x, e.z, e.radius, 0xff7a20, 0.35);
        fx.flashLight(e.x, 1.4, e.z, 0xff7a20, 40, 11, 0.4);
        fx.shake = Math.max(fx.shake, 0.3);
        break;
      case 'slam':
        fx.shockwave(e.x, e.z, e.radius, 0xffa040);
        fx.puff(e.x, 0.3, e.z, 0.4, 24, 1.2, 0.5, 6, 0.9, 0.5);
        fx.burst(e.x, 0.3, e.z, 0xffb060, 30, 8, 0.2, 0.5);
        fx.shake = Math.max(fx.shake, 0.55);
        break;
      case 'hooked': fx.chain(e.x, e.z, e.tx, e.tz, e.counter); break;
      case 'evade':
        fx.shockwave(e.x, e.z, 1.6, 0x9ff4ff, 0.35);
        fx.burst(e.x, 0.9, e.z, 0x9ff4ff, 16, 4, 0.15, 0.4, 0);
        break;
      case 'death': {
        const view = this.enemies.get(e.id);
        if (view) {
          this.enemies.delete(e.id);
          this.dying.push({ view, t: 0, blow: e.angle });
        }
        fx.burst(e.x, 0.9, e.z, e.kind === 'tender' || e.kind === 'stoker' ? 0x8fe8ff : 0xd8b070, e.kind === 'stoker' ? 220 : 40, e.kind === 'stoker' ? 14 : 7, 0.24, 0.9);
        fx.puff(e.x, 0.6, e.z, 0.28, e.kind === 'stoker' ? 50 : 10, 1.0, 1.2, 2, 1.6, 0.6);
        if (e.kind === 'stoker') {
          fx.shockwave(e.x, e.z, 12, 0x8fe8ff, 1.1);
          fx.flashLight(e.x, 3, e.z, 0x9fe8ff, 90, 26, 1.2);
          fx.shake = 0.9;
        }
        break;
      }
      case 'core':
        fx.burst(e.x, 1.0, e.z, 0x6ff2ff, 46, 6, 0.24, 0.7, 1);
        fx.flashLight(e.x, 1.4, e.z, 0x6ff2ff, 30, 9, 0.35);
        break;
      case 'stagger': fx.shockwave(e.x, e.z, 1.8, 0xfff0a0, 0.3); break;
      case 'door': fx.shake = Math.max(fx.shake, 0.2); break;
      default: break;
    }
  }

  private updateLights(world: World, time: number) {
    const near: { s: LightSource | Effects['flashes'][number]; d: number; k: number }[] = [];
    const f = this.focus;
    for (const s of this.level.lights) {
      const d = Math.hypot(s.x - f.x, s.z - f.z);
      if (d < 30) near.push({ s, d, k: this.level.lightPower(s) * (1 + Math.sin(time * 9 + s.x * 3) * s.flicker + Math.sin(time * 23 + s.z) * s.flicker * 0.5) });
    }
    for (const s of this.fx.flashes) near.push({ s, d: -100, k: 1 - s.t / s.dur });
    for (const e of world.enemies) {
      if (e.kind === 'tender') near.push({ s: { x: e.x + Math.cos(e.facing), y: 0.9, z: e.z + Math.sin(e.facing), color: 0x6ff2ff, intensity: 3.5, distance: 4, t: 0, dur: 1 }, d: Math.hypot(e.x - f.x, e.z - f.z) + 4, k: 1 });
      if (e.kind === 'stoker') near.push({ s: { x: e.x + Math.cos(e.facing) * 2.2, y: 2, z: e.z + Math.sin(e.facing) * 2.2, color: e.phase === 3 ? 0xff3018 : 0xff7a20, intensity: 30, distance: 12, t: 0, dur: 1 }, d: -50, k: 1 });
    }
    near.sort((a, b) => a.d - b.d);
    // The farthest lights in the pool fade out, so reassigning them is not visible.
    const cut = near[this.pool.length]?.d ?? 99;
    this.pool.forEach((l, i) => {
      const n = near[i];
      if (!n) { l.intensity = 0; return; }
      const soft = n.d < 0 ? 1 : Math.min(1, Math.max(0, (cut - n.d) / 4));
      l.position.set(n.s.x, n.s.y, n.s.z);
      l.color.setHex(n.s.color);
      l.distance = n.s.distance;
      l.intensity = n.s.intensity * n.k * soft;
    });
  }

  private updateCamera(world: World, time: number, dt: number, aim: number) {
    const p = world.player;
    const goal = new THREE.Vector3(), from = new THREE.Vector3(0, 16, 11.8);
    let fogNear = 26, fogFar = 62, speed = 6;
    const portrait = Math.min(1.42, Math.max(1, 1.25 / this.camera.aspect));
    if (this.shot === 'title') {
      const g = world.marker('G');
      const a = Math.sin(time * 0.05) * 0.7;
      goal.set(g.x - 4, 1, g.z + 1);
      from.set(Math.sin(a) * 24, 17, Math.cos(a) * 24);
      fogNear = 32;
      fogFar = 85;
      speed = 2;
    } else if (this.shot === 'eye') {
      goal.set(EYE.x + 4, -6, EYE.z - 5);
      from.set(3, 33, 21);
      fogNear = 60;
      fogFar = 140;
      speed = 1.8;
    } else if (this.shot === 'finale') {
      goal.set(48, 0, 46);
      const k = Math.min(1, this.shotTime / 9);
      from.set(Math.sin(this.shotTime * 0.06) * 10, 30 + k * 32, 24 + k * 22);
      fogNear = 90;
      fogFar = 210;
      speed = 0.9;
    } else {
      goal.set(p.x + Math.cos(aim) * 1.3, 0, p.z + Math.sin(aim) * 1.3);
      if (p.z < 9 * TILE) from.set(0, 20, 15);
      const boss = world.boss();
      if (boss) goal.lerp(new THREE.Vector3(boss.x, 0, boss.z), 0.22);
    }
    this.shotTime += dt;
    from.multiplyScalar(portrait);
    const k = 1 - Math.exp(-speed * dt);
    this.focus.lerp(goal, k);
    this.lookFrom.lerp(from, 1 - Math.exp(-2.5 * dt));
    this.fogNear += (fogNear - this.fogNear) * k;
    this.fogFar += (fogFar - this.fogFar) * k;
    const fog = this.scene.fog as THREE.Fog;
    fog.near = this.fogNear * portrait;
    fog.far = this.fogFar * portrait;
    this.camera.position.copy(this.focus).add(this.lookFrom);
    this.camera.lookAt(this.focus.x, this.focus.y + 0.6, this.focus.z);
    if (this.shakeEnabled && this.fx.shake > 0) {
      const s = this.fx.shake * this.fx.shake * 0.9;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
      this.camera.position.z += (Math.random() - 0.5) * s;
    }
    this.moon.position.set(this.focus.x - 14, 28, this.focus.z + 9);
    this.moon.target.position.set(this.focus.x, 0, this.focus.z);
  }

  frame(world: World, time: number, dt: number, aim: number, playing: boolean) {
    this.updateCamera(world, time, dt, aim);
    this.level.update(world, time, dt);
    this.player.update(world, time, dt);

    const seen = new Set<number>();
    for (const e of world.enemies) {
      seen.add(e.id);
      let v = this.enemies.get(e.id);
      if (!v) {
        v = makeEnemyView(e.kind, this.glowTex, this.starTex);
        this.enemies.set(e.id, v);
        this.scene.add(v.r.root);
      }
      v.update(e, time, dt);
    }
    for (const [id, v] of this.enemies) {
      if (seen.has(id)) continue;
      this.drop(v);
      this.enemies.delete(id);
    }
    for (let i = this.dying.length - 1; i >= 0; i--) {
      const d = this.dying[i];
      d.t += dt;
      const at = d.view.r.root.position;
      if (d.view.r.root.userData.vents && d.t < 4 && Math.random() < dt * 9) {
        this.fx.puff(at.x + (Math.random() - 0.5) * 1.6, 1.6 + Math.random(), at.z + (Math.random() - 0.5) * 1.6, 0.55, 3, 0.7, 1.6, 0.6, 1.5);
        this.fx.burst(at.x, 1.8, at.z, 0xff9a3a, 8, 4, 0.14, 0.5);
      }
      if (d.view.die(d.t, d.blow)) continue;
      this.drop(d.view);
      this.dying.splice(i, 1);
    }

    for (const n of this.people) {
      n.view.update(n.x, n.z, world.player.x, world.player.z, time);
      n.mark.visible = playing && world.chapter.hasNews(world, n.ch);
      n.mark.position.set(n.x, 2.75 + Math.sin(time * 3 + n.x) * 0.1, n.z);
    }

    const targets = playing ? world.chapter.targets(world) : [];
    const p = world.player;
    this.beacons.forEach((b, i) => {
      const t = targets[i];
      b.visible = !!t && Math.hypot(t.x - p.x, t.z - p.z) > 4 && !world.inCombat();
      if (t) b.position.set(t.x, 4, t.z);
    });
    const nearest = [...targets].sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
    this.arrow.visible = !!nearest && Math.hypot(nearest.x - p.x, nearest.z - p.z) > 8 && !world.inCombat();
    if (nearest) {
      const a = Math.atan2(nearest.z - p.z, nearest.x - p.x);
      this.arrow.position.set(p.x + Math.cos(a) * 1.5, 0.35, p.z + Math.sin(a) * 1.5);
      this.arrow.rotation.set(Math.PI / 2, 0, a - Math.PI / 2);
    }

    this.fx.update(world, time, dt, this.focus);
    this.ambientSteam(dt);
    this.updateLights(world, time);

    // Occlusion fade follows the player on screen, in drawing-buffer pixels.
    if (this.shot === 'play') {
      const head = new THREE.Vector3(p.x, 1.0, p.z);
      const depth = -head.clone().applyMatrix4(this.camera.matrixWorldInverse).z;
      head.project(this.camera);
      const size = this.gl.getDrawingBufferSize(new THREE.Vector2());
      fade.uFadeCenter.value.set((head.x * 0.5 + 0.5) * size.x, (head.y * 0.5 + 0.5) * size.y);
      fade.uFadeRadius.value = size.y * 0.17;
      fade.uFadeDepth.value = depth - 1.2;
    } else fade.uFadeRadius.value = 0;

    this.hurt = Math.max(0, this.hurt - dt * 1.8);
    const u = this.grade.uniforms;
    u.uTime.value = time % 10;
    u.uHurt.value = playing ? this.hurt * 0.55 + (p.hp < 28 ? 0.2 + Math.sin(time * 5) * 0.08 : 0) : 0;
    u.uCold.value = world.dead ? 1 : 0;
    this.gl.info.reset();
    this.composer.render();
  }

  private steamClock = 0;
  private ambientSteam(dt: number) {
    this.steamClock += dt;
    if (this.steamClock < 0.09) return;
    this.steamClock = 0;
    const f = this.focus;
    const { steamVents, chimneys } = this.level;
    for (const v of steamVents) if (Math.abs(v.x - f.x) < 18 && Math.abs(v.z - f.z) < 16 && Math.random() < 0.05) this.fx.puff(v.x, v.y, v.z, 0.8, 4, 0.4, 0.7, 0.6, 1.3, 0.35);
    for (const c of chimneys) if (Math.abs(c.x - f.x) < 28 && Math.abs(c.z - f.z) < 30 && Math.random() < 0.09) this.fx.puff(c.x, c.y, c.z, 0.3, 1, 0.7, 0.9, 0.25, 3.2, 0.4);
    // Embers and pale motes rising out of the Divide.
    if (f.z > 42 && Math.random() < 0.8) {
      const max = 4;
      this.fx.sparks.add({ x: f.x + (Math.random() - 0.5) * 34, y: -9, z: 59 + Math.random() * 10, vx: (Math.random() - 0.5) * 0.3, vy: 2.2 + Math.random(), vz: 0, life: max, max, size: 0.22, grow: -0.03, gravity: 0, drag: 0, r: 0.55, g: 0.5, b: 1, a: 0.8 });
    }
  }

  /** Where the pointer meets the plane at chest height. */
  pick(ndcX: number, ndcY: number): { x: number; z: number } | null {
    this.ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const { origin, direction } = this.ray.ray;
    if (Math.abs(direction.y) < 1e-4) return null;
    const t = (0.9 - origin.y) / direction.y;
    return t > 0 ? { x: origin.x + direction.x * t, z: origin.z + direction.z * t } : null;
  }

  project(x: number, y: number, z: number): { x: number; y: number; visible: boolean } {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight, visible: v.z < 1 };
  }

  stats() {
    return { calls: this.gl.info.render.calls, triangles: this.gl.info.render.triangles };
  }
}
