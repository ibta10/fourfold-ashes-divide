import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAPTERS } from '../src/chapters/index.ts';
import { epilogue } from '../src/content/lore.ts';
import { Grid } from '../src/sim/grid.ts';
import { addClean, forecast, newLedger, siphon, spend } from '../src/sim/ledger.ts';
import { flow, mask, newPuzzle } from '../src/sim/puzzle.ts';
import { World } from '../src/sim/world.ts';
import { idleInput } from '../src/sim/types.ts';
import { playChapter } from './bot.ts';

for (const chapter of Object.values(CHAPTERS)) {
  test(`chapter ${chapter.id}: map rows are even and every point of interest is reachable`, () => {
    assert.ok(chapter.rows.every((r) => r.length === 48), 'all rows are 48 tiles');
    const g = new Grid(chapter.rows);
    for (const d of '12345') g.open.add(d);
    const start = g.markers.find((m) => m.ch === 'X')!;
    for (const m of g.markers) {
      if (m.ch === 'X' || '12345'.includes(m.ch)) continue;
      const path = g.path(start.x, start.z, m.x, m.z);
      assert.ok(path.length > 0, `cannot reach '${m.ch}' at tile ${m.tx},${m.tz}`);
      const end = path[path.length - 1];
      assert.ok(Math.hypot(end.x - m.x, end.z - m.z) <= 3, `path to '${m.ch}' at ${m.tx},${m.tz} ends too far away`);
    }
  });

  test(`chapter ${chapter.id}: every page is placed on the map and can be read`, () => {
    const w = new World('standard', chapter.id);
    for (const m of w.grid.markers.filter((q) => q.ch === 'p')) {
      w.player.x = m.x;
      w.player.z = m.z;
      w.interactTarget()!.act();
    }
    assert.deepEqual([...w.story.pages].sort(), chapter.pages.map((p) => p.id).sort());
  });

  test(`chapter ${chapter.id}: dialogue always leads to real nodes`, () => {
    for (const [id, n] of Object.entries(chapter.nodes)) {
      for (const next of [n.next, ...(n.choices ?? []).map((c) => c.next)]) {
        if (next) assert.ok(chapter.nodes[next], `${id} links to missing node ${next}`);
      }
    }
    // Whatever the story flags say, talking to someone opens a node that exists.
    const w = new World('standard', chapter.id);
    const flags = new Set<string>();
    for (const n of Object.values(chapter.nodes)) for (const c of n.choices ?? []) c.do?.(w);
    for (const n of Object.values(chapter.nodes)) n.do?.(w);
    for (const k of Object.keys(w.story.flags)) flags.add(k);
    for (const k of ['tutorial_cleared', 'drain_decided', 'boss_dead', 'c2_drew', 'c2_square_cleared', 'c2_boss_dead', 'patrol_tag']) flags.add(k);
    const list = [...flags];
    const ask = [...Object.keys(chapter.npcs), ...(chapter.id === 1 ? ['D'] : [])];
    for (let i = 0; i < 600; i++) {
      w.story.flags = Object.fromEntries(list.map((k) => [k, w.random() < 0.5]));
      for (const ch of ask) {
        const node = chapter.entryNode(ch, w);
        assert.ok(chapter.nodes[node], `'${ch}' opens missing node ${node}`);
      }
    }
    assert.ok(chapter.nodes[chapter.intro(w)]);
  });
}

test('lift puzzle has both a costly and a clean solution and starts unsolved', () => {
  assert.equal(flow(newPuzzle()).solved, false);
  const cells = newPuzzle();
  const pieces = cells.map((c, i) => (c.kind === 'none' ? -1 : i)).filter((i) => i >= 0);
  let clean = 0, costly = 0;
  const search = (k: number) => {
    if (k === pieces.length) {
      const r = flow(cells);
      if (r.solved) r.fed ? costly++ : clean++;
      return;
    }
    const c = cells[pieces[k]];
    const seen = new Set<number>();
    for (let rot = 0; rot < 4; rot++) {
      c.rot = rot;
      if (seen.has(mask(c))) continue;
      seen.add(mask(c));
      search(k + 1);
    }
  };
  search(0);
  assert.ok(clean > 0, 'a clean solution exists');
  assert.ok(costly > 0, 'a feed solution exists');
});

test('the ledger remembers where charge came from', () => {
  const l = newLedger();
  assert.equal(siphon(l, 'underbank', 30, 100), 30);
  addClean(l, 20, 100);
  assert.ok(spend(l, 40));
  assert.equal(Math.round(l.held.underbank), 0);
  assert.equal(Math.round(l.held.clean), 10);
  assert.equal(l.drawn.underbank, 30, 'spending does not erase the draw');
});

