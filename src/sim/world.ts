// The simulation. Fixed timestep, no DOM, no rendering: it can run headless in tests.
import { MAP_ROWS, SPAWN_REGIONS, ZONES, districtAt, type SpawnGroup } from '../content/map.ts';
import { DIFFICULTY, ENEMIES, UPGRADES } from '../content/stats.ts';
import { NODES, entryNode } from '../content/dialogue.ts';
import { PAGES } from '../content/lore.ts';
import { Grid, type Marker } from './grid.ts';
import { addClean, gift, newLedger, siphon, spend, type Ledger } from './ledger.ts';
import { newStory, type Choice, type DialogueNode, type StoryCtx, type StoryState } from './story.ts';
import { FEED_COST, flow, newPuzzle, type Pipe } from './puzzle.ts';
import { alert, interrupt, updateEnemy } from './ai.ts';
import {
  TICK, TILE,
  type Allocation, type ChargeSource, type Difficulty, type District, type EnemyKind, type InputFrame, type Route, type SimEvent, type UpgradeId,
} from './types.ts';

export type EnemyState = 'idle' | 'chase' | 'windup' | 'strike' | 'recover' | 'stagger' | 'stun';
export type AttackKind = 'lunge' | 'baton' | 'flask' | 'slam' | 'charge';

export interface Enemy {
  id: number; kind: EnemyKind; group: SpawnGroup;
  x: number; z: number; r: number; facing: number;
  hp: number; maxHp: number;
  state: EnemyState; t: number; dur: number;
  attack: AttackKind; aimX: number; aimZ: number; hitDone: boolean;
  poise: number; shieldDown: number; cd: number; phase: number;
  path: { x: number; z: number }[]; repath: number; strafe: number;
  flash: number; moving: number;
  /** Hit reaction: seconds left, the way the blow travelled, and knockback still to be covered. */
  reel: number; heavy: boolean; hurtA: number; block: number; pushX: number; pushZ: number;
  /** Where the current lunge or charge started. */
  sx: number; sz: number;
}

export interface Player {
  x: number; z: number; r: number; facing: number;
  hp: number; stamina: number; iframes: number; sinceHurt: number; flash: number; moving: number;
  swing: { step: number; t: number; hit: boolean; aim: number; counter: boolean } | null;
  queued: boolean; combo: number; comboWindow: number;
  dash: { t: number; dx: number; dz: number } | null; dashCd: number;
  cast: { t: number; aim: number; fired: boolean; tone: ChargeSource } | null;
  siphoning: District | null;
  /** Seconds since the last dodge began, and where it began. */
  dodgeT: number; fromX: number; fromZ: number;
  /** Time left to turn a fresh strike into a hook pull: after any dodge, or after a last-moment one. */
  hookWindow: number; hookQueued: boolean; counter: number; evaded: boolean;
  /** Animation timers. */
  finisher: number; finishA: number; clang: number; hurtA: number;
}

export interface Flask { sx: number; sz: number; tx: number; tz: number; t: number; dur: number }
export interface Fire { x: number; z: number; r: number; t: number }
export interface Valve { x: number; z: number; cd: number }
export interface Target { label: string; x: number; z: number; act: () => void }

export interface SaveData {
  v: 1; difficulty: Difficulty; time: number; x: number; z: number; hp: number;
  story: StoryState; ledger: Ledger; spawned: SpawnGroup[]; puzzle: Pipe[];
}

export const MAX_HP = 100;
// Three combo steps, then the hook pull.
export const SWING: [windup: number, recover: number][] = [[0.1, 0.22], [0.1, 0.22], [0.19, 0.34], [0.12, 0.3]];
export const PULL = { step: 3, range: 3.1, half: 0.75, damage: 14, poise: 20, drag: 1.7, open: 2.5, window: 0.25, counter: 0.7 };
/** A dodge started this recently counts as slipping an attack. */
export const EVADE_WINDOW = 0.35;
export const REEL = 0.22;
export const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

const NAMES: Record<string, string> = {
  C: 'Magistrate Carrow', T: 'Foreman Tamm', F: 'Nan Ferro', M: 'Bette', W: 'Warden Cass', I: 'Brother Ilex', D: 'Brother Ilex',
};

export class World implements StoryCtx {
  readonly grid = new Grid(MAP_ROWS);
  readonly valves: Valve[];
  player: Player;
  enemies: Enemy[] = [];
  flasks: Flask[] = [];
  fires: Fire[] = [];
  story: StoryState = newStory();
  ledger: Ledger = newLedger();
  puzzle: Pipe[] = newPuzzle();
  events: SimEvent[] = [];
  difficulty: Difficulty;
  dialogue: string | null = null;
  spawned = new Set<SpawnGroup>();
  checkpoint: SaveData | null = null;
  time = 0;
  dead = false;
  zone = '';
  private nextId = 1;
  private seed = 20261229;
  private hintCd = 0;

