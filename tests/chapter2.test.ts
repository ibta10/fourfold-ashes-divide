// The rules Chapter 2 adds, and the campaign that joins the two chapters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World, migrate, type SaveData } from '../src/sim/world.ts';
import { continueToTwo, freshTwo } from '../src/sim/campaign.ts';
import { forecast } from '../src/sim/ledger.ts';
import { hidden } from '../src/sim/ai.ts';
import { TICK, idleInput, type InputFrame, type SimEvent } from '../src/sim/types.ts';
import { playChapter, playChapterTwo } from './bot.ts';

function run(w: World, seconds: number, input: InputFrame = idleInput()) {
  const seen: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds / TICK); i++) {
    w.step(input);
    seen.push(...w.events.splice(0));
  }
  return seen;
}

/** Stand on the open tile beside a vent. */
function beside(w: World, pick = (m: { tz: number }) => m.tz >= 30) {
  const v = w.grid.markers.find((m) => m.ch === 'H' && pick(m))!;
  w.player.x = v.x - 2;
  w.player.z = v.z;
  assert.ok(!w.grid.solidAt(w.player.x, w.player.z));
  return v;
}

test('fire drawn on the out-breath is free; on the in-breath she feels it', () => {
  const w = freshTwo('standard');
  beside(w);
  run(w, 2, { ...idleInput(), siphon: true });
  assert.ok(w.breath!.out);
  assert.ok(w.ledger.held.deep > 50, `drew ${w.ledger.held.deep}`);
  assert.equal(w.ledger.wake, 0);
  assert.ok(w.story.flags.c2_drew);
  w.ledger.held.deep = 0;
  run(w, 2.1); // into the in-breath
  assert.equal(w.breath!.out, false);
  run(w, 1, { ...idleInput(), siphon: true });
  assert.ok(w.ledger.wake > 5 && w.ledger.wake < 10, `wake ${w.ledger.wake}`);
});

test('a half-woken sleeper takes shorter breaths', () => {
  const calm = freshTwo('standard'), woken = freshTwo('standard');
  woken.ledger.wake = 70;
  const turns = (w: World) => run(w, 27.5).filter((e) => e.t === 'breath').length;
  assert.equal(turns(calm), 7);
  assert.equal(turns(woken), 9);
});

test('a drill under the boards cannot be hit, and is soft when it comes up', () => {
  const w = freshTwo('standard');
  const p = w.player;
  const e = w.addEnemy('borer', 'c2_square', p.x + 2, p.z);
  e.state = 'burrow';
  assert.ok(hidden(e));
  const hp = e.hp;
  run(w, 0.4, { ...idleInput(0), attack: true });
  assert.equal(e.hp, hp, 'swings pass over it');
  e.state = 'recover';
  e.dur = 5;
  e.exposed = 5;
  w.damageEnemy(e, 10, 0, p.x, p.z, 0, false);
  assert.equal(hp - e.hp, 15);
});

test('a drill comes up where the ground was marked, not where the player has got to', () => {
  const w = freshTwo('standard');
  const p = w.player;
  const e = w.addEnemy('borer', 'c2_square', p.x, p.z - 2);
  e.state = 'windup';
  e.attack = 'erupt';
  e.dur = 1;
  e.t = 0.9; // aim already locked
  e.aimX = p.x;
  e.aimZ = p.z;
  const mark = { x: p.x, z: p.z };
  p.x += 3.5;
  const events = run(w, 0.2);
  assert.ok(events.some((v) => v.t === 'erupt'));
  assert.ok(Math.hypot(e.x - mark.x, e.z - mark.z) < 0.6);
  assert.equal(p.hp, 100);
});

test('the Sounder scalds itself on a vent, but only on the out-breath', () => {
  for (const out of [true, false]) {
    const w = freshTwo('standard');
    const v = beside(w, (m) => m.tz < 9);
    const boss = w.addEnemy('sounder', 'c2_boss', v.x - 8, v.z);
    boss.state = 'windup';
    boss.attack = 'erupt';
    boss.dur = 1.35;
    boss.t = 1.3;
    boss.aimX = w.player.x;
    boss.aimZ = w.player.z;
    w.breath!.t = out ? 0.5 : 5;
    w.breath!.out = out;
    const events = run(w, 0.1);
    assert.equal(events.some((e) => e.t === 'scald'), out);
    assert.equal(boss.state, out ? 'stun' : 'strike');
  }
});