test('great valve forecasts', () => {
  const l = newLedger();
  assert.deepEqual([forecast(l, 'split').lantern.level, forecast(l, 'split').underbank.level], ['thin', 'thin']);
  assert.deepEqual([forecast(l, 'lantern').lantern.level, forecast(l, 'lantern').underbank.level], ['warm', 'dark']);
  addClean(l, 20, 100);
  assert.deepEqual([forecast(l, 'split').lantern.level, forecast(l, 'split').underbank.level], ['warm', 'warm'], 'clean charge can save both');
  siphon(l, 'lantern', 80, 100);
  spend(l, 80);
  assert.notEqual(forecast(l, 'split').lantern.level, 'warm', 'drawing from a line has a cost');
});

test('save and restore keeps story, ledger and doors', () => {
  const w = new World();
  w.story.flags.met_carrow = true;
  w.chooseRoute('underbank');
  w.ledger.drawn.lantern = 12;
  const back = World.restore(JSON.parse(JSON.stringify(w.save())));
  assert.equal(back.story.route, 'underbank');
  assert.equal(back.ledger.drawn.lantern, 12);
  assert.ok(back.grid.open.has('2'));
  assert.ok(back.enemies.some((e) => e.group === 'back'));
});

test('standing still in a fight gets you hurt; a dodge has invulnerability', () => {
  const w = new World();
  const e = w.addEnemy('tender', 'tutorial', w.player.x, w.player.z - 3);
  e.state = 'chase';
  e.cd = 0;
  for (let i = 0; i < 240; i++) w.step(idleInput());
  assert.ok(w.player.hp < 100, 'tender lands hits');
  const hp = w.player.hp;
  w.step({ ...idleInput(), dodge: true });
  w.damagePlayer(50, 0, 0);
  assert.equal(w.player.hp, hp);
});

/** A world with the player in open ground, and a direction with room in front. */
function arena() {
  const w = new World();
  const m = w.marker('C');
  w.player.x = m.x;
  w.player.z = m.z + 3;
  w.story.flags.tutorial_cleared = true; // keep scripted spawns out of the way
  const open = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => (i * Math.PI) / 4).find((a) => {
    const far = { x: w.player.x + Math.cos(a) * 7, z: w.player.z + Math.sin(a) * 7 };
    return w.grid.lineOfSight(w.player.x, w.player.z, far.x, far.z);
  });
  assert.ok(open !== undefined, 'the test needs open ground');
  return { w, a: open };
}

function run(w: World, steps: number, input = idleInput()) {
  const seen: string[] = [];
  for (let i = 0; i < steps; i++) {
    w.step(input);
    seen.push(...w.events.splice(0).map((e) => e.t));
  }
  return seen;
}

test('a fresh strike after a dodge hooks an enemy and drags it in', () => {
  const { w, a } = arena();
  const p = w.player;
  const push = { ...idleInput(a), mx: Math.cos(a), mz: Math.sin(a) };
  w.step({ ...push, dodge: true });
  run(w, 13, push);
  assert.equal(p.dash, null);
  const e = w.addEnemy('tender', 'tutorial', p.x + Math.cos(a) * 3, p.z + Math.sin(a) * 3);
  e.state = 'windup';
  e.dur = 5;
  e.facing = a + Math.PI;
  const before = Math.hypot(e.x - p.x, e.z - p.z);
  w.step({ ...idleInput(a), attack: true, strike: true });
  assert.equal(p.swing?.step, 3, 'the press became a hook pull');
  assert.ok(run(w, 30, idleInput(a)).includes('hooked'));
  assert.ok(Math.hypot(e.x - p.x, e.z - p.z) < before - 0.8, 'it was dragged closer');
  assert.ok(e.hp < e.maxHp);
  assert.notEqual(e.state, 'windup', 'the yank spoils a tender\u2019s wind-up');
});

test('a held button does not hook, and the pull opens a Warden\u2019s guard', () => {
  const { w, a } = arena();
  const p = w.player;
  w.step({ ...idleInput(a), dodge: true, mx: Math.cos(a), mz: Math.sin(a) });
  run(w, 13, idleInput(a));
  w.step({ ...idleInput(a), attack: true });
  assert.equal(p.swing?.step, 0, 'holding the button gives an ordinary strike');
  run(w, 60);
  const e = w.addEnemy('warden', 'tutorial', p.x + Math.cos(a) * 2.4, p.z + Math.sin(a) * 2.4);
  e.state = 'stun';
  e.dur = 0.01;
  e.facing = a + Math.PI;
  e.cd = 10;
  w.step({ ...idleInput(a), attack: true, strike: true });
  run(w, 30);
  assert.equal(e.hp, e.maxHp, 'the shield blocks an ordinary strike');
  w.step({ ...idleInput(a), dodge: true, mx: -Math.cos(a), mz: -Math.sin(a) });
  run(w, 13);
  e.x = p.x + Math.cos(a) * 2.4;
  e.z = p.z + Math.sin(a) * 2.4;
  e.facing = a + Math.PI;
  w.step({ ...idleInput(a), attack: true, strike: true });
  run(w, 20);
  assert.ok(e.hp < e.maxHp, 'the pull gets through');
  assert.ok(e.shieldDown > 1.5);
});