  constructor(difficulty: Difficulty = 'standard') {
    this.difficulty = difficulty;
    this.valves = this.grid.markers.filter((m) => m.ch === 'V').map((m) => ({ x: m.x, z: m.z, cd: 0 }));
    const start = this.marker('X');
    this.player = {
      x: start.x, z: start.z, r: 0.45, facing: -Math.PI / 2,
      hp: MAX_HP, stamina: 100, iframes: 0, sinceHurt: 99, flash: 0, moving: 0,
      swing: null, queued: false, combo: 0, comboWindow: 0, dash: null, dashCd: 0, cast: null, siphoning: null,
      dodgeT: 99, fromX: start.x, fromZ: start.z, hookWindow: 0, hookQueued: false, counter: 0, evaded: false,
      finisher: 0, finishA: 0, clang: 0, hurtA: 0,
    };
  }

  marker(ch: string): Marker {
    return this.grid.markers.find((m) => m.ch === ch)!;
  }

  random(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  emit(e: SimEvent) { this.events.push(e); }
  toast(text: string) { this.emit({ t: 'toast', text }); }

  capacity() { return this.story.upgrades.includes('cell') ? 130 : 100; }
  dischargeCost() { return this.story.upgrades.includes('coil') ? 18 : 25; }
  inCombat() { return this.enemies.some((e) => e.state !== 'idle'); }
  boss() { return this.enemies.find((e) => e.kind === 'stoker'); }

  // ---------------------------------------------------------------- step

  step(input: InputFrame, dt = TICK) {
    if (this.dead || this.dialogue) return;
    this.time += dt;
    this.hintCd -= dt;
    this.updatePlayer(input, dt);
    this.updateZone();
    this.triggers();
    for (const e of [...this.enemies]) if (this.enemies.includes(e)) updateEnemy(this, e, dt);
    this.separate();
    this.updateHazards(dt);
    for (const v of this.valves) v.cd = Math.max(0, v.cd - dt);
  }

  private updatePlayer(input: InputFrame, dt: number) {
    const p = this.player;
    p.iframes = Math.max(0, p.iframes - dt);
    p.flash = Math.max(0, p.flash - dt);
    p.sinceHurt += dt;
    p.dashCd -= dt;
    p.dodgeT += dt;
    p.counter = Math.max(0, p.counter - dt);
    p.hookWindow = Math.max(0, p.hookWindow - dt);
    p.finisher = Math.max(0, p.finisher - dt);
    p.clang = Math.max(0, p.clang - dt);
    p.siphoning = null;
    p.moving = 0;
    if (!p.dash) p.stamina = Math.min(100, p.stamina + (this.story.upgrades.includes('bellows') ? 51 : 34) * dt);
    if (!this.inCombat() && p.sinceHurt > 3) p.hp = Math.min(MAX_HP, p.hp + 10 * dt);

    let mx = input.mx, mz = input.mz;
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }

    if (input.dodge && !p.dash && p.dashCd <= 0 && p.stamina >= 30) {
      const has = len > 0.1;
      const n = has ? Math.hypot(mx, mz) : 1;
      p.dash = { t: 0, dx: has ? mx / n : Math.cos(input.aim), dz: has ? mz / n : Math.sin(input.aim) };
      p.stamina -= 30;
      p.iframes = Math.max(p.iframes, 0.26);
      p.swing = null;
      p.cast = null;
      p.queued = false;
      p.hookQueued = false;
      p.dodgeT = 0;
      p.fromX = p.x;
      p.fromZ = p.z;
      p.evaded = false;
      this.emit({ t: 'dodge', x: p.x, z: p.z });
    }
    if (p.dash) {
      if (input.strike) p.hookQueued = true;
      p.dash.t += dt;
      this.grid.move(p, p.dash.dx * 17 * dt, p.dash.dz * 17 * dt, p.r);
      p.moving = 1;
      if (p.dash.t >= 0.2) { p.dash = null; p.dashCd = 0.12; p.hookWindow = PULL.window; }
      return;
    }

    // A fresh strike just after a dodge is a hook pull. It can also cut short a swing that has not landed.
    const pull = (p.hookQueued || input.strike) && (p.hookWindow > 0 || p.counter > 0) && !p.cast && (!p.swing || (!p.swing.hit && p.swing.step !== PULL.step));
    if (pull) this.startSwing(PULL.step, input.aim);
    else if (input.attack) {
      if (!p.swing && !p.cast) this.startSwing(p.comboWindow > 0 ? p.combo : 0, input.aim);
      else if (p.swing && p.swing.step < 2) p.queued = true;
    }
    if (input.discharge && !p.cast) {
      // District fire burns first, so remember whose it was for the effect.
      const { lantern, underbank } = this.ledger.held;
      const tone: ChargeSource = lantern + underbank < 1 ? 'clean' : lantern >= underbank ? 'lantern' : 'underbank';
      if (spend(this.ledger, this.dischargeCost())) {
        p.cast = { t: 0, aim: input.aim, fired: false, tone };
        p.swing = null;
        p.queued = false;
      } else if (this.hintCd <= 0) {
        this.hintCd = 4;
        this.toast('Not enough charge. Crack a tender\u2019s core, or draw from a main (hold E).');
      }
    }

    p.facing = input.aim;
    if (p.swing) {
      const s = p.swing;
      const [wind, rec] = SWING[s.step];
      s.t += dt;
      p.facing = s.aim;
      // The pull lunges further than a swing, but stops short of whatever is already in reach.
      const reached = s.step === PULL.step && this.enemies.some((e) => this.inArc(e.x, e.z, e.r, s.aim, p.r + 0.35, PULL.half));
      const lunge = s.step === PULL.step ? (reached ? 0 : 11) : 3.2;
      if (s.t < wind) this.grid.move(p, Math.cos(s.aim) * lunge * dt, Math.sin(s.aim) * lunge * dt, p.r);
      if (!s.hit && s.t >= wind) {
        s.hit = true;
        if (s.step === PULL.step) this.resolvePull(s.aim, s.counter);
        else this.resolveSwing(s.step, s.aim);
      }
      if (s.t >= wind + rec) {
        p.swing = null;
        if (p.queued && s.step < 2) this.startSwing(s.step + 1, input.aim);
        else { p.combo = s.step === PULL.step ? 0 : (s.step + 1) % 3; p.comboWindow = 0.4; }
        p.queued = false;
      }
    } else p.comboWindow = Math.max(0, p.comboWindow - dt);

    if (p.cast) {
      p.cast.t += dt;
      p.facing = p.cast.aim;
      if (!p.cast.fired && p.cast.t >= 0.1) { p.cast.fired = true; this.fireDischarge(p.cast.aim, p.cast.tone); }
      if (p.cast.t >= 0.35) p.cast = null;
    }

    if (input.siphon && !p.swing && !p.cast) this.drawFromMain(dt);

    if (input.interact) this.interactTarget()?.act();
    if (this.dialogue) return;

    const speed = 5.4 * (p.swing || p.cast ? 0.35 : p.siphoning ? 0.25 : 1);
    if (len > 0.05) {
      this.grid.move(p, mx * speed * dt, mz * speed * dt, p.r);
      p.moving = speed / 5.4;
    }
  }

