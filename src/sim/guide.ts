// What the player should be heading for, and who has something to say.
import { UPGRADES } from '../content/stats.ts';
import { charge } from './ledger.ts';
import { TILE, type UpgradeId } from './types.ts';
import type { World } from './world.ts';

export function objectiveTargets(w: World): { x: number; z: number }[] {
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
}

export function hasNews(w: World, ch: string): boolean {
  const f = w.story.flags;
  switch (ch) {
    case 'C': return !f.met_carrow || (!!f.met_tamm && !!f.tutorial_cleared && !w.story.route);
    case 'T': return !f.met_tamm || (!!f.met_carrow && !!f.tutorial_cleared && !w.story.route);
    case 'F': return (Object.keys(UPGRADES) as UpgradeId[]).some((id) => !w.story.upgrades.includes(id) && w.story.salvage >= UPGRADES[id].cost);
    case 'M': return !f.bette_met || (!f.bette_done && charge(w.ledger) >= 20);
    case 'W': return !f.cass_met || (!!f.patrol_tag && !f.patrol_returned);
    case 'I': return !!f.boss_dead && !f.drain_decided;
    default: return false;
  }
}
