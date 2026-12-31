// A scripted player that drives the real simulation through both chapters.
import { World, angleDiff, type Enemy } from '../src/sim/world.ts';
import { hidden } from '../src/sim/ai.ts';
import { charge } from '../src/sim/ledger.ts';
import { continueToTwo, freshTwo } from '../src/sim/campaign.ts';
import { idleInput, type InputFrame, type Route, type Allocation, type Verdict, type Difficulty } from '../src/sim/types.ts';
import { FEED_COST } from '../src/sim/puzzle.ts';

export interface Run { w: World; ticks: number; deaths: number; lowestHp: number; scalds: number; log: string[] }

type Point = { x: number; z: number };
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

function steer(w: World, input: InputFrame, goal: Point) {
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

function move(input: InputFrame, angle: number) {
  input.mx = Math.cos(angle);
  input.mz = Math.sin(angle);
  return input;
}

const RANGE: Record<string, number> = { charge: 12, slam: 7, sweep: 5.5, flask: 0, hail: 0 };

function fight(w: World, n: number): InputFrame {
  const p = w.player;
  const input = idleInput(p.facing);
  const foes = w.enemies.filter((e) => e.state !== 'idle');

  // Get out of the way of whatever is about to land.
  for (const e of foes) {
    if (e.state !== 'windup') continue;
    if (e.attack === 'erupt') {
      const mouth = { x: e.aimX, z: e.aimZ };
      const radius = e.kind === 'sounder' ? 3 : 1.8;
      if (e.t < e.dur * 0.55 || dist(p, mouth) > radius + 0.6) continue;
      if (e.t > e.dur - 0.22) input.dodge = true;
      return move(input, dist(p, mouth) < 0.2 ? p.facing + Math.PI : Math.atan2(p.z - mouth.z, p.x - mouth.x));
    }
    if (e.t < e.dur - 0.16 || dist(p, e) > (RANGE[e.attack] ?? 4)) continue;
    input.dodge = true;
    return move(input, Math.atan2(p.z - e.z, p.x - e.x) + (e.attack === 'slam' || e.attack === 'sweep' ? 0 : Math.PI / 2));
  }
  const rock = w.rocks.find((k) => k.dur - k.t < 0.6 && Math.hypot(p.x - k.x, p.z - k.z) < k.r + 0.6);
  if (rock) return move(input, Math.atan2(p.z - rock.z, p.x - rock.x) + 0.2);
  const flask = w.flasks.find((f) => Math.hypot(p.x - f.tx, p.z - f.tz) < 2.8);
  const fire = w.fires.find((f) => Math.hypot(p.x - f.x, p.z - f.z) < f.r + 0.3);
  const bad = flask ? { x: flask.tx, z: flask.tz } : fire;
  if (bad) return move(input, Math.atan2(p.z - bad.z, p.x - bad.x) + 0.3);

  const seen = foes.filter((e) => !hidden(e));
  if (!seen.length) {
    // Something is under the boards. Wait for it beside a vent, so that it comes up on one.
    // A path to the vent beside us is empty, so allow for that as well.
    const vent = w.vents.filter((v) => dist(p, v) < 2.9 || w.grid.path(p.x, p.z, v.x, v.z).length).sort((a, b) => dist(p, a) - dist(p, b))[0];
    if (vent && dist(p, vent) > 2.3) steer(w, input, vent);
    return input;
  }
  const big = (e: Enemy) => e.kind === 'stoker' || e.kind === 'sounder';
  const down = seen.find((e) => e.state === 'stagger' && !big(e) && dist(p, e) < e.r + 2);
  const threat = (e: Enemy) => dist(p, e) + (e.kind === 'sapper' ? -2 : 0) + (big(e) ? 1 : 0);
  const target = down ?? seen.sort((a, b) => threat(a) - threat(b))[0];
  const d = dist(p, target);
  input.aim = Math.atan2(target.z - p.z, target.x - p.x);
  if (down) { input.interact = true; return input; }
  const reach = target.r + 1.9;
  if (d > reach) steer(w, input, target);
  input.aim = Math.atan2(target.z - p.z, target.x - p.x);
  const shielded = target.kind === 'warden' && target.shieldDown <= 0 && Math.abs(angleDiff(input.aim + Math.PI, target.facing)) < 1.1;
  if ((shielded || big(target) || target.kind === 'sapper') && d < 6 && charge(w.ledger) - w.ledger.held.clean >= w.dischargeCost() && n % 30 === 0) {
    input.discharge = true;
  } else if (d <= reach + 0.3 && n % 9 === 0) input.attack = true;
  return input;
}

/** The shared machinery: walking, fighting, talking and starting again after a death. */
function driver(start: World, limitMinutes: number) {
  const run: Run = { w: start, ticks: 0, deaths: 0, lowestHp: 100, scalds: 0, log: [] };
  const LIMIT = 60 * 60 * limitMinutes;

  function tick(input: InputFrame) {
    const w = run.w;
    w.step(input);
    run.scalds += w.events.filter((e) => e.t === 'scald').length;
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
      run.w = World.restore(w.checkpoint!);
    }
  }

  /** Walk to a point, fighting anything awake on the way, until done() is true. */
  function until(done: () => boolean, goal: () => Point) {
    let n = 0;
    while (!done()) {
      n++;
      if (run.w.enemies.some((e) => e.state !== 'idle')) tick(fight(run.w, n));
      else {
        const input = idleInput();
        steer(run.w, input, goal());
        tick(input);
      }
    }
  }

  function finishDialogue(pick: string[]) {
    const w = run.w;
    while (w.dialogue) {
      const choices = w.choices();
      if (!choices.length) { w.advance(); continue; }
      const i = choices.findIndex((c) => pick.some((p) => c.label.startsWith(p)));
      w.choose(i >= 0 ? i : choices.length - 1);
    }
    w.events.length = 0;
  }

  /** Walk up to something on the map and use it. */
  function use(point: () => Point, pick: string[] = [], reach = 2.6) {
    until(() => dist(run.w.player, point()) < reach && !run.w.inCombat(), point);
    const t = run.w.interactTarget();
    if (!t) throw new Error(`nothing to use at ${point().x},${point().z}; log=${run.log.join(' > ')}`);
    t.act();
    finishDialogue(pick);
    run.log.push(t.label);
  }

  return { run, tick, until, use, finishDialogue };
}

