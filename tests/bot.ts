// A scripted player that drives the real simulation through Chapter 1.
import { World, angleDiff, type Enemy } from '../src/sim/world.ts';
import { idleInput, type InputFrame, type Route, type Allocation } from '../src/sim/types.ts';
import { FEED_COST } from '../src/sim/puzzle.ts';

export interface Run { w: World; ticks: number; deaths: number; lowestHp: number; log: string[] }

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

function steer(w: World, input: InputFrame, goal: { x: number; z: number }) {
  const p = w.player;
  let t = goal;
  if (dist(p, goal) > 2.5 || !w.grid.lineOfSight(p.x, p.z, goal.x, goal.z)) {
    const path = w.grid.path(p.x, p.z, goal.x, goal.z);
    if (path.length) t = path.length > 1 && dist(p, path[0]) < 0.8 ? path[1] : path[0];
  }
  const d = dist(p, t) || 1;
  input.mx = (t.x - p.x) / d;
  input.mz = (t.z - p.z) / d;
  input.aim = Math.atan2(t.z - p.z, t.x - p.x);
}

function fight(w: World, n: number): InputFrame {
  const p = w.player;
  const input = idleInput(p.facing);
  const foes = w.enemies.filter((e) => e.state !== 'idle');
  const down = foes.find((e) => e.state === 'stagger' && e.kind !== 'stoker' && dist(p, e) < e.r + 2);
  const threat = (e: Enemy) => dist(p, e) + (e.kind === 'sapper' ? -2 : 0) + (e.kind === 'stoker' ? 1 : 0);
  const target = down ?? foes.sort((a, b) => threat(a) - threat(b))[0];
  const d = dist(p, target);
  input.aim = Math.atan2(target.z - p.z, target.x - p.x);

  for (const e of foes) {
    if (e.state !== 'windup' || e.t < e.dur - 0.16) continue;
    const range = e.attack === 'charge' ? 12 : e.attack === 'slam' ? 7 : e.attack === 'flask' ? 0 : 4;
    if (dist(p, e) > range) continue;
    const away = Math.atan2(p.z - e.z, p.x - e.x) + (e.attack === 'slam' ? 0 : Math.PI / 2);
    input.mx = Math.cos(away);
    input.mz = Math.sin(away);
    input.dodge = true;
    return input;
  }
  const hazard = w.flasks.find((f) => Math.hypot(p.x - f.tx, p.z - f.tz) < 2.8)
    ?? undefined;
  const fire = w.fires.find((f) => Math.hypot(p.x - f.x, p.z - f.z) < f.r + 0.3);
  const bad = hazard ? { x: hazard.tx, z: hazard.tz } : fire;
  if (bad) {
    const a = Math.atan2(p.z - bad.z, p.x - bad.x) + 0.3;
    input.mx = Math.cos(a);
    input.mz = Math.sin(a);
    return input;
  }
  if (down) { input.interact = true; return input; }
  const reach = target.r + 1.9;
  if (d > reach) steer(w, input, target);
  input.aim = Math.atan2(target.z - p.z, target.x - p.x);
  const shielded = target.kind === 'warden' && target.shieldDown <= 0 && Math.abs(angleDiff(input.aim + Math.PI, target.facing)) < 1.1;
  if ((shielded || target.kind === 'stoker' || target.kind === 'sapper') && d < 6 && w.ledger.held.clean + w.ledger.held.lantern + w.ledger.held.underbank >= w.dischargeCost() && n % 30 === 0) {
    input.discharge = true;
  } else if (d <= reach + 0.3 && n % 9 === 0) input.attack = true;
  return input;
}

export function playChapter(opts: { route: Route; drain: 'close' | 'keep'; valve: Allocation; difficulty?: 'story' | 'standard' | 'hard' }): Run {
  let w = new World(opts.difficulty ?? 'standard');
  const run: Run = { w, ticks: 0, deaths: 0, lowestHp: 100, log: [] };
  const LIMIT = 60 * 60 * 12;

  function tick(input: InputFrame) {
    w.step(input);
    w.events.length = 0;
    run.ticks++;
    run.lowestHp = Math.min(run.lowestHp, w.player.hp);
    if (run.ticks > LIMIT) {
      const left = w.enemies.map((e) => `${e.kind}:${e.state}@${e.x.toFixed(0)},${e.z.toFixed(0)}`);
      throw new Error(`bot stuck at ${w.player.x.toFixed(1)},${w.player.z.toFixed(1)} zone=${w.zone} enemies=${left} log=${run.log.join(' > ')}`);
    }
    if (w.dead) {
      run.deaths++;
      if (run.deaths > 8) throw new Error(`bot died ${run.deaths} times; log=${run.log.join(' > ')}`);
      run.log.push(`died(${w.zone})`);
      w = World.restore(w.checkpoint!);
      run.w = w;
    }
  }

  /** Walk to a point, fighting anything awake on the way, until done() is true. */
  function until(done: () => boolean, goal: () => { x: number; z: number }) {
    let n = 0;
    while (!done()) {
      n++;
      if (w.enemies.some((e) => e.state !== 'idle')) tick(fight(w, n));
      else {
        const input = idleInput();
        steer(w, input, goal());
        tick(input);
      }
    }
  }

  function talk(ch: string, pick: string[] = []) {
    const m = () => w.marker(ch);
    until(() => dist(w.player, m()) < 2.6 && !w.inCombat(), m);
    w.openDialogue(w.interactTarget()!.label.length ? entry(ch) : entry(ch));
    while (w.dialogue) {
      const choices = w.choices();
      if (!choices.length) { w.advance(); continue; }
      const i = choices.findIndex((c) => pick.some((p) => c.label.startsWith(p)));
      w.choose(i >= 0 ? i : choices.length - 1);
    }
    w.events.length = 0;
    run.log.push(`talked:${ch}`);
  }

  function entry(ch: string): string {
    const t = w.interactTarget();
    if (!t) throw new Error(`nothing to interact with near ${ch}`);
    t.act();
    const id = w.dialogue!;
    w.dialogue = null;
    return id;
  }

  talk('C', ['I\u2019ll look']);
  talk('T', ['The one', 'I\u2019ll find']);
  until(() => !!w.story.flags.tutorial_cleared, () => w.marker('C'));
  run.log.push('tutorial');
  if (opts.route === 'charter') talk('C', ['Give me the seal']);
  else talk('T', ['Show me the tunnel']);

  until(() => dist(w.player, w.marker('Q')) < 2.6 && !w.inCombat(), () => w.marker('Q'));
  run.log.push('panel');
  // Clean solution: down and around the feed.
  const solution: Record<number, number> = { 5: 0, 6: 0, 7: 1, 8: 0, 9: 0, 11: 0, 12: 0, 13: 3 };
  for (const [i, rot] of Object.entries(solution)) w.puzzle[Number(i)].rot = rot;
  const before = w.ledger.drawn.underbank;
  if (!w.commitPuzzle()) throw new Error('panel solution rejected');
  if (w.ledger.drawn.underbank - before >= FEED_COST) throw new Error('clean solution drew from the feed');

  until(() => !!w.story.flags.boss_dead && w.enemies.length === 0, () => ({ x: w.marker('B').x, z: w.marker('B').z + 5 }));
  run.log.push('boss');
  talk('I', opts.drain === 'close' ? ['Close', 'People'] : ['Leave', 'People']);
  until(() => dist(w.player, w.marker('G')) < 3.4, () => ({ x: w.marker('G').x, z: w.marker('G').z + 2.4 }));
  w.turnGreatValve(opts.valve);
  run.log.push('valve');
  return run;
}
