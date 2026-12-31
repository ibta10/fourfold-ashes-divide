export const TILE = 2;
export const TICK = 1 / 60;

export type District = 'lantern' | 'underbank';
/** 'deep' is fire taken straight from the sleeper, through a breath vent. */
export type ChargeSource = District | 'clean' | 'deep';
export type Faction = 'charter' | 'underbank' | 'hush' | 'gleaner';
export type EnemyKind = 'tender' | 'warden' | 'sapper' | 'stoker' | 'borer' | 'sounder';
export type ChapterId = 1 | 2;
/** What the player does with the Long Line at the end of Chapter 2. */
export type Verdict = 'sink' | 'cut' | 'keepers';
export type Difficulty = 'story' | 'standard' | 'hard';
export type Route = 'charter' | 'underbank';
export type Allocation = 'lantern' | 'underbank' | 'split';
export type UpgradeId = 'coil' | 'hook' | 'bellows' | 'cell' | 'reed' | 'barb' | 'coat';

export interface InputFrame {
  mx: number;
  mz: number;
  aim: number;
  attack: boolean;
  /** True only on the step the attack button went down. The hook pull needs a fresh press. */
  strike: boolean;
  discharge: boolean;
  dodge: boolean;
  interact: boolean;
  siphon: boolean;
}

export const idleInput = (aim = 0): InputFrame => ({
  mx: 0, mz: 0, aim, attack: false, strike: false, discharge: false, dodge: false, interact: false, siphon: false,
});

export type SimEvent =
  | { t: 'swing'; x: number; z: number; aim: number; step: number }
  | { t: 'hit'; x: number; z: number; amount: number; who: 'enemy' | 'player' | 'shield'; heavy: boolean; angle: number }
  | { t: 'windup'; x: number; z: number; attack: string }
  | { t: 'evade'; x: number; z: number }
  | { t: 'hooked'; x: number; z: number; tx: number; tz: number; counter: boolean }
  | { t: 'discharge'; x: number; z: number; aim: number; range: number; tone: ChargeSource }
  | { t: 'dodge'; x: number; z: number }
  | { t: 'siphon'; x: number; z: number; source: District | 'deep' }
  | { t: 'rupture'; x: number; z: number; radius: number }
  | { t: 'flask'; x: number; z: number }
  | { t: 'explode'; x: number; z: number; radius: number }
  | { t: 'slam'; x: number; z: number; radius: number }
  | { t: 'death'; x: number; z: number; kind: EnemyKind; id: number; angle: number }
  | { t: 'core'; x: number; z: number }
  | { t: 'stagger'; x: number; z: number }
  | { t: 'door' }
  | { t: 'stir' }
  | { t: 'toast'; text: string }
  | { t: 'dialogue'; node: string }
  | { t: 'puzzle' }
  | { t: 'greatValve' }
  | { t: 'boreChoice' }
  | { t: 'breath'; out: boolean }
  | { t: 'burrow'; x: number; z: number }
  | { t: 'erupt'; x: number; z: number; radius: number }
  | { t: 'scald'; x: number; z: number }
  | { t: 'rockfall'; x: number; z: number; radius: number }
  | { t: 'tremor' }
  | { t: 'bench' }
  | { t: 'page'; id: string }
  | { t: 'checkpoint' }
  | { t: 'playerDead' }
  | { t: 'bossStart' }
  | { t: 'bossDead' };
