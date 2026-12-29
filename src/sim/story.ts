// Story state and the contract dialogue uses to change the world.
import type { Ledger } from './ledger.ts';
import type { Allocation, District, Faction, Route, UpgradeId } from './types.ts';

export interface StoryState {
  flags: Record<string, boolean>;
  rep: Record<Faction, number>;
  pages: string[];
  salvage: number;
  upgrades: UpgradeId[];
  route: Route | null;
  ending: Allocation | null;
}

export const newStory = (): StoryState => ({
  flags: {},
  rep: { charter: 0, underbank: 0, hush: 0 },
  pages: [],
  salvage: 0,
  upgrades: [],
  route: null,
  ending: null,
});

export interface StoryCtx {
  story: StoryState;
  ledger: Ledger;
  chooseRoute(route: Route): void;
  giftCharge(d: District, amount: number): boolean;
  closeDrain(): void;
  openBench(): void;
  toast(text: string): void;
}

export interface Choice {
  label: string;
  next?: string;
  if?: (c: StoryCtx) => boolean;
  do?: (c: StoryCtx) => void;
}

export interface DialogueNode {
  who: string;
  text: string;
  do?: (c: StoryCtx) => void;
  next?: string;
  choices?: Choice[];
}

export function objective(s: StoryState): string {
  const f = s.flags;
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
}

export function sideQuests(s: StoryState): string[] {
  const f = s.flags;
  const out: string[] = [];
  if (f.bette_met && !f.bette_done) out.push('A lamp for a birth: bring Bette 20 charge.');
  if (f.cass_met && !f.patrol_returned) {
    out.push(f.patrol_tag ? 'Missing patrol: take Pell\u2019s tag to Warden Cass.' : 'Missing patrol: search the Pump House for Warden Pell.');
  }
  return out;
}
