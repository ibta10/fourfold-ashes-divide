// Chapter 1, "The longest night": its story beats and what can be used.
import { MAP_ROWS, SPAWN_REGIONS, ZONES } from '../content/map.ts';
import { NODES, entryNode } from '../content/dialogue.ts';
import { PAGES, epilogue } from '../content/lore.ts';
import { UPGRADES } from '../content/stats.ts';
import { alert } from '../sim/ai.ts';
import { charge } from '../sim/ledger.ts';
import { TILE, type EnemyKind, type UpgradeId } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import type { Chapter } from './chapter.ts';

const SPAWNS: Record<string, EnemyKind> = { t: 'tender', w: 'warden', s: 'sapper', B: 'stoker' };

const DOOR_HINTS: Record<string, string> = {
  '1': 'Barred. Only the Magistrate\u2019s seal opens this gate.',
  '2': 'A bolted hatch. The Underbank would have to let you in.',
  '3': 'The lift gate has no pressure. The panel beside it might give it some.',
};

function rideLift(w: World) {
  const g = w.marker('G');
  w.player.x = g.x + 1;
  w.player.z = g.z + 3.2;
  for (const d of ['1', '2', '3']) w.grid.open.add(d);
  w.toast('You ride the service lift back up to Junction Yard.');
}