export function playChapter(opts: { route: Route; drain: 'close' | 'keep'; valve: Allocation; difficulty?: Difficulty }): Run {
  const { run, until, use } = driver(new World(opts.difficulty ?? 'standard'), 12);
  const at = (ch: string) => () => run.w.marker(ch);

  use(at('C'), ['I\u2019ll look']);
  use(at('T'), ['The one', 'I\u2019ll find']);
  until(() => !!run.w.story.flags.tutorial_cleared, at('C'));
  run.log.push('tutorial');
  if (opts.route === 'charter') use(at('C'), ['Give me the seal']);
  else use(at('T'), ['Show me the tunnel']);

  until(() => dist(run.w.player, run.w.marker('Q')) < 2.6 && !run.w.inCombat(), at('Q'));
  run.log.push('panel');
  // Clean solution: down and around the feed.
  const solution: Record<number, number> = { 5: 0, 6: 0, 7: 1, 8: 0, 9: 0, 11: 0, 12: 0, 13: 3 };
  for (const [i, rot] of Object.entries(solution)) run.w.puzzle[Number(i)].rot = rot;
  const before = run.w.ledger.drawn.underbank;
  if (!run.w.commitPuzzle()) throw new Error('panel solution rejected');
  if (run.w.ledger.drawn.underbank - before >= FEED_COST) throw new Error('clean solution drew from the feed');

  until(() => !!run.w.story.flags.boss_dead && run.w.enemies.length === 0, () => ({ x: run.w.marker('B').x, z: run.w.marker('B').z + 5 }));
  run.log.push('boss');
  use(at('I'), opts.drain === 'close' ? ['Close', 'People'] : ['Leave', 'People']);
  until(() => dist(run.w.player, run.w.marker('G')) < 3.4, () => ({ x: run.w.marker('G').x, z: run.w.marker('G').z + 2.4 }));
  run.w.turnGreatValve(opts.valve);
  run.log.push('valve');
  return run;
}