  private startSwing(step: number, aim: number) {
    const p = this.player;
    const counter = step === PULL.step && p.counter > 0;
    if (step === PULL.step) {
      p.hookWindow = 0;
      p.hookQueued = false;
      p.counter = 0;
      p.queued = false;
    }
    p.swing = { step, t: 0, hit: false, aim, counter };
    this.emit({ t: 'swing', x: p.x, z: p.z, aim, step });
  }

  private inArc(x: number, z: number, r: number, aim: number, range: number, half: number): boolean {
    const p = this.player;
    const d = Math.hypot(x - p.x, z - p.z);
    if (d - r > range) return false;
    if (d > 0.6 && Math.abs(angleDiff(Math.atan2(z - p.z, x - p.x), aim)) > half + Math.atan(r / d)) return false;
    return this.grid.lineOfSight(p.x, p.z, x, z);
  }

  private shieldBlocks(e: Enemy): boolean {
    if (e.kind !== 'warden' || e.shieldDown > 0 || e.state === 'stagger' || e.state === 'stun') return false;
    return Math.abs(angleDiff(Math.atan2(this.player.z - e.z, this.player.x - e.x), e.facing)) < 1.1;
  }

  private resolveSwing(step: number, aim: number) {
    const p = this.player;
    const mul = this.story.upgrades.includes('hook') ? 1.35 : 1;
    const dmg = [12, 13, 24][step] * mul;
    const poise = [10, 11, 28][step];
    for (const e of [...this.enemies]) {
      if (!this.inArc(e.x, e.z, e.r, aim, 2.3, 1.2)) continue;
      if (this.shieldBlocks(e)) {
        this.emit({ t: 'hit', x: e.x, z: e.z, amount: 0, who: 'shield', heavy: step === 2, angle: aim });
        e.block = 0.2;
        p.clang = 0.18;
        if (!this.story.flags.tip_shield) {
          this.story.flags.tip_shield = true;
          this.toast('The shield holds. Dodge, then strike, to drag it open, or use a burst.');
        }
        alert(this, e);
        this.addPoise(e, poise * 0.6);
        continue;
      }
      this.damageEnemy(e, dmg, poise, p.x, p.z, step === 2 ? 0.9 : 0.2, step === 2);
    }
    for (const v of this.valves) if (this.inArc(v.x, v.z, 1, aim, 2.2, 1.2)) this.rupture(v);
  }

