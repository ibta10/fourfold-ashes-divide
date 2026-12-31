// Enemy behaviour. Attacks are telegraphed, and only a few enemies may attack at once.
import { DIFFICULTY, ENEMIES } from '../content/stats.ts';
import { angleDiff } from './math.ts';
import type { AttackKind, Enemy, EnemyState, World } from './world.ts';

/** A drill under the boards: it cannot be seen, hit or bumped into. */
export const hidden = (e: Enemy) => e.state === 'burrow' || (e.state === 'windup' && e.attack === 'erupt');

function set(e: Enemy, state: EnemyState, dur = 0) {
  e.state = state;
  e.t = 0;
  e.dur = dur;
}

export function alert(w: World, e: Enemy) {
  if (e.state !== 'idle') return;
  set(e, 'chase');
  for (const o of w.enemies) if (o.state === 'idle' && Math.hypot(o.x - e.x, o.z - e.z) < 9) set(o, 'chase');
}

/** A yank on the hook spoils whatever a light enemy was winding up. */
export function interrupt(e: Enemy) {
  if (e.state === 'windup' || e.state === 'chase' || e.state === 'recover') set(e, 'recover', 0.55);
}

function turn(e: Enemy, target: number, rate: number, dt: number) {
  const d = angleDiff(target, e.facing);
  e.facing += Math.max(-rate * dt, Math.min(rate * dt, d));
}

function walk(w: World, e: Enemy, angle: number, speed: number, dt: number) {
  w.grid.move(e, Math.cos(angle) * speed * dt, Math.sin(angle) * speed * dt, e.r * 0.85);
  e.moving = 1;
}

function approach(w: World, e: Enemy, speed: number, dt: number) {
  const p = w.player;
  const d = Math.hypot(p.x - e.x, p.z - e.z);
  let tx = p.x, tz = p.z;
  if (d > 4 || !w.grid.lineOfSight(e.x, e.z, p.x, p.z)) {
    e.repath -= dt;
    if (e.repath <= 0) {
      e.path = w.grid.path(e.x, e.z, p.x, p.z);
      e.repath = 0.4 + w.random() * 0.2;
    }
    while (e.path.length > 1 && Math.hypot(e.path[0].x - e.x, e.path[0].z - e.z) < 0.9) e.path.shift();
    if (e.path.length) { tx = e.path[0].x; tz = e.path[0].z; }
  }
  walk(w, e, Math.atan2(tz - e.z, tx - e.x), speed, dt);
}

const attackers = (w: World) => w.enemies.filter((o) => !ENEMIES[o.kind].boss && (o.state === 'windup' || o.state === 'strike')).length;

function windup(w: World, e: Enemy, attack: AttackKind) {
  const s = ENEMIES[e.kind];
  const rage = e.phase === 3 ? 0.75 : 1;
  e.attack = attack;
  e.aimX = w.player.x;
  e.aimZ = w.player.z;
  // A boss coming up is big enough to need a moment longer to get clear of.
  const slow = attack === 'erupt' && s.boss ? 1.35 : 1;
  set(e, 'windup', s.windup * DIFFICULTY[w.difficulty].windup * rage * slow);
  w.emit({ t: 'windup', x: e.x, z: e.z, attack });
}

function burrow(w: World, e: Enemy) {
  set(e, 'burrow');
  e.path = [];
  e.repath = 0;
  w.emit({ t: 'burrow', x: e.x, z: e.z });
}