test('the bore head door shuts behind you until the Sounder stops', () => {
  const w = freshTwo('standard');
  for (const k of ['c2_met_nettle', 'c2_drew', 'c2_met_odile', 'c2_met_crake', 'c2_square_cleared', 'c2_rope', 'c2_relay_w', 'c2_relay_e', 'c2_relay_s']) w.story.flags[k] = true;
  run(w, 0.1);
  assert.ok(w.grid.open.has('5'), 'opens when the pumps are shut');
  const z = w.marker('Z');
  w.player.x = z.x;
  w.player.z = z.z + 4;
  run(w, 0.1);
  assert.ok(w.boss());
  assert.ok(!w.grid.open.has('5'), 'shut for the fight');
  w.damageEnemy(w.boss()!, 9999, 0, w.player.x, w.player.z, 0, false);
  assert.ok(w.grid.open.has('5'));
  assert.ok(w.story.flags.c2_boss_dead);
});

test('the gleaners need a clean core and someone who knows the pacing', () => {
  const w = freshTwo('standard');
  w.story.flags.c2_boss_dead = true;
  w.ledger.held.clean = 60;
  assert.equal(w.canKeep(), false);
  w.decide('keepers');
  assert.equal(w.story.verdict, null);
  w.story.pages.push('wright');
  assert.ok(w.canKeep());
  w.decide('keepers');
  assert.equal(w.story.verdict, 'keepers');
  assert.equal(w.ledger.held.clean, 20);
  w.decide('sink');
  assert.equal(w.story.verdict, 'keepers', 'decided once');
});

test('a clean core pushes her fire out of a full gauntlet', () => {
  const w = freshTwo('standard');
  w.ledger.held.deep = 100;
  const e = w.addEnemy('borer', 'c2_square', w.player.x + 1.5, w.player.z);
  e.state = 'stagger';
  e.dur = 5;
  w.interactTarget()!.act();
  assert.equal(w.ledger.held.clean, 25);
  assert.equal(w.ledger.held.deep, 75);
});

test('a version 1 save still loads', () => {
  const w = new World();
  w.story.flags.met_carrow = true;
  const old = JSON.parse(JSON.stringify(w.save()));
  old.v = 1;
  delete old.chapter;
  delete old.ledger.held.deep;
  delete old.ledger.deep;
  delete old.ledger.wake;
  delete old.story.verdict;
  delete old.story.past;
  delete old.story.rep.gleaner;
  const data = migrate(old) as SaveData;
  assert.equal(data.v, 2);
  assert.equal(data.chapter, 1);
  const back = World.restore(data);
  assert.ok(back.story.flags.met_carrow);
  assert.equal(back.ledger.held.deep, 0);
  assert.equal(migrate({ ...old, v: 9 }), null);
});

test('Chapter 1 is carried into Chapter 2', () => {
  const first = playChapter({ route: 'underbank', drain: 'close', valve: 'lantern' }).w;
  first.story.upgrades.push('coil');
  const night = forecast(first.ledger, 'lantern');
  const w = continueToTwo(first);
  assert.equal(w.chapter.id, 2);
  assert.deepEqual(w.story.past, { ending: 'lantern', lantern: night.lantern.level, underbank: night.underbank.level, drainClosed: true });
  assert.equal(w.story.ending, null);
  assert.equal(w.story.salvage, first.story.salvage);
  assert.deepEqual(w.story.upgrades, ['coil']);
  assert.equal(w.story.route, 'underbank');
  assert.equal(w.ledger.wake, 30, 'the closed drain has left her stirring');
  assert.equal(w.ledger.held.clean, Math.max(0, first.ledger.held.clean - night.cleanUsed));
  assert.equal(w.chapter.intro(w), 'c2_intro_closed');
  const back = World.restore(JSON.parse(JSON.stringify(w.save())));
  assert.equal(back.chapter.id, 2);
  assert.deepEqual(back.story.past, w.story.past);
});

for (const plan of [
  { side: 'rope', verdict: 'cut', relays: 'close' },
  { side: 'licence', verdict: 'sink', relays: 'rip' },
  { side: 'rope', verdict: 'keepers', relays: 'close', freeIdris: true },
  { side: 'licence', verdict: 'keepers', relays: 'close' },
] as const) {
  test(`bot finishes Chapter 2 (${plan.side}, relays ${plan.relays}, ${plan.verdict})`, (t) => {
    const r = playChapterTwo(plan);
    assert.equal(r.w.story.verdict, plan.verdict);
    const end = r.w.chapter.epilogue(r.w);
    assert.ok(end.lines.length >= 5);
    t.diagnostic(`game time ${(r.ticks / 60).toFixed(0)}s, deaths ${r.deaths}, lowest hp ${r.lowestHp.toFixed(0)}, wake ${r.w.ledger.wake.toFixed(0)}, ending "${end.title}"`);
  });
}

test('bot plays the whole campaign from a finished Chapter 1', () => {
  const first = playChapter({ route: 'charter', drain: 'keep', valve: 'split' }).w;
  const r = playChapterTwo({ side: 'licence', verdict: 'cut', relays: 'close', from: first });
  assert.equal(r.w.story.verdict, 'cut');
  assert.ok(r.w.story.flags.bette_done === first.story.flags.bette_done);
});