  /** The hook catches on whatever is ahead and drags it in, opening a Warden's guard on the way. */
  private resolvePull(aim: number, counter: boolean) {
    const p = this.player;
    const dmg = PULL.damage * (this.story.upgrades.includes('hook') ? 1.35 : 1) * (counter ? 1.5 : 1);
    for (const e of [...this.enemies]) {
      if (!this.inArc(e.x, e.z, e.r, aim, PULL.range, PULL.half)) continue;
      if (e.kind === 'warden') e.shieldDown = Math.max(e.shieldDown, PULL.open);
      this.damageEnemy(e, dmg, PULL.poise * (counter ? 2 : 1), p.x, p.z, 0, true);
      if (!this.enemies.includes(e)) continue;
      const d = Math.hypot(e.x - p.x, e.z - p.z) || 0.001;
      this.emit({ t: 'hooked', x: p.x, z: p.z, tx: e.x, tz: e.z, counter });
      if (e.kind === 'stoker') continue; // far too heavy to move
      const drag = Math.min(PULL.drag, Math.max(0, d - (p.r + e.r + 0.25)));
      e.pushX = ((p.x - e.x) / d) * drag;
      e.pushZ = ((p.z - e.z) / d) * drag;
      e.hurtA = Math.atan2(p.z - e.z, p.x - e.x);
      if (e.kind !== 'warden') interrupt(e);
    }
    for (const v of this.valves) if (this.inArc(v.x, v.z, 1, aim, PULL.range, PULL.half)) this.rupture(v);
  }

  /**
   * An attack has just covered `zone`. A dodge made at the last moment, out of the zone or
   * through the blow, earns a counter: the next hook pull hits twice as hard.
   */
  slipped(zone: (x: number, z: number) => boolean) {
    const p = this.player;
    if (this.dead || p.evaded || p.dodgeT > EVADE_WINDOW || !zone(p.fromX, p.fromZ)) return;
    if (zone(p.x, p.z) && p.iframes <= 0) return; // caught
    p.evaded = true;
    p.counter = PULL.counter;
    this.emit({ t: 'evade', x: p.x, z: p.z });
  }

  private fireDischarge(aim: number, tone: ChargeSource) {
    const p = this.player;
    this.emit({ t: 'discharge', x: p.x, z: p.z, aim, range: 6.8, tone });
    for (const e of [...this.enemies]) {
      if (!this.inArc(e.x, e.z, e.r, aim, 6.8, 0.52)) continue;
      e.shieldDown = 4;
      this.damageEnemy(e, 30, 45, p.x, p.z, 1.8, true);
    }
    for (const v of this.valves) if (this.inArc(v.x, v.z, 1, aim, 6.8, 0.52)) this.rupture(v);
  }

  rupture(v: Valve) {
    if (v.cd > 0) return;
    v.cd = 11;
    this.emit({ t: 'rupture', x: v.x, z: v.z, radius: 4.4 });
    for (const e of [...this.enemies]) {
      if (Math.hypot(e.x - v.x, e.z - v.z) > 4.4 + e.r) continue;
      if (e.kind !== 'stoker') { e.state = 'stun'; e.t = 0; e.dur = 1.6; alert(this, e); }
      this.damageEnemy(e, 24, e.kind === 'stoker' ? 75 : 0, v.x, v.z, 1, true);
    }
    if (Math.hypot(this.player.x - v.x, this.player.z - v.z) < 2.3) this.damagePlayer(8, v.x, v.z);
  }

  // ---------------------------------------------------------------- damage

  private addPoise(e: Enemy, amount: number) {
    if (e.state === 'stagger') return;
    e.poise += amount;
    if (e.poise >= ENEMIES[e.kind].poise) {
      e.state = 'stagger';
      e.t = 0;
      e.dur = e.kind === 'stoker' ? 2.8 : 2.4;
      e.poise = 0;
      this.emit({ t: 'stagger', x: e.x, z: e.z });
    }
  }

