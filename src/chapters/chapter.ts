// What a chapter supplies to the simulation. World runs the rules that every chapter shares.
import type { Rect, Zone } from '../content/map.ts';
import type { Page } from '../content/lore.ts';
import type { Marker } from '../sim/grid.ts';
import type { DialogueNode, StoryCtx } from '../sim/story.ts';
import type { ChapterId, EnemyKind, UpgradeId } from '../sim/types.ts';
import type { Enemy, World } from '../sim/world.ts';

export interface Interaction { label: string; reach?: number; act: () => void }

export interface Chapter {
  id: ChapterId;
  title: string;
  rows: string[];
  zones: Zone[];
  spawnRegions: Record<string, Rect>;
  /** Map letter of each character you can talk to, and their name. */
  npcs: Record<string, string>;
  nodes: Record<string, DialogueNode>;
  entryNode(ch: string, c: StoryCtx): string;
  /** The dialogue that opens a fresh chapter. */
  intro(w: World): string;
  pages: Page[];
  bossName: string;
  bench: { title: string; items: UpgradeId[] };
  /** Which enemy, if any, a map letter spawns in this playthrough. */
  spawns(w: World, marker: string): EnemyKind | null;
  /** Story events that fire from where the player is or what they have done. */
  triggers(w: World): void;
  cleared(w: World, group: string): void;
  interact(w: World, m: Marker): Interaction | null;
  /** Why a shut door is shut. */
  doorHint(door: string): string;
  defeated(w: World, e: Enemy): void;
  dialogueClosed(w: World, node: string): void;
  /** Extra per-step systems, such as the breathing vents. */
  update(w: World, siphon: boolean, dt: number): void;
  /** An on-screen prompt when nothing can be used, such as drawing from a main. */
  prompt(w: World): string | null;
  restore(w: World): void;
  finished(w: World): boolean;
  objective(w: World): string;
  sideQuests(w: World): string[];
  targets(w: World): { x: number; z: number }[];
  hasNews(w: World, ch: string): boolean;
  epilogue(w: World): { title: string; lines: string[] };
}
