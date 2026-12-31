// The sleepfire ledger: every unit in the gauntlet remembers where it came from.
import type { Allocation, ChargeSource, District } from './types.ts';

export const LINE_PRESSURE = 100;
export const WARM = 160;
export const THIN = 120;
export type Heat = 'warm' | 'thin' | 'dark';

export interface Ledger {
  held: Record<ChargeSource, number>;
  drawn: Record<District, number>;
  gifted: Record<District, number>;
  cores: number;
  drainClosed: boolean;
  /** Chapter 2: all the fire taken from the sleeper, and how close she is to waking (0..100). */
  deep: number;
  wake: number;
}

export const newLedger = (): Ledger => ({
  held: { lantern: 0, underbank: 0, clean: 0, deep: 0 },
  drawn: { lantern: 0, underbank: 0 },
  gifted: { lantern: 0, underbank: 0 },
  cores: 0,
  drainClosed: false,
  deep: 0,
  wake: 0,
});

export const charge = (l: Ledger) => l.held.lantern + l.held.underbank + l.held.clean + l.held.deep;

/** A core's clean fire. It pushes her fire out of a full gauntlet, but not a district's. */
export function addClean(l: Ledger, amount: number, cap: number): number {
  l.held.deep -= Math.max(0, Math.min(l.held.deep, amount - (cap - charge(l))));
  const a = Math.max(0, Math.min(amount, cap - charge(l)));
  l.held.clean += a;
  return a;
}

/** Draw from a district main. The draw is recorded whether or not it is ever spent. */
export function siphon(l: Ledger, d: District, amount: number, cap: number): number {
  const a = Math.max(0, Math.min(amount, cap - charge(l), LINE_PRESSURE - l.drawn[d]));
  l.drawn[d] += a;
  l.held[d] += a;
  return a;
}

/** Draw from the sleeper. Drawing while she breathes in disturbs her. */
export function drawDeep(l: Ledger, amount: number, cap: number, stir: number): number {
  const a = Math.max(0, Math.min(amount, cap - charge(l)));
  l.held.deep += a;
  l.deep += a;
  if (a > 0) l.wake = Math.min(100, l.wake + stir);
  return a;
}

/** Spend from the gauntlet: district fire burns first, then hers. Clean fire is kept for last. */
export function spend(l: Ledger, amount: number): boolean {
  if (charge(l) + 1e-6 < amount) return false;
  const district = l.held.lantern + l.held.underbank;
  const fromDistrict = Math.min(amount, district);
  if (fromDistrict > 0) {
    const share = l.held.lantern / district;
    l.held.lantern = Math.max(0, l.held.lantern - fromDistrict * share);
    l.held.underbank = Math.max(0, l.held.underbank - fromDistrict * (1 - share));
  }
  const fromDeep = Math.min(amount - fromDistrict, l.held.deep);
  l.held.deep -= fromDeep;
  l.held.clean = Math.max(0, l.held.clean - (amount - fromDistrict - fromDeep));
  return true;
}

/** Hand gauntlet charge to a district's lamps. */
export function gift(l: Ledger, d: District, amount: number): boolean {
  if (!spend(l, amount)) return false;
  l.gifted[d] += amount;
  return true;
}

export const heatLevel = (h: number): Heat => (h >= WARM - 0.5 ? 'warm' : h >= THIN - 0.5 ? 'thin' : 'dark');

export interface Forecast {
  lantern: { heat: number; level: Heat };
  underbank: { heat: number; level: Heat };
  cleanUsed: number;
}

/**
 * What the Great Valve would do. Unspent district charge flows home, the chosen
 * line gets the city reserve, then clean charge tops up whatever is short.
 */
export function forecast(l: Ledger, alloc: Allocation): Forecast {
  const reserve = l.drainClosed ? 160 : 100;
  const heat: Record<District, number> = {
    lantern: LINE_PRESSURE - l.drawn.lantern + l.held.lantern + l.gifted.lantern,
    underbank: LINE_PRESSURE - l.drawn.underbank + l.held.underbank + l.gifted.underbank,
  };
  if (alloc === 'split') {
    heat.lantern += reserve / 2;
    heat.underbank += reserve / 2;
  } else heat[alloc] += reserve;

  // Fill the smaller shortfall first so that clean charge saves as many as it can.
  let pool = l.held.clean;
  const order: District[] = ['lantern', 'underbank'];
  order.sort((a, b) => Math.max(0, WARM - heat[a]) - Math.max(0, WARM - heat[b]));
  for (const d of order) {
    const give = Math.min(pool, Math.max(0, WARM - heat[d]));
    heat[d] += give;
    pool -= give;
  }
  return {
    lantern: { heat: Math.round(heat.lantern), level: heatLevel(heat.lantern) },
    underbank: { heat: Math.round(heat.underbank), level: heatLevel(heat.underbank) },
    cleanUsed: Math.round(l.held.clean - pool),
  };
}

/** 0..1 brightness of a district's lamps right now. */
export const lampPower = (l: Ledger, d: District) =>
  Math.max(0.12, Math.min(1, (LINE_PRESSURE - l.drawn[d] + l.gifted[d]) / LINE_PRESSURE));