  damageEnemy(e: Enemy, amount: number, poise: number, fx: number, fz: number, knock: number, heavy: boolean) {
    if (e.state === 'stagger') amount *= 1.4;
    e.hp -= amount;
    e.flash = 0.12;
    e.reel = REEL;
    e.heavy = heavy;
    e.hurtA = Math.atan2(e.z - fz, e.x - fx);
    alert(this, e);
    this.emit({ t: 'hit', x: e.x, z: e.z, amount: Math.round(amount), who: 'enemy', heavy, angle: e.hurtA });
    if (knock && e.kind !== 'stoker') {
      e.pushX = Math.cos(e.hurtA) * knock;
      e.pushZ = Math.sin(e.hurtA) * knock;
    }
    if (e.hp <= 0) this.kill(e);
    else this.addPoise(e, poise);
  }

  private kill(e: Enemy) {
    const i = this.enemies.indexOf(e);
    if (i < 0) return;
    this.enemies.splice(i, 1);
    this.story.salvage += ENEMIES[e.kind].salvage;
    this.emit({ t: 'death', x: e.x, z: e.z, kind: e.kind, id: e.id, angle: e.hurtA });
    if (e.kind === 'stoker') {
      addClean(this.ledger, 30, this.capacity());
      this.ledger.cores++;
      this.story.flags.boss_dead = true;
      this.emit({ t: 'bossDead' });
      this.toast('The Stoker\u2019s core drops into your gauntlet. The pump goes quiet.');
    }
  }

  /** Staggered machines give up a clean core; staggered people are knocked out. */
  private finish(e: Enemy) {
    const machine = ENEMIES[e.kind].machine;
    this.player.iframes = Math.max(this.player.iframes, 0.45);
    this.player.finisher = 0.4;
    this.player.finishA = Math.atan2(e.z - this.player.z, e.x - this.player.x);
    e.hurtA = this.player.finishA;
    if (machine) {
      const got = addClean(this.ledger, 25, this.capacity());
      this.ledger.cores++;
      this.story.salvage += 1;
      this.emit({ t: 'core', x: e.x, z: e.z });
      this.toast(got > 0 ? `Core torn out: +${Math.round(got)} clean charge.` : 'Core torn out. Your gauntlet is full.');
    }
    this.kill(e);
  }

  damagePlayer(amount: number, fx: number, fz: number) {
    const p = this.player;
    if (p.iframes > 0 || this.dead) return;
    amount *= DIFFICULTY[this.difficulty].damage;
    p.hp -= amount;
    p.iframes = 0.5;
    p.sinceHurt = 0;
    p.flash = 0.25;
    const a = Math.atan2(p.z - fz, p.x - fx);
    p.hurtA = a;
    this.grid.move(p, Math.cos(a) * 0.5, Math.sin(a) * 0.5, p.r);
    this.emit({ t: 'hit', x: p.x, z: p.z, amount: Math.round(amount), who: 'player', heavy: amount >= 15, angle: a });
    this.checkDeath();
  }

  private checkDeath() {
    if (this.player.hp > 0 || this.dead) return;
    this.player.hp = 0;
    this.dead = true;
    this.emit({ t: 'playerDead' });
  }

  private updateHazards(dt: number) {
    const p = this.player;
    for (const f of [...this.flasks]) {
      f.t += dt;
      if (f.t < f.dur) continue;
      this.flasks.splice(this.flasks.indexOf(f), 1);
      this.emit({ t: 'explode', x: f.tx, z: f.tz, radius: 2.3 });
      const inBlast = (x: number, z: number) => Math.hypot(x - f.tx, z - f.tz) < 2.3 + p.r * 0.5;
      this.slipped(inBlast);
      if (inBlast(p.x, p.z)) this.damagePlayer(ENEMIES.sapper.damage, f.tx, f.tz);
      // Flasks do not take sides: baiting one onto another enemy works.
      for (const e of [...this.enemies]) {
        if (Math.hypot(e.x - f.tx, e.z - f.tz) < 2.3) this.damageEnemy(e, 20, 20, f.tx, f.tz, 0.6, false);
      }
      this.fires.push({ x: f.tx, z: f.tz, r: 1.6, t: 3 });
    }
    for (const f of [...this.fires]) {
      f.t -= dt;
      if (f.t <= 0) { this.fires.splice(this.fires.indexOf(f), 1); continue; }
      if (!p.dash && Math.hypot(p.x - f.x, p.z - f.z) < f.r) {
        p.hp -= 7 * DIFFICULTY[this.difficulty].damage * dt;
        p.sinceHurt = 0;
        this.checkDeath();
      }
      for (const e of [...this.enemies]) {
        if (Math.hypot(e.x - f.x, e.z - f.z) < f.r) {
          e.hp -= 8 * dt;
          if (e.hp <= 0) this.kill(e);
        }
      }
    }
  }

