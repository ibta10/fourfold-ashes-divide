import type { ChapterId } from '../sim/types.ts';
import type { Chapter } from './chapter.ts';
import { CHAPTER_ONE } from './one.ts';
import { CHAPTER_TWO } from './two.ts';

export const CHAPTERS: Record<ChapterId, Chapter> = { 1: CHAPTER_ONE, 2: CHAPTER_TWO };