/** Up through the boards at the marked spot. Coming up on a breathing vent scalds it. */
function erupt(w: World, e: Enemy) {
  const s = ENEMIES[e.kind];
  const p = w.player;
  if (!w.grid.solidAt(e.aimX, e.aimZ)) { e.x = e.aimX; e.z = e.aimZ; }
  w.grid.move(e, 0.01, 0.01, e.r);
  const x = e.x, z = e.z, radius = s.boss ? 3 : 1.8;
  w.emit({ t: 'erupt', x, z, radius });
  const mouth = (px: number, pz: number) => Math.hypot(px - x, pz - z) < radius + p.r * 0.5;
  w.slipped(mouth);
  if (mouth(p.x, p.z)) w.damagePlayer(s.damage, x, z);
  const vent = w.ventNear(x, z, s.boss ? 3 : 2.2);
  if (vent && w.breath?.out) {
    set(e, 'stun', s.boss ? 2.8 : 2.4);
    e.exposed = e.dur;
    e.cd = e.dur + 0.6;
    w.emit({ t: 'scald', x: vent.x, z: vent.z });
    if (!w.story.flags.tip_scald) {
      w.story.flags.tip_scald = true;
      w.toast('Her breath scalds it where it comes up. Hit it while it is stuck!');
    }
  } else e.exposed = s.boss ? 1.4 : 1.6;
}

function strike(w: World, e: Enemy) {
  const p = w.player;
  const d = Math.hypot(p.x - e.x, p.z - e.z);
  e.hitDone = false;
  e.sx = e.x;
  e.sz = e.z;
  set(e, 'strike', { lunge: 0.22, baton: 0.18, flask: 0.15, slam: 0.25, charge: 0.7, erupt: 0.25, sweep: 0.3, hail: 0.35 }[e.attack]);
  if (e.attack === 'erupt') erupt(w, e);
  else if (e.attack === 'sweep') {
    const arc = (x: number, z: number) => Math.hypot(x - e.x, z - e.z) < 4.4 && Math.abs(angleDiff(Math.atan2(z - e.z, x - e.x), e.facing)) < 1.9;
    w.emit({ t: 'slam', x: e.x, z: e.z, radius: 4.4 });
    w.slipped(arc);
    if (arc(p.x, p.z)) w.damagePlayer(ENEMIES.sounder.damage, e.x, e.z);
  } else if (e.attack === 'hail') {
    // Loosened roof: one where the player stood, the rest scattered round it.
    for (let i = 0; i < 5; i++) {
      const a = w.random() * Math.PI * 2, r = i ? 1.6 + w.random() * 3.4 : 0;
      const x = e.aimX + Math.cos(a) * r, z = e.aimZ + Math.sin(a) * r;
      if (!w.grid.solidAt(x, z)) w.dropRock(x, z, 0.9 + i * 0.22);
    }
    w.emit({ t: 'tremor' });
  } else if (e.attack === 'lunge' || e.attack === 'charge') w.slipped(path(w, e));
  else if (e.attack === 'baton') {
    const sweep = (x: number, z: number) => Math.hypot(x - e.x, z - e.z) < 2.9 && Math.abs(angleDiff(Math.atan2(z - e.z, x - e.x), e.facing)) < 1.2;
    w.slipped(sweep);
    if (d < 2.9 && sweep(p.x, p.z)) w.damagePlayer(ENEMIES.warden.damage, e.x, e.z);
  } else if (e.attack === 'flask') {
    w.flasks.push({ sx: e.x, sz: e.z, tx: e.aimX, tz: e.aimZ, t: 0, dur: 0.95 });
    w.emit({ t: 'flask', x: e.x, z: e.z });
  } else if (e.attack === 'slam') {
    const cx = e.x + Math.cos(e.facing) * 1.4, cz = e.z + Math.sin(e.facing) * 1.4;
    w.emit({ t: 'slam', x: cx, z: cz, radius: 4.4 });
    const crater = (x: number, z: number) => Math.hypot(x - cx, z - cz) < 4.4;
    w.slipped(crater);
    if (crater(p.x, p.z)) w.damagePlayer(ENEMIES.stoker.damage, cx, cz);
    if (e.phase === 3) {
      for (let i = 0; i < 4; i++) {
        const a = e.facing + Math.PI / 4 + (i * Math.PI) / 2;
        w.fires.push({ x: cx + Math.cos(a) * 4, z: cz + Math.sin(a) * 4, r: 1.3, t: 3.5 });
      }
    }
  }
}