  private separate() {
    const es = this.enemies;
    for (let i = 0; i < es.length; i++) {
      const a = es[i];
      for (let j = i + 1; j < es.length; j++) {
        const b = es[j];
        const dx = b.x - a.x, dz = b.z - a.z;
        const d = Math.hypot(dx, dz) || 0.001;
        const overlap = a.r + b.r - d;
        if (overlap > 0) {
          this.grid.move(a, (-dx / d) * overlap * 0.5, (-dz / d) * overlap * 0.5, a.r);
          this.grid.move(b, (dx / d) * overlap * 0.5, (dz / d) * overlap * 0.5, b.r);
        }
      }
      const p = this.player;
      if (p.dash) continue; // dodging slips past bodies
      const dx = p.x - a.x, dz = p.z - a.z;
      const d = Math.hypot(dx, dz) || 0.001;
      const overlap = a.r + p.r - d;
      if (overlap > 0) this.grid.move(p, (dx / d) * overlap, (dz / d) * overlap, p.r);
    }
  }

  // ---------------------------------------------------------------- world

  spawn(group: SpawnGroup) {
    this.spawned.add(group);
    const [x0, z0, x1, z1] = SPAWN_REGIONS[group];
    const kinds: Record<string, EnemyKind> = { t: 'tender', w: 'warden', s: 'sapper', B: 'stoker' };
    for (const m of this.grid.markers) {
      if (!kinds[m.ch] || m.tx < x0 || m.tx > x1 || m.tz < z0 || m.tz > z1) continue;
      this.addEnemy(kinds[m.ch], group, m.x, m.z);
    }
  }

  addEnemy(kind: EnemyKind, group: SpawnGroup, x: number, z: number): Enemy {
    const s = ENEMIES[kind];
    const e: Enemy = {
      id: this.nextId++, kind, group, x, z, r: s.r, facing: Math.PI / 2, hp: s.hp, maxHp: s.hp,
      state: 'idle', t: 0, dur: 0, attack: 'lunge', aimX: x, aimZ: z, hitDone: false,
      poise: 0, shieldDown: 0, cd: 0.6 + this.random(), phase: 1,
      path: [], repath: 0, strafe: this.random() < 0.5 ? 1 : -1, flash: 0, moving: 0,
      reel: 0, heavy: false, hurtA: 0, block: 0, pushX: 0, pushZ: 0, sx: x, sz: z,
    };
    this.enemies.push(e);
    return e;
  }

  private updateZone() {
    const tx = Math.floor(this.player.x / TILE), tz = Math.floor(this.player.z / TILE);
    const z = ZONES.find(({ rect: [x0, z0, x1, z1] }) => tx >= x0 && tx <= x1 && tz >= z0 && tz <= z1);
    if (z && z.name !== this.zone) {
      this.zone = z.name;
      if (!this.inCombat()) this.saveCheckpoint();
    }
  }

  private triggers() {
    const f = this.story.flags;
    if (f.met_carrow && f.met_tamm && !f.tutorial_cleared && !this.spawned.has('tutorial')) {
      this.spawn('tutorial');
      for (const e of this.enemies) alert(this, e);
      this.toast('Two tenders tear loose from the yard main!');
      this.toast('Strike with the hook and dodge the red markings. When a machine reels, press E (Use) to take its core.');
      this.toast('Strike just after a dodge to hook an enemy and drag it in.');
    }
    const [x0, z0, x1, z1] = SPAWN_REGIONS.boss;
    const tx = this.player.x / TILE, tz = this.player.z / TILE;
    if (f.lift && !f.boss_dead && !this.spawned.has('boss') && tx > x0 && tx < x1 && tz > z0 && tz < z1) {
      this.spawn('boss');
      for (const e of this.enemies) alert(this, e);
      this.emit({ t: 'bossStart' });
      this.toast('Brother Ilex: "Don\u2019t wake her engine!"');
    }
    for (const g of this.spawned) {
      if (f[`${g}_cleared`] || this.enemies.some((e) => e.group === g)) continue;
      f[`${g}_cleared`] = true;
      if (g === 'tutorial') this.toast('The yard is quiet. Speak to Carrow or Tamm about a way in.');
      this.saveCheckpoint();
      this.emit({ t: 'checkpoint' });
    }
  }