export const CHAPTER_ONE: Chapter = {
  id: 1,
  title: 'The Longest Night',
  rows: MAP_ROWS,
  zones: ZONES,
  spawnRegions: SPAWN_REGIONS,
  npcs: { C: 'Magistrate Carrow', T: 'Foreman Tamm', F: 'Nan Ferro', M: 'Bette', W: 'Warden Cass', I: 'Brother Ilex' },
  nodes: NODES,
  entryNode,
  intro: () => 'intro',
  pages: PAGES,
  bossName: 'The Stoker',
  bench: { title: 'Nan Ferro\u2019s bench', items: ['coil', 'hook', 'bellows', 'cell'] },

  spawns: (_w, marker) => SPAWNS[marker] ?? null,

  triggers(w) {
    const f = w.story.flags;
    if (f.met_carrow && f.met_tamm && !f.tutorial_cleared && !w.spawned.has('tutorial')) {
      w.spawn('tutorial');
      for (const e of w.enemies) alert(w, e);
      w.toast('Two tenders tear loose from the yard main!');
      w.toast('Strike with the hook and dodge the red markings. When a machine reels, press E (Use) to take its core.');
      w.toast('Strike just after a dodge to hook an enemy and drag it in.');
    }
    const [x0, z0, x1, z1] = SPAWN_REGIONS.boss;
    const tx = w.player.x / TILE, tz = w.player.z / TILE;
    if (f.lift && !f.boss_dead && !w.spawned.has('boss') && tx > x0 && tx < x1 && tz > z0 && tz < z1) {
      w.spawn('boss');
      for (const e of w.enemies) alert(w, e);
      w.emit({ t: 'bossStart' });
      w.toast('Brother Ilex: "Don\u2019t wake her engine!"');
    }
  },

  cleared(w, group) {
    if (group === 'tutorial') w.toast('The yard is quiet. Speak to Carrow or Tamm about a way in.');
  },

  interact(w, m) {
    const f = w.story.flags;
    switch (m.ch) {
      case 'D': return { label: 'Examine the drain wheel', act: () => w.openDialogue(entryNode('D', w)) };
      case 'G':
        return {
          label: 'Take hold of the Great Valve',
          reach: 3.6,
          act: () => {
            if (f.drain_decided && !w.story.ending) w.emit({ t: 'greatValve' });
            else w.toast('The Great Valve is pinned until the leak below is dealt with.');
          },
        };
      case 'Q': return f.lift ? null : { label: 'Work the lift panel', act: () => w.emit({ t: 'puzzle' }) };
      case 'k':
        return f.patrol_tag ? null : {
          label: 'Pick up the Warden tag',
          reach: 2.4,
          act: () => { f.patrol_tag = true; w.toast('A Warden tag stamped PELL. The chain is scorched.'); },
        };
      default: return null;
    }
  },

  doorHint: (door) => DOOR_HINTS[door],

  defeated(w, e) {
    if (e.kind !== 'stoker') return;
    w.story.flags.boss_dead = true;
    w.toast('The Stoker\u2019s core drops into your gauntlet. The pump goes quiet.');
  },

  dialogueClosed(w, node) {
    if (node === 'ilex_closed' || node === 'ilex_open') rideLift(w);
  },

  update() {},
  prompt: () => null,

  restore(w) {
    const f = w.story.flags;
    if (w.story.route) w.grid.open.add(w.story.route === 'charter' ? '1' : '2');
    if (f.lift) w.grid.open.add('3');
    if (f.drain_decided) for (const door of ['1', '2', '3']) w.grid.open.add(door);
  },

  finished: (w) => w.story.ending !== null,

  objective(w) {
    const s = w.story, f = s.flags;
    if (!f.met_carrow || !f.met_tamm) {
      const who = !f.met_carrow && !f.met_tamm ? 'Magistrate Carrow and Foreman Tamm' : !f.met_carrow ? 'Magistrate Carrow' : 'Foreman Tamm';
      return `Hear out ${who} at the Great Valve.`;
    }
    if (!f.tutorial_cleared) return 'A tender has gone wild in the yard. Put it down.';
    if (!s.route) return 'Pick your way in: Carrow\u2019s seal (front gate) or Tamm\u2019s tunnel (Underbank).';
    if (!f.lift) return 'Get into the Pump House and route pressure to the lift.';
    if (!f.boss_dead) return 'Go down into the Deep Pump.';
    if (!f.drain_decided) return 'Speak with Brother Ilex at the drain wheel.';
    if (!s.ending) return 'Return to the Great Valve and decide who stays warm.';
    return 'The night is over.';
  },

  sideQuests(w) {
    const f = w.story.flags;
    const out: string[] = [];
    if (f.bette_met && !f.bette_done) out.push('A lamp for a birth: bring Bette 20 charge.');
    if (f.cass_met && !f.patrol_returned) {
      out.push(f.patrol_tag ? 'Missing patrol: take Pell\u2019s tag to Warden Cass.' : 'Missing patrol: search the Pump House for Warden Pell.');
    }
    return out;
  },

  targets(w) {
    const f = w.story.flags;
    const at = (ch: string) => w.marker(ch);
    if (!f.met_carrow || !f.met_tamm) return [...(f.met_carrow ? [] : [at('C')]), ...(f.met_tamm ? [] : [at('T')])];
    if (!f.tutorial_cleared) return w.enemies.filter((e) => e.group === 'tutorial');
    if (!w.story.route) return [at('C'), at('T')];
    if (!f.lift) return [w.player.z > 16 * TILE ? at(w.story.route === 'charter' ? '1' : '2') : at('Q')];
    if (!f.boss_dead) return [w.boss() ?? at('B')];
    if (!f.drain_decided) return [at('I')];
    if (!w.story.ending) return [at('G')];
    return [];
  },

  hasNews(w, ch) {
    const f = w.story.flags;
    switch (ch) {
      case 'C': return !f.met_carrow || (!!f.met_tamm && !!f.tutorial_cleared && !w.story.route);
      case 'T': return !f.met_tamm || (!!f.met_carrow && !!f.tutorial_cleared && !w.story.route);
      case 'F': return (Object.keys(UPGRADES) as UpgradeId[]).some((id) => CHAPTER_ONE.bench.items.includes(id) && !w.story.upgrades.includes(id) && w.story.salvage >= UPGRADES[id].cost);
      case 'M': return !f.bette_met || (!f.bette_done && charge(w.ledger) >= 20);
      case 'W': return !f.cass_met || (!!f.patrol_tag && !f.patrol_returned);
      case 'I': return !!f.boss_dead && !f.drain_decided;
      default: return false;
    }
  },

  epilogue: (w) => epilogue(w.story, w.ledger),
};
