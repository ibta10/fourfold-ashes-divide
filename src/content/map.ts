// The whole of Chapter 1 is one seamless map, 48 x 35 tiles. North is up.
// Each city row is written as three 16-column segments: Underbank | Junction | Lantern Ward.
//
//  # wall      = building   _ railing    ~ the Divide   - bridge   (space) void
//  . cobble    , grate      P pipe       V steam valve  c crates   l lamp   f furnace
//  L Lantern tap            U Underbank tap              G great valve
//  1 front gate             2 back door                  3 lift gate
//  C Carrow  T Tamm  F Ferro  M Bette  W Cass  I Ilex    Q lift panel  D drain wheel
//  p ledger page            k patrol tag                 S shrine      X start
//  t tender  w warden  s sapper  B the Stoker

const north = [
  '             ######################             ',
  '             #,,,,,,,,,D,,,,,,,,,,#             ',
  '             #,V,,,,,,,I,,,,,,,,V,#             ',
  '             #,P,,,,,,,,,,,,,,,,P,#             ',
  '             #,,,,,,,,,B,,,,,,,,,,#             ',
  '             #,,,,,,,,,,,,,,,,,,,,#             ',
  '             #,P,,,,,,,,,,,,,,,,P,#             ',
  '             #,V,,,,,,,,,,,,,,,,V,#             ',
  '             #,,,,,,,,,,,,,,,,,,,p#             ',
  '        ###############33##########             ',
  '        #,,,,,,,,,,,,Q,,,,,,,,,,,,#             ',
  '        #,,P,,,,t,,,,,,,,,,t,,,P,k#             ',
  '        #,,,,#######,,,t,,,,#######             ',
  '        #,w,,#     #,s,,,,s,#                   ',
  '        #,,t,#     #,,,,,,,,#                   ',
  '        ##22##     ####11####                   ',
];

const city: [string, string, string][] = [
  ['==========..====', '======....======', '================'],
  ['=......=....f..=', '................', '=......=====...='],
  ['=.==.....==....=', '==............==', '=..L...=====.l.='],
  ['=.==..U..==..V.=', '=..c..l..l..c..=', '...............='],
  ['=...........==..', '..l..........l..', '...==....l.....='],
  ['=..c..M.........', '....T......C....', '...==......==..='],
  ['=.......==......', '.......GG.......', '.......W...==.V='],
  ['=.==..f.==...===', '................', '=..l.......==..='],
  ['=.==.........=p=', '..l..........l..', '=..==..L...c...='],
  ['=......c..U....=', '=..P...t.t...P.=', '=..==.......==p='],
  ['=..V.........c.=', '=...........F..=', '=......l....==.='],
  ['=..............=', '==.....X......==', '=..............='],
  ['________________', '_______.._______', '________________'],
];

const south = [
  '~~~~~~~~~~~~~~~~~~~~~~~--~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~~~--~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~~~--~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~..........~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~..S..p....~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
];

export const MAP_ROWS: string[] = [...north, ...city.map((r) => r.join('')), ...south];

export type Rect = [x0: number, z0: number, x1: number, z1: number];
export type SpawnGroup = 'tutorial' | 'front' | 'back' | 'hall' | 'boss';

export const SPAWN_REGIONS: Record<SpawnGroup, Rect> = {
  boss: [13, 0, 34, 8],
  hall: [9, 10, 33, 11],
  front: [20, 12, 27, 14],
  back: [9, 12, 12, 14],
  tutorial: [16, 17, 31, 27],
};

export interface Zone { name: string; rect: Rect; mood: 'city' | 'works' | 'deep' }

export const ZONES: Zone[] = [
  { name: 'The Deep Pump', rect: [13, 0, 34, 9], mood: 'deep' },
  { name: 'The Pump House', rect: [8, 10, 34, 15], mood: 'works' },
  { name: 'The Underbank', rect: [0, 16, 15, 28], mood: 'city' },
  { name: 'Junction Yard', rect: [16, 16, 31, 28], mood: 'city' },
  { name: 'Lantern Ward', rect: [32, 16, 47, 28], mood: 'city' },
  { name: 'Over the Divide', rect: [0, 29, 47, 34], mood: 'deep' },
];

/** Which district's mains light a given tile. */
export function districtAt(tx: number, tz: number): 'lantern' | 'underbank' | null {
  if (tz < 16 || tz > 27) return null;
  if (tx <= 15) return 'underbank';
  if (tx >= 32) return 'lantern';
  return null;
}