test('a last-moment dodge out of an attack earns a counter', () => {
  const { w, a } = arena();
  const p = w.player;
  const e = w.addEnemy('warden', 'tutorial', p.x + Math.cos(a) * 2, p.z + Math.sin(a) * 2);
  Object.assign(e, { state: 'windup', attack: 'baton', dur: 0.7, t: 0.62, facing: a + Math.PI });
  const hp = p.hp;
  w.step({ ...idleInput(a), dodge: true, mx: -Math.cos(a), mz: -Math.sin(a) });
  const seen = run(w, 10);
  assert.ok(seen.includes('evade'));
  assert.equal(p.hp, hp);
  assert.ok(p.counter > 0);

  // An early dodge, or one that was never in danger, earns nothing.
  const other = arena();
  const far = other.w.addEnemy('warden', 'tutorial', other.w.player.x + Math.cos(other.a) * 6, other.w.player.z + Math.sin(other.a) * 6);
  Object.assign(far, { state: 'windup', attack: 'baton', dur: 0.7, t: 0.62, facing: other.a + Math.PI });
  other.w.step({ ...idleInput(other.a), dodge: true, mx: -Math.cos(other.a), mz: -Math.sin(other.a) });
  assert.ok(!run(other.w, 10).includes('evade'));
});

test('a lunge that already landed earns no counter, one dodged through does', () => {
  const lunge = () => {
    const { w, a } = arena();
    const p = w.player;
    const e = w.addEnemy('tender', 'tutorial', p.x + Math.cos(a) * 1.5, p.z + Math.sin(a) * 1.5);
    Object.assign(e, { state: 'strike', attack: 'lunge', dur: 0.22, t: 0, facing: a + Math.PI, sx: e.x, sz: e.z, hitDone: false });
    return { w, p, away: { ...idleInput(a), mx: -Math.cos(a), mz: -Math.sin(a) } };
  };

  const hit = lunge();
  run(hit.w, 1);
  assert.ok(hit.p.hp < 100, 'the lunge lands');
  hit.w.step({ ...hit.away, dodge: true });
  assert.ok(!run(hit.w, 30, hit.away).includes('evade'), 'dodging after the blow is too late');
  assert.equal(hit.p.counter, 0);

  const through = lunge();
  through.w.step({ ...through.away, mx: -through.away.mx, mz: -through.away.mz, dodge: true });
  assert.ok(run(through.w, 30).includes('evade'), 'rolling through the lunge counts');
  assert.equal(through.p.hp, 100);
});

test('knockback is spread over several frames and covers its full distance', () => {
  const { w, a } = arena();
  const p = w.player;
  const e = w.addEnemy('tender', 'tutorial', p.x + Math.cos(a) * 3, p.z + Math.sin(a) * 3);
  e.state = 'stun';
  e.dur = 100;
  const start = { x: e.x, z: e.z };
  w.damageEnemy(e, 1, 0, p.x, p.z, 0.9, true);
  run(w, 1);
  const first = Math.hypot(e.x - start.x, e.z - start.z);
  assert.ok(first > 0.1 && first < 0.5, `moved ${first} in one step`);
  run(w, 30);
  assert.ok(Math.abs(Math.hypot(e.x - start.x, e.z - start.z) - 0.9) < 0.05);
});

for (const plan of [
  { route: 'charter', drain: 'keep', valve: 'split' },
  { route: 'underbank', drain: 'close', valve: 'lantern' },
] as const) {
  test(`bot finishes Chapter 1 (${plan.route} route, drain ${plan.drain}, ${plan.valve} valve)`, (t) => {
    const run = playChapter(plan);
    assert.equal(run.w.story.ending, plan.valve);
    const end = epilogue(run.w.story, run.w.ledger);
    assert.ok(end.lines.length >= 4);
    t.diagnostic(`game time ${(run.ticks / 60).toFixed(0)}s, deaths ${run.deaths}, lowest hp ${run.lowestHp.toFixed(0)}, cores ${run.w.ledger.cores}, ending "${end.title}"`);
  });
}