/** The strip of ground a lunge or charge will cross. */
function path(w: World, e: Enemy): (x: number, z: number) => boolean {
  const length = e.attack === 'lunge' ? 3.8 : 13;
  const half = e.r + w.player.r + 0.3;
  const cos = Math.cos(e.facing), sin = Math.sin(e.facing);
  const sx = e.sx, sz = e.sz;
  return (x, z) => {
    const along = (x - sx) * cos + (z - sz) * sin;
    return along > -e.r && along < length && Math.abs((z - sz) * cos - (x - sx) * sin) < half;
  };
}

function bossPhase(w: World, e: Enemy) {
  const frac = e.hp / e.maxHp;
  const phase = frac > 0.6 ? 1 : frac > 0.3 ? 2 : 3;
  if (phase <= e.phase) return;
  e.phase = phase;
  const kind = e.kind === 'stoker' ? 'tender' : 'borer';
  if (phase === 2) {
    for (const dx of [-7, 7]) {
      const x = w.grid.solidAt(e.x + dx, e.z + 3) ? e.x : e.x + dx;
      const adds = w.addEnemy(kind, e.group, x, e.z + 3);
      w.grid.move(adds, 0.01, 0.01, adds.r);
      alert(w, adds);
    }
    w.toast(e.kind === 'stoker' ? 'The casing splits. Tenders crawl out of the vents.' : 'The Sounder calls. Two drills break up through the floor.');
  } else w.toast(e.kind === 'stoker' ? 'The Stoker runs hot. It is faster now.' : 'It is drilling for her. Finish it.');
}

