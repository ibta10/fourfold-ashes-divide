// The lift panel: rotate pipes to carry pressure from the left inlet to the right outlet.
// One cell is the Underbank feed. It shortens the route and costs that district heat.
export const COLS = 5;
export const ROWS = 3;
export const FEED_COST = 20;

export type PipeKind = 'none' | 'I' | 'L' | 'T' | 'F';
export interface Pipe { kind: PipeKind; rot: number }

const N = 1, E = 2, S = 4, W = 8;
const BASE: Record<PipeKind, number> = { none: 0, I: E | W, L: N | E, T: W | S | E, F: E | W };

const LAYOUT: [PipeKind, number][] = [
  ['none', 0], ['L', 3], ['none', 0], ['L', 1], ['none', 0],
  ['I', 1], ['T', 1], ['F', 1], ['T', 3], ['I', 1],
  ['none', 0], ['L', 1], ['I', 1], ['L', 0], ['none', 0],
];

export const newPuzzle = (): Pipe[] => LAYOUT.map(([kind, rot]) => ({ kind, rot }));

export function mask(p: Pipe): number {
  let m = BASE[p.kind];
  for (let i = 0; i < p.rot % 4; i++) m = ((m << 1) | (m >> 3)) & 15;
  return m;
}

export const INLET = COLS; // left cell of the middle row
export const OUTLET = COLS * 2 - 1; // right cell of the middle row

export function flow(cells: Pipe[]): { powered: boolean[]; solved: boolean; fed: boolean } {
  const powered = cells.map(() => false);
  const queue: number[] = [];
  if (mask(cells[INLET]) & W) { powered[INLET] = true; queue.push(INLET); }
  const links: [number, number, number, number][] = [[N, S, 0, -1], [E, W, 1, 0], [S, N, 0, 1], [W, E, -1, 0]];
  while (queue.length) {
    const i = queue.pop()!;
    const x = i % COLS, y = Math.floor(i / COLS);
    for (const [out, back, dx, dy] of links) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
      const j = ny * COLS + nx;
      if (!powered[j] && mask(cells[i]) & out && mask(cells[j]) & back) {
        powered[j] = true;
        queue.push(j);
      }
    }
  }
  return {
    powered,
    solved: powered[OUTLET] && (mask(cells[OUTLET]) & E) !== 0,
    fed: cells.some((c, i) => c.kind === 'F' && powered[i]),
  };
}