  private nearestMain(): { x: number; z: number; d: District } | null {
    let best: { x: number; z: number; d: District } | null = null, bd = 2.6;
    for (const m of this.grid.markers) {
      if (m.ch !== 'L' && m.ch !== 'U') continue;
      const d = Math.hypot(m.x - this.player.x, m.z - this.player.z);
      if (d < bd) { bd = d; best = { x: m.x, z: m.z, d: m.ch === 'L' ? 'lantern' : 'underbank' }; }
    }
    return best;
  }

  private drawFromMain(dt: number) {
    const main = this.nearestMain();
    if (!main) return;
    const before = this.ledger.drawn[main.d];
    const got = siphon(this.ledger, main.d, 26 * dt, this.capacity());
    if (got <= 0) return;
    this.player.siphoning = main.d;
    this.emit({ t: 'siphon', x: main.x, z: main.z, district: main.d });
    const where = main.d === 'lantern' ? 'Lantern Ward' : 'Underbank';
    const after = this.ledger.drawn[main.d];
    for (const [mark, line] of [[1, `That is ${where} heat you are drawing.`], [30, `Lamps gutter across the ${where}.`], [65, `The ${where} is going dark.`]] as const) {
      if (before < mark && after >= mark) this.toast(line);
    }
  }

  interactTarget(): Target | null {
    const p = this.player;
    let best: Target | null = null, bd = Infinity;
    for (const e of this.enemies) {
      const d = Math.hypot(e.x - p.x, e.z - p.z);
      if (e.state !== 'stagger' || e.kind === 'stoker' || d > e.r + 2.2 || d >= bd) continue;
      bd = d;
      best = { label: ENEMIES[e.kind].machine ? 'Rip out the core' : 'Knock out', x: e.x, z: e.z, act: () => this.finish(e) };
    }
    if (best) return best;
    const f = this.story.flags;
    for (const m of this.grid.markers) {
      const d = Math.hypot(m.x - p.x, m.z - p.z);
      if (d >= bd) continue;
      let t: Omit<Target, 'x' | 'z'> | null = null;
      let reach = 2.8;
      if (NAMES[m.ch]) {
        t = { label: m.ch === 'D' ? 'Examine the drain wheel' : `Talk to ${NAMES[m.ch]}`, act: () => this.openDialogue(entryNode(m.ch, this)) };
      } else if (m.ch === 'G') {
        reach = 3.6;
        t = {
          label: 'Take hold of the Great Valve',
          act: () => {
            if (f.drain_decided && !this.story.ending) this.emit({ t: 'greatValve' });
            else this.toast('The Great Valve is pinned until the leak below is dealt with.');
          },
        };
      } else if (m.ch === 'Q' && !f.lift) {
        t = { label: 'Work the lift panel', act: () => this.emit({ t: 'puzzle' }) };
      } else if (m.ch === 'p') {
        const page = this.pageAt(m);
        if (page && !this.story.pages.includes(page)) {
          reach = 2.2;
          t = { label: 'Read the page', act: () => { this.story.pages.push(page); this.emit({ t: 'page', id: page }); } };
        }
      } else if (m.ch === 'k' && !f.patrol_tag) {
        reach = 2.4;
        t = { label: 'Pick up the Warden tag', act: () => { f.patrol_tag = true; this.toast('A Warden tag stamped PELL. The chain is scorched.'); } };
      } else if ((m.ch === '1' || m.ch === '2' || m.ch === '3') && !this.grid.open.has(m.ch)) {
        const why = m.ch === '1' ? 'Barred. Only the Magistrate\u2019s seal opens this gate.'
          : m.ch === '2' ? 'A bolted hatch. The Underbank would have to let you in.'
          : 'The lift gate has no pressure. The panel beside it might give it some.';
        t = { label: 'Try the door', act: () => this.toast(why) };
      }
      if (t && d < reach) { bd = d; best = { ...t, x: m.x, z: m.z }; }
    }
    return best;
  }

  private pageAt(m: Marker): string | undefined {
    const zone = ZONES.find(({ rect: [x0, z0, x1, z1] }) => m.tx >= x0 && m.tx <= x1 && m.tz >= z0 && m.tz <= z1);
    return PAGES.find((pg) => pg.zone === zone?.name)?.id;
  }

  /** What the on-screen prompt should say right now. */
  prompt(): string | null {
    const t = this.interactTarget();
    if (t) return `E  ${t.label}`;
    const main = this.nearestMain();
    if (!main) return null;
    return main.d === 'lantern' ? 'Hold E  Draw from the Lantern main (their heat)' : 'Hold E  Draw from the Underbank main (their heat)';
  }

  // ---------------------------------------------------------------- story