export interface PlanTwo {
  side: 'rope' | 'licence';
  verdict: Verdict;
  relays: 'close' | 'rip';
  freeIdris?: boolean;
  from?: World;
  difficulty?: Difficulty;
}

export function playChapterTwo(opts: PlanTwo): Run {
  const start = opts.from ? continueToTwo(opts.from) : freshTwo(opts.difficulty ?? 'standard');
  const { run, tick, until, use, finishDialogue } = driver(start, 16);
  const at = (ch: string) => () => run.w.marker(ch);
  const flag = (k: string) => !!run.w.story.flags[k];

  run.w.openDialogue(run.w.chapter.intro(run.w));
  finishDialogue([]);
  use(at('N'), ['I\u2019ll try']);

  /** Stand at a vent and draw on the out-breath only. */
  function drawUntil(done: () => boolean, vent: () => Point) {
    until(() => dist(run.w.player, vent()) < 2.3 && !run.w.inCombat(), vent);
    let n = 0;
    while (!done()) {
      if (++n > 60 * 60) throw new Error(`could not draw enough; held=${JSON.stringify(run.w.ledger.held)}`);
      const input = idleInput(Math.atan2(vent().z - run.w.player.z, vent().x - run.w.player.x));
      input.siphon = !!run.w.breath?.out && !run.w.inCombat();
      if (run.w.inCombat()) until(() => !run.w.inCombat(), vent);
      else tick(input);
    }
  }
  const nearestVent = () => run.w.ventNear(run.w.player.x, run.w.player.z, 400)!;
  drawUntil(() => flag('c2_drew'), () => run.w.grid.markers.find((m) => m.ch === 'H' && m.tz >= 30)!);
  run.log.push('drew');

  use(at('O'), ['I\u2019ll hear']);
  use(at('K'), ['I\u2019ll think']);
  until(() => flag('c2_square_cleared'), () => ({ x: 47, z: 50 }));
  run.log.push('square');
  if (opts.side === 'rope') use(at('O'), ['Go on the Reeve']);
  else use(at('K'), ['Take the Survey']);

  if (opts.freeIdris) {
    if (charge(run.w.ledger) < 20) drawUntil(() => charge(run.w.ledger) >= 20, nearestVent);
    use(at('Y'), ['Run the winch']);
    if (!flag('c2_idris_freed')) use(at('Y'), ['Run the winch']);
  }
  const relay = opts.relays === 'close' ? ['Close it'] : ['Rip the line'];
  for (const m of run.w.grid.markers.filter((q) => q.ch === 'R')) use(() => m, relay);
  if (!flag('c2_relay_w') || !flag('c2_relay_e') || !flag('c2_relay_s')) throw new Error('a relay was missed');

  if (opts.verdict === 'keepers' && !flag('c2_idris_freed')) {
    const page = run.w.grid.markers.find((q) => q.ch === 'p' && run.w.pageAt(q) === 'wright')!;
    use(() => page, [], 2);
  }
  until(() => flag('c2_boss_dead') && run.w.enemies.length === 0, () => ({ x: run.w.marker('Z').x, z: run.w.marker('Z').z + 4 }));
  run.log.push('sounder');
  until(() => dist(run.w.player, run.w.marker('J')) < 3.4, () => ({ x: run.w.marker('J').x, z: run.w.marker('J').z + 2.4 }));
  run.w.decide(opts.verdict);
  run.log.push('decided');
  return run;
}