export function updateEnemy(w: World, e: Enemy, dt: number) {
  const s = ENEMIES[e.kind];
  const p = w.player;
  const d = Math.hypot(p.x - e.x, p.z - e.z);
  const toP = Math.atan2(p.z - e.z, p.x - e.x);
  e.cd -= dt;
  e.t += dt;
  e.flash = Math.max(0, e.flash - dt);
  e.shieldDown = Math.max(0, e.shieldDown - dt);
  e.poise = Math.max(0, e.poise - 5 * dt);
  e.reel = Math.max(0, e.reel - dt);
  e.block = Math.max(0, e.block - dt);
  e.exposed = Math.max(0, e.exposed - dt);
  e.moving = 0;
  // Knockback is covered over a few frames, so the eye can follow it.
  if (e.pushX || e.pushZ) {
    const k = Math.min(1, dt * 18);
    w.grid.move(e, e.pushX * k, e.pushZ * k, e.r);
    e.pushX *= 1 - k;
    e.pushZ *= 1 - k;
    if (Math.abs(e.pushX) + Math.abs(e.pushZ) < 0.02) e.pushX = e.pushZ = 0;
  }
  if (s.boss) bossPhase(w, e);

  switch (e.state) {
    case 'idle':
      if (d < 10 && w.grid.lineOfSight(e.x, e.z, p.x, p.z)) alert(w, e);
      return;
    case 'stagger':
    case 'stun':
    case 'recover':
      if (e.t >= e.dur) set(e, 'chase');
      return;
    case 'burrow': {
      // Travel under the boards, and come up under the player's feet or after long enough.
      approach(w, e, s.boss ? 7 : 6.5, dt);
      // The big one stays down longer, which is the time to get beside a vent.
      if ((e.t > (s.boss ? 1.6 : 0.7) && d < 2.2) || e.t > 3) {
        if (s.boss || attackers(w) < DIFFICULTY[w.difficulty].attackers) windup(w, e, 'erupt');
      }
      return;
    }
    case 'windup': {
      // Aim follows the player for most of the windup, then locks so a dodge beats it.
      if (e.t < e.dur * (e.attack === 'erupt' ? 0.55 : 0.65)) {
        e.aimX = p.x;
        e.aimZ = p.z;
        turn(e, toP, e.kind === 'warden' ? 3 : e.attack === 'sweep' ? 2.5 : 8, dt);
      }
      if (e.t >= e.dur) strike(w, e);
      return;
    }
    case 'strike': {
      if (e.attack === 'lunge' || e.attack === 'charge') {
        const speed = e.attack === 'lunge' ? 15 : 17;
        const bx = e.x, bz = e.z;
        w.grid.move(e, Math.cos(e.facing) * speed * dt, Math.sin(e.facing) * speed * dt, e.r * 0.85);
        e.moving = 1;
        if (!e.hitDone && Math.hypot(p.x - e.x, p.z - e.z) < e.r + p.r + 0.3) {
          e.hitDone = true;
          w.slipped(path(w, e)); // counts only if the player is rolling through it
          w.damagePlayer(s.damage, e.x - Math.cos(e.facing), e.z - Math.sin(e.facing));
        }
        if (e.attack === 'charge' && Math.hypot(e.x - bx, e.z - bz) < speed * dt * 0.4 && !e.hitDone) {
          set(e, 'stun', 2.2);
          w.emit({ t: 'slam', x: e.x, z: e.z, radius: 2.5 });
          w.toast('The Stoker rams the wall and reels. Now!');
          return;
        }
      }
      if (e.t >= e.dur) {
        // A lunge or charge that never touched anyone may have been dodged out of at the last moment.
        if (!e.hitDone && (e.attack === 'lunge' || e.attack === 'charge')) w.slipped(path(w, e));
        set(e, 'recover', e.attack === 'erupt' && !s.boss ? 1.4 : s.recover);
        e.cd = (e.kind === 'sapper' ? 1.8 : 0.9) + w.random() * 0.9;
      }
      return;
    }
  }

  // chase
  const sees = w.grid.lineOfSight(e.x, e.z, p.x, p.z);
  const token = attackers(w) < DIFFICULTY[w.difficulty].attackers;
  const ready = e.cd <= 0 && sees;
  if (e.kind === 'tender') {
    turn(e, toP, 8, dt);
    if (ready && token && d < 3.6) windup(w, e, 'lunge');
    else if (d > 3 || !sees) approach(w, e, s.speed, dt);
    else walk(w, e, toP + (Math.PI / 2) * e.strafe, s.speed * 0.5, dt);
  } else if (e.kind === 'warden') {
    turn(e, toP, 2.4, dt); // slow to turn: get behind the shield
    if (ready && token && d < 2.3) windup(w, e, 'baton');
    else if (d > 1.9 || !sees) approach(w, e, s.speed, dt);
  } else if (e.kind === 'sapper') {
    turn(e, toP, 6, dt);
    if (ready && token && d < 11.5) windup(w, e, 'flask');
    else if (d < 4.5 && sees) walk(w, e, toP + Math.PI + 0.5 * e.strafe, s.speed, dt);
    else if (d > 9 || !sees) approach(w, e, s.speed, dt);
    else walk(w, e, toP + (Math.PI / 2) * e.strafe, s.speed * 0.45, dt);
  } else if (e.kind === 'borer') {
    turn(e, toP, 5, dt);
    if (ready && token && d < 2.8) windup(w, e, 'lunge');
    else if (e.cd <= 0 && d > 3.6) burrow(w, e);
    else if (d > 2.2 || !sees) approach(w, e, s.speed, dt);
  } else if (e.kind === 'sounder') {
    // It takes turns: under the floor, then a sweep or a rockfall from where it came up.
    turn(e, toP, 2, dt);
    const up = e.attack === 'erupt';
    if (e.cd <= 0 && up && sees && e.phase >= 2 && (d >= 4.8 || w.random() < 0.4)) windup(w, e, 'hail');
    else if (e.cd <= 0 && up && sees && d < 4.8) windup(w, e, 'sweep');
    else if (e.cd <= 0) burrow(w, e);
    else if (d > 3) approach(w, e, s.speed * (e.phase === 3 ? 1.3 : 1), dt);
  } else {
    turn(e, toP, 2.2, dt);
    if (ready && d > 6.5) windup(w, e, 'charge');
    else if (ready && d < 5.4) windup(w, e, 'slam');
    else if (d > 2.6) approach(w, e, s.speed * (e.phase === 3 ? 1.3 : 1), dt);
  }
  if (w.random() < dt * 0.25) e.strafe *= -1;
}
