// Chapter 2, "The hanging town": its story beats and what can be used.
import { MAP2_ROWS, SPAWN_REGIONS_2, ZONES_2 } from '../content/map2.ts';
import { NODES_2, entryNode2 } from '../content/dialogue2.ts';
import { PAGES_2, epilogue2 } from '../content/lore2.ts';
import { UPGRADES } from '../content/stats.ts';
import { alert } from '../sim/ai.ts';
import { charge } from '../sim/ledger.ts';
import type { Marker } from '../sim/grid.ts';
import { TILE, type UpgradeId } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import type { Chapter } from './chapter.ts';

const RELAYS = ['w', 'e', 's'] as const;
export type RelayId = (typeof RELAYS)[number];
export const relayId = (m: Marker): RelayId => (m.tx < 10 ? 'w' : m.tx > 38 ? 'e' : 's');
const relaysShut = (w: World) => RELAYS.filter((id) => w.story.flags[`c2_relay_${id}`]).length;

const relayMarkers = (w: World) => w.grid.markers.filter((m) => m.ch === 'R');
const landingVent = (w: World) => w.grid.markers.find((m) => m.ch === 'H' && m.tz >= 30)!;

export const CHAPTER_TWO: Chapter = {
  id: 2,
  title: 'The Hanging Town',
  rows: MAP2_ROWS,
  zones: ZONES_2,
  spawnRegions: SPAWN_REGIONS_2,
  npcs: { N: 'Nettle', O: 'Reeve Marrow', K: 'Surveyor Crake', Y: 'Idris' },
  nodes: NODES_2,
  entryNode: entryNode2,
  intro: (w) => (w.story.past?.drainClosed ? 'c2_intro_closed' : 'c2_intro_open'),
  pages: PAGES_2,
  bossName: 'The Sounder',
  bench: { title: 'The Survey stores', items: ['coil', 'hook', 'bellows', 'cell', 'reed', 'barb', 'coat'] },

  spawns(w, marker) {
    const f = w.story.flags;
    // A drill whose pump is shut stays still. Each side of the quarrel brings its own guards.
    if (marker === 'b') return f.c2_pumps_shut ? null : 'borer';
    if (marker === 'w') return f.c2_rope ? 'warden' : null;
    if (marker === 's') return f.c2_licence ? 'sapper' : null;
    return marker === 'Z' ? 'sounder' : null;
  },

  triggers(w) {
    const f = w.story.flags;
    if (f.c2_met_odile && f.c2_met_crake && !f.c2_square_cleared && !w.spawned.has('c2_square')) {
      w.spawn('c2_square');
      for (const e of w.enemies) if (e.group === 'c2_square') alert(w, e);
      w.toast('The planks in the Rope Square buckle. Something is drilling up from underneath!');
      w.toast('A drill under the boards cannot be hit. Step out of the ring where it comes up, then strike while it is stuck.');
    }
    if (!f.c2_pumps_shut && relaysShut(w) === RELAYS.length) {
      f.c2_pumps_shut = true;
      for (const e of [...w.enemies]) if (e.kind === 'borer') w.still(e);
      w.openDoor('5', 'The last pump winds down. The drills go still, and the bore head door swings loose.');
    }
    const [x0, z0, x1, z1] = SPAWN_REGIONS_2.c2_boss;
    const tx = w.player.x / TILE, tz = w.player.z / TILE;
    if (f.c2_pumps_shut && !f.c2_boss_dead && !w.spawned.has('c2_boss') && tx > x0 && tx < x1 && tz > z0 && tz < z1) {
      w.spawn('c2_boss');
      for (const e of w.enemies) if (e.group === 'c2_boss') alert(w, e);
      // The fight stays in the bore head, where the vents are.
      w.grid.open.delete('5');
      w.emit({ t: 'door' });
      w.emit({ t: 'bossStart' });
      w.toast('The Sounder. Crake built it to listen for her, and it is still listening.');
      w.toast('Make it come up on a vent while she breathes out.');
    }
  },

  cleared(w, group) {
    if (group === 'c2_square') w.toast('The square is quiet. The Reeve and the Surveyor both want a word.');
  },

  interact(w, m) {
    const f = w.story.flags;
    switch (m.ch) {
      case 'a': return { label: 'Open the Survey stores', act: () => w.openBench() };
      case 'R': {
        const id = relayId(m);
        return f[`c2_relay_${id}`] ? null : { label: 'Work the relay pump', act: () => w.openDialogue(`relay_${id}`) };
      }
      case 'J':
        return {
          label: f.c2_boss_dead && !w.story.verdict ? 'Decide what happens to the Line' : 'Look down the bore',
          reach: 3.6,
          act: () => {
            if (f.c2_boss_dead && !w.story.verdict) w.emit({ t: 'boreChoice' });
            else w.toast(w.story.verdict ? 'It is decided.' : 'The drill string goes down into the dark. Something down there is still listening.');
          },
        };
      default: return null;
    }
  },

  doorHint: (door) => (door === '4'
    ? 'The gallery gate is chained. Somebody has to vouch for you before it opens.'
    : 'Pressure from the relay pumps holds the bore head door shut.'),

  defeated(w, e) {
    if (e.kind !== 'sounder') return;
    w.story.flags.c2_boss_dead = true;
    for (const o of [...w.enemies]) if (o.group === e.group) w.still(o);
    w.grid.open.add('5');
    w.emit({ t: 'door' });
    w.toast('The Sounder folds around its horn and stops. For the first time in days, nothing is drilling.');
  },

  dialogueClosed() {},

  // The roof of the galleries comes loose once she is stirring.
  update(w, dt) {
    const wake = w.ledger.wake;
    if (wake < 35 || w.story.verdict || (w.zone !== 'The Galleries' && w.zone !== 'The Bore Head')) return;
    w.tremorCd -= dt;
    if (w.tremorCd > 0) return;
    w.tremorCd = wake >= 70 ? 3.5 : 6;
    const a = w.random() * Math.PI * 2, r = w.random() * 3;
    const x = w.player.x + Math.cos(a) * r, z = w.player.z + Math.sin(a) * r;
    if (w.grid.solidAt(x, z)) return;
    w.dropRock(x, z);
    w.emit({ t: 'tremor' });
    if (!w.story.flags.tip_rocks) {
      w.story.flags.tip_rocks = true;
      w.toast('The roof is coming loose. Stay out of the marked circles.');
    }
  },

  prompt: () => null,

  restore(w) {
    const f = w.story.flags;
    if (f.c2_rope || f.c2_licence) w.grid.open.add('4');
    if (f.c2_pumps_shut) w.grid.open.add('5');
  },

  finished: (w) => w.story.verdict !== null,

  objective(w) {
    const f = w.story.flags;
    if (!f.c2_met_nettle) return 'Speak to the rope-runner at the lift landing.';
    if (!f.c2_drew) return 'Draw from the vent on the landing while she breathes out.';
    if (!f.c2_met_odile || !f.c2_met_crake) {
      if (!f.c2_met_odile && !f.c2_met_crake) return 'Hear out Reeve Marrow in Underhang and Surveyor Crake in the Survey Camp.';
      return !f.c2_met_odile ? 'Hear out Reeve Marrow in Underhang.' : 'Hear out Surveyor Crake in the Survey Camp.';
    }
    if (!f.c2_square_cleared) return 'Stop the drills in the Rope Square.';
    if (!f.c2_rope && !f.c2_licence) return 'Choose how to go in: the Reeve\u2019s ropes or the Surveyor\u2019s licence.';
    if (!f.c2_pumps_shut) return `Shut the relay pumps in the galleries (${relaysShut(w)}/3).`;
    if (!f.c2_boss_dead) {
      return w.spawned.has('c2_boss') ? 'Stop the Sounder. Make it come up on a vent while she breathes out.' : 'Go through to the bore head.';
    }
    if (!w.story.verdict) return 'Decide what happens to the Long Line.';
    return 'The Line is decided.';
  },

  sideQuests(w) {
    const f = w.story.flags;
    if (f.c2_idris_freed || f.c2_boss_dead || (!f.c2_rope && !f.c2_licence)) return [];
    return [f.c2_idris_met ? 'Idris: the winch needs 20 charge.' : 'Find Idris, the second surveyor, in the galleries.'];
  },

  targets(w) {
    const f = w.story.flags;
    const at = (ch: string) => w.marker(ch);
    if (!f.c2_met_nettle) return [at('N')];
    if (!f.c2_drew) return [landingVent(w)];
    if (!f.c2_met_odile || !f.c2_met_crake) return [...(f.c2_met_odile ? [] : [at('O')]), ...(f.c2_met_crake ? [] : [at('K')])];
    if (!f.c2_square_cleared) return w.enemies.filter((e) => e.group === 'c2_square');
    if (!f.c2_rope && !f.c2_licence) return [at('O'), at('K')];
    if (!f.c2_pumps_shut) return relayMarkers(w).filter((m) => !f[`c2_relay_${relayId(m)}`]);
    if (!f.c2_boss_dead) return [w.boss() ?? at('Z')];
    if (!w.story.verdict) return [at('J')];
    return [];
  },

  hasNews(w, ch) {
    const f = w.story.flags;
    const choosing = !!f.c2_square_cleared && !f.c2_rope && !f.c2_licence;
    switch (ch) {
      case 'N': return !f.c2_met_nettle;
      case 'O': return !!f.c2_drew && (!f.c2_met_odile || choosing);
      case 'K': return !!f.c2_drew && (!f.c2_met_crake || choosing);
      case 'Y': return !f.c2_idris_freed && (!f.c2_idris_met || charge(w.ledger) >= 20);
      case 'a': return CHAPTER_TWO.bench.items.some((id: UpgradeId) => !w.story.upgrades.includes(id) && w.story.salvage >= UPGRADES[id].cost);
      default: return false;
    }
  },

  epilogue: (w) => epilogue2(w.story, w.ledger),
};
