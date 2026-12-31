// Tile grid: collision, line of sight and pathfinding. No rendering dependencies.
import { TILE } from './types.ts';

const WALLS = new Set(['#', '=', ' ']);
const OBJECTS = new Set(['P', 'V', 'c', 'L', 'U', 'f', 'G', 'C', 'T', 'F', 'M', 'W', 'I', 'D', 'Q', 'S', 'H', 'R', 'a', 'J', 'N', 'O', 'K', 'Y']);
const DOORS = new Set(['1', '2', '3', '4', '5']);

export interface Marker { ch: string; tx: number; tz: number; x: number; z: number }

export class Grid {
  readonly w: number;
  readonly h: number;
  readonly rows: string[];
  readonly open = new Set<string>(); // door characters that are open
  readonly markers: Marker[] = [];

  constructor(rows: string[]) {
    this.rows = rows;
    this.h = rows.length;
    this.w = Math.max(...rows.map((r) => r.length));
    for (let tz = 0; tz < this.h; tz++) {
      for (let tx = 0; tx < this.w; tx++) {
        const ch = this.at(tx, tz);
        if (!'#= .,~_-'.includes(ch)) {
          this.markers.push({ ch, tx, tz, x: (tx + 0.5) * TILE, z: (tz + 0.5) * TILE });
        }
      }
    }
  }

  at(tx: number, tz: number): string {
    return this.rows[tz]?.[tx] ?? ' ';
  }

  solid(tx: number, tz: number): boolean {
    const c = this.at(tx, tz);
    if (WALLS.has(c) || OBJECTS.has(c) || c === '~' || c === '_') return true;
    return DOORS.has(c) && !this.open.has(c);
  }

  opaque(tx: number, tz: number): boolean {
    const c = this.at(tx, tz);
    return WALLS.has(c) || (DOORS.has(c) && !this.open.has(c));
  }

  solidAt(x: number, z: number): boolean {
    return this.solid(Math.floor(x / TILE), Math.floor(z / TILE));
  }

  /** Move a circle, sliding along walls. Mutates and returns pos. */
  move(pos: { x: number; z: number }, dx: number, dz: number, r: number) {
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (r * 0.8)));
    for (let i = 0; i < steps; i++) {
      pos.x += dx / steps;
      pos.z += dz / steps;
      this.pushOut(pos, r);
    }
    return pos;
  }

  private pushOut(pos: { x: number; z: number }, r: number) {
    const tx0 = Math.floor((pos.x - r) / TILE), tx1 = Math.floor((pos.x + r) / TILE);
    const tz0 = Math.floor((pos.z - r) / TILE), tz1 = Math.floor((pos.z + r) / TILE);
    for (let tz = tz0; tz <= tz1; tz++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (!this.solid(tx, tz)) continue;
        const cx = Math.max(tx * TILE, Math.min(pos.x, (tx + 1) * TILE));
        const cz = Math.max(tz * TILE, Math.min(pos.z, (tz + 1) * TILE));
        const dx = pos.x - cx, dz = pos.z - cz;
        const d = Math.hypot(dx, dz);
        if (d >= r) continue;
        if (d > 1e-6) {
          pos.x = cx + (dx / d) * r;
          pos.z = cz + (dz / d) * r;
        } else {
          // Centre is inside the tile: leave by the nearest face.
          const l = pos.x - tx * TILE, rr = (tx + 1) * TILE - pos.x;
          const u = pos.z - tz * TILE, b = (tz + 1) * TILE - pos.z;
          const m = Math.min(l, rr, u, b);
          if (m === l) pos.x = tx * TILE - r;
          else if (m === rr) pos.x = (tx + 1) * TILE + r;
          else if (m === u) pos.z = tz * TILE - r;
          else pos.z = (tz + 1) * TILE + r;
        }
      }
    }
  }

  lineOfSight(ax: number, az: number, bx: number, bz: number): boolean {
    const d = Math.hypot(bx - ax, bz - az);
    const n = Math.ceil(d / 0.5);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (this.opaque(Math.floor((ax + (bx - ax) * t) / TILE), Math.floor((az + (bz - az) * t) / TILE))) return false;
    }
    return true;
  }

  /** A* over tiles (8-way, no corner cutting). Returns world-space waypoints, or [] if unreachable. */
  path(ax: number, az: number, bx: number, bz: number): { x: number; z: number }[] {
    const sx = Math.floor(ax / TILE), sz = Math.floor(az / TILE);
    let gx = Math.floor(bx / TILE), gz = Math.floor(bz / TILE);
    if (this.solid(gx, gz)) {
      // Target stands on an object (an NPC, a tap): aim for the nearest open neighbour.
      let best = Infinity;
      for (const [ox, oz] of [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, 1]]) {
        const nx = Math.floor(bx / TILE) + ox, nz = Math.floor(bz / TILE) + oz;
        const d = Math.hypot(nx - sx, nz - sz);
        if (!this.solid(nx, nz) && d < best) { best = d; gx = nx; gz = nz; }
      }
      if (best === Infinity) return [];
    }
    const id = (x: number, z: number) => z * this.w + x;
    const start = id(sx, sz), goal = id(gx, gz);
    const came = new Map<number, number>();
    const g = new Map<number, number>([[start, 0]]);
    const openList: [number, number][] = [[0, start]];
    const closed = new Set<number>();
    while (openList.length) {
      let bi = 0;
      for (let i = 1; i < openList.length; i++) if (openList[i][0] < openList[bi][0]) bi = i;
      const cur = openList.splice(bi, 1)[0][1];
      if (cur === goal) {
        const out: { x: number; z: number }[] = [];
        for (let n: number | undefined = goal; n !== undefined && n !== start; n = came.get(n)) {
          out.push({ x: ((n % this.w) + 0.5) * TILE, z: (Math.floor(n / this.w) + 0.5) * TILE });
        }
        return out.reverse();
      }
      if (closed.has(cur)) continue;
      closed.add(cur);
      const cx = cur % this.w, cz = Math.floor(cur / this.w);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dz) continue;
          const nx = cx + dx, nz = cz + dz;
          if (nx < 0 || nz < 0 || nx >= this.w || nz >= this.h || this.solid(nx, nz)) continue;
          if (dx && dz && (this.solid(cx + dx, cz) || this.solid(cx, cz + dz))) continue;
          const n = id(nx, nz);
          const cost = g.get(cur)! + (dx && dz ? 1.414 : 1);
          if (cost < (g.get(n) ?? Infinity)) {
            g.set(n, cost);
            came.set(n, cur);
            openList.push([cost + Math.hypot(gx - nx, gz - nz), n]);
          }
        }
      }
    }
    return [];
  }
}
