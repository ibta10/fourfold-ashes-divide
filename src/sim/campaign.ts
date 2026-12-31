// Starting Chapter 2, either from a finished Chapter 1 or on its own.
import { forecast, newLedger, type Ledger } from './ledger.ts';
import type { Difficulty } from './types.ts';
import { World } from './world.ts';

function startingLedger(clean: number, drainClosed: boolean, cap: number): Ledger {
  const l = newLedger();
  l.held.clean = Math.max(0, Math.min(cap, clean));
  l.drainClosed = drainClosed;
  // A closed drain starves her warmth, so she starts the chapter already stirring.
  l.wake = drainClosed ? 30 : 0;
  return l;
}

/** Start Chapter 2 with what the player did and kept in Chapter 1. */
export function continueToTwo(prev: World): World {
  const ending = prev.story.ending ?? 'split';
  const night = forecast(prev.ledger, ending);
  const drainClosed = prev.ledger.drainClosed;
  const w = new World(prev.difficulty, 2);
  w.story = {
    ...structuredClone(prev.story),
    ending: null,
    verdict: null,
    past: { ending, lantern: night.lantern.level, underbank: night.underbank.level, drainClosed },
  };
  w.ledger = startingLedger(prev.ledger.held.clean - night.cleanUsed, drainClosed, w.capacity());
  return w;
}

/** Chapter 2 for someone who has not finished Chapter 1 here: an even, thin night behind them. */
export function freshTwo(difficulty: Difficulty): World {
  const w = new World(difficulty, 2);
  w.story.past = { ending: 'split', lantern: 'thin', underbank: 'thin', drainClosed: false };
  w.story.salvage = 8;
  return w;
}
