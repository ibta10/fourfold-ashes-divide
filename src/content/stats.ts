// Tuning tables. Change numbers here, not in the systems.
import type { Difficulty, EnemyKind, UpgradeId } from '../sim/types.ts';

export interface EnemyStats {
  hp: number; r: number; speed: number; poise: number;
  windup: number; recover: number; damage: number; salvage: number; machine: boolean;
}

export const ENEMIES: Record<EnemyKind, EnemyStats> = {
  tender: { hp: 46, r: 0.55, speed: 4.2, poise: 30, windup: 0.6, recover: 0.75, damage: 11, salvage: 2, machine: true },
  warden: { hp: 82, r: 0.6, speed: 3.1, poise: 52, windup: 0.7, recover: 0.85, damage: 16, salvage: 3, machine: false },
  sapper: { hp: 40, r: 0.5, speed: 3.3, poise: 24, windup: 0.75, recover: 0.9, damage: 14, salvage: 2, machine: false },
  stoker: { hp: 560, r: 1.5, speed: 2.7, poise: 120, windup: 1.0, recover: 1.1, damage: 22, salvage: 6, machine: true },
};

export const DIFFICULTY: Record<Difficulty, { damage: number; attackers: number; windup: number }> = {
  story: { damage: 0.45, attackers: 1, windup: 1.2 },
  standard: { damage: 1, attackers: 2, windup: 1 },
  hard: { damage: 1.35, attackers: 3, windup: 0.85 },
};

export const UPGRADES: Record<UpgradeId, { name: string; cost: number; desc: string }> = {
  coil: { name: 'Governor Coil', cost: 6, desc: 'Discharge costs 18 charge instead of 25.' },
  hook: { name: 'Tempered Hook', cost: 6, desc: 'Hook strikes hit 35% harder.' },
  bellows: { name: 'Bellows Lining', cost: 4, desc: 'Stamina returns 50% faster.' },
  cell: { name: 'Deep Cell', cost: 7, desc: 'Gauntlet holds 130 charge instead of 100.' },
};
