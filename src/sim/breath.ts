// Her breathing, as felt at the vents. Fire drawn while she breathes out is spare.
// Drawn while she breathes in, she feels it, and she moves toward waking.

/** Charge per second from a vent. */
export const DRAW = 30;
/** How much closer to waking each second of drawing on the in-breath brings her (0..100). */
export const STIR = 7;
/** Past this her sleep is shallow: shorter breaths, shorter out-breaths. */
export const SHALLOW = 60;

export interface Breath {
  /** Seconds into the current breath. */
  t: number;
  out: boolean;
}

export const newBreath = (): Breath => ({ t: 0, out: true });

/** Length of a whole breath and of its out-breath, in seconds. */
export function rhythm(restless: boolean, reed: boolean) {
  const period = restless ? 5.6 : 7;
  const out = (restless ? 3 : 4) + (reed ? 0.6 : 0);
  return { period, out };
}

/** Advance the breath. Returns true on the step where it turns. */
export function breathe(b: Breath, restless: boolean, reed: boolean, dt: number): boolean {
  const r = rhythm(restless, reed);
  b.t = (b.t + dt) % r.period;
  const out = b.t < r.out;
  if (out === b.out) return false;
  b.out = out;
  return true;
}

/** How far through the current half of the breath she is, 0..1. */
export function phase(b: Breath, restless: boolean, reed: boolean): number {
  const r = rhythm(restless, reed);
  const f = b.out ? b.t / r.out : (b.t - r.out) / (r.period - r.out);
  return Math.max(0, Math.min(1, f));
}
