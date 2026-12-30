import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAP_ROWS } from '../src/content/map.ts';
import { NODES } from '../src/content/dialogue.ts';
import { PAGES, epilogue } from '../src/content/lore.ts';
import { Grid } from '../src/sim/grid.ts';
import { addClean, forecast, newLedger, siphon, spend } from '../src/sim/ledger.ts';
import { flow, mask, newPuzzle } from '../src/sim/puzzle.ts';
import { World } from '../src/sim/world.ts';
import { idleInput } from '../src/sim/types.ts';
import { playChapter } from './bot.ts';

test('map rows are even and every point of interest is reachable', () => {
  assert.ok(MAP_ROWS.every((r) => r.length === 48), 'all rows are 48 tiles');
  const g = new Grid(MAP_ROWS);
  for (const d of ['1', '2', '3']) g.open.add(d);
  const start = g.markers.find((m) => m.ch === 'X')!;
  for (const m of g.markers) {
    if (m.ch === 'X' || '123'.includes(m.ch)) continue;
    const path = g.path(start.x, start.z, m.x, m.z);
    assert.ok(path.length > 0, `cannot reach '${m.ch}' at tile ${m.tx},${m.tz}`);
    const end = path[path.length - 1];
    assert.ok(Math.hypot(end.x - m.x, end.z - m.z) <= 3, `path to '${m.ch}' at ${m.tx},${m.tz} ends too far away`);
  }
});

test('every ledger page is placed on the map and can be read', () => {
  const w = new World();
  for (const m of w.grid.markers.filter((q) => q.ch === 'p')) {
    w.player.x = m.x;
    w.player.z = m.z;
    w.interactTarget()!.act();
  }
  assert.deepEqual([...w.story.pages].sort(), PAGES.map((p) => p.id).sort());
});

test('dialogue links all point at real nodes', () => {
  for (const [id, n] of Object.entries(NODES)) {
    for (const next of [n.next, ...(n.choices ?? []).map((c) => c.next)]) {
      if (next) assert.ok(NODES[next], `${id} links to missing node ${next}`);
    }
  }
});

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