  node(): DialogueNode | null { return this.dialogue ? NODES[this.dialogue] : null; }

  choices(): Choice[] { return this.node()?.choices?.filter((c) => !c.if || c.if(this)) ?? []; }

  openDialogue(id: string) {
    this.dialogue = id;
    NODES[id].do?.(this);
    this.emit({ t: 'dialogue', node: id });
  }

  advance() {
    const n = this.node();
    if (!n || this.choices().length) return;
    if (n.next) this.openDialogue(n.next);
    else this.closeDialogue();
  }

  choose(i: number) {
    const c = this.choices()[i];
    if (!c) return;
    c.do?.(this);
    if (c.next) this.openDialogue(c.next);
    else this.closeDialogue();
  }

  private closeDialogue() {
    const last = this.dialogue;
    this.dialogue = null;
    if (last === 'ilex_closed' || last === 'ilex_open') this.rideLift();
    this.saveCheckpoint();
  }

  chooseRoute(route: Route) {
    this.story.route = route;
    this.grid.open.add(route === 'charter' ? '1' : '2');
    this.spawn(route === 'charter' ? 'front' : 'back');
    this.spawn('hall');
    this.emit({ t: 'door' });
    this.toast(route === 'charter' ? 'The front gate of the Pump House is open.' : 'Tamm\u2019s hatch in the Underbank is open.');
  }

  giftCharge(d: District, amount: number): boolean { return gift(this.ledger, d, amount); }

  closeDrain() {
    this.ledger.drainClosed = true;
    this.story.flags.drain_decided = true;
    this.emit({ t: 'stir' });
    this.toast('The wheel slams home. Something far below takes a breath.');
  }

  private rideLift() {
    const g = this.marker('G');
    this.player.x = g.x + 1;
    this.player.z = g.z + 3.2;
    for (const d of ['1', '2', '3']) this.grid.open.add(d);
    this.toast('You ride the service lift back up to Junction Yard.');
  }

  openBench() { this.emit({ t: 'bench' }); }

  buy(id: UpgradeId): boolean {
    const u = UPGRADES[id];
    if (this.story.upgrades.includes(id) || this.story.salvage < u.cost) return false;
    this.story.salvage -= u.cost;
    this.story.upgrades.push(id);
    this.saveCheckpoint();
    return true;
  }

  /** Lock in a solved lift panel. Returns false if the pipes are not connected. */
  commitPuzzle(): boolean {
    const r = flow(this.puzzle);
    if (!r.solved || this.story.flags.lift) return false;
    if (r.fed) {
      this.ledger.drawn.underbank = Math.min(100, this.ledger.drawn.underbank + FEED_COST);
      this.toast(`The lift runs on Underbank pressure: -${FEED_COST} to their line.`);
    }
    this.story.flags.lift = true;
    this.grid.open.add('3');
    this.emit({ t: 'door' });
    this.toast('The lift gate grinds open.');
    this.saveCheckpoint();
    return true;
  }

  turnGreatValve(alloc: Allocation) {
    if (!this.story.flags.drain_decided || this.story.ending) return;
    this.story.ending = alloc;
    this.saveCheckpoint();
  }

  lampDistrict(x: number, z: number): District | null {
    return districtAt(Math.floor(x / TILE), Math.floor(z / TILE));
  }

  // ---------------------------------------------------------------- save

  save(): SaveData {
    return structuredClone({
      v: 1 as const, difficulty: this.difficulty, time: this.time, x: this.player.x, z: this.player.z,
      hp: this.player.hp, story: this.story, ledger: this.ledger, spawned: [...this.spawned], puzzle: this.puzzle,
    });
  }

  saveCheckpoint() {
    if (!this.dead) this.checkpoint = this.save();
  }

  static restore(data: SaveData): World {
    const d = structuredClone(data);
    const w = new World(d.difficulty);
    w.story = d.story;
    w.ledger = d.ledger;
    w.puzzle = d.puzzle;
    w.time = d.time;
    w.player.x = d.x;
    w.player.z = d.z;
    w.player.hp = Math.max(60, d.hp);
    const f = w.story.flags;
    if (w.story.route) w.grid.open.add(w.story.route === 'charter' ? '1' : '2');
    if (f.lift) w.grid.open.add('3');
    if (f.drain_decided) for (const door of ['1', '2', '3']) w.grid.open.add(door);
    for (const g of d.spawned) {
      if (f[`${g}_cleared`]) w.spawned.add(g);
      else if (g !== 'boss') w.spawn(g); // the boss returns when you re-enter its chamber
    }
    w.checkpoint = d;
    return w;
  }
}
