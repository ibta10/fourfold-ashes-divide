// Story state and the contract dialogue uses to change the world.
import type { Heat, Ledger } from './ledger.ts';
import type { Allocation, District, Faction, Route, UpgradeId, Verdict } from './types.ts';

/** How Chapter 1 ended, carried into Chapter 2. */
export interface Past {
  ending: Allocation;
  lantern: Heat;
  underbank: Heat;
  drainClosed: boolean;
}

export interface StoryState {
  flags: Record<string, boolean>;
  rep: Record<Faction, number>;
  pages: string[];
  salvage: number;
  upgrades: UpgradeId[];
  route: Route | null;
  /** Chapter 1: how the Great Valve was turned. */
  ending: Allocation | null;
  /** Chapter 2: what happened to the Long Line. */
  verdict: Verdict | null;
  past: Past | null;
}

export const newStory = (): StoryState => ({
  flags: {},
  rep: { charter: 0, underbank: 0, hush: 0, gleaner: 0 },
  pages: [],
  salvage: 0,
  upgrades: [],
  route: null,
  ending: null,
  verdict: null,
  past: null,
});

export interface StoryCtx {
  story: StoryState;
  ledger: Ledger;
  chooseRoute(route: Route): void;
  giftCharge(d: District, amount: number): boolean;
  closeDrain(): void;
  openBench(): void;
  toast(text: string): void;
  openDoor(door: string, message: string): void;
  spawn(group: string): void;
  /** Take charge out of a relay line, which the sleeper feels. */
  tear(amount: number, stir: number): void;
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
