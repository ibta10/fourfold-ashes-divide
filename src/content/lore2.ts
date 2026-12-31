// Chapter 2 pages (hidden history) and epilogue.
import type { Ledger } from '../sim/ledger.ts';
import type { StoryState } from '../sim/story.ts';
import type { Page } from './lore.ts';

export const PAGES_2: Page[] = [
  {
    id: 'tally', zone: 'Underhang', title: 'Knotted tally cord',
    text: 'Marrow household, third month. Nine knots taken. Nine knots given back, in rags and stove lining, stuffed into the cracks above her. We do not take without leaving. My mother said she can tell.',
  },
  {
    id: 'licence', zone: 'Survey Camp', title: 'Survey licence, second sheet',
    text: 'The Surveyor may clear any structure below the rim that obstructs the laying of the Line. No household below the rim is entered on the city roll, and none need be compensated.',
  },
  {
    id: 'wright', zone: 'The Galleries', title: 'Second notebook of the first valvewright',
    text: 'Up top I counted six breaths an hour. Down here the vents flutter between them, eight or nine to the minute. I drew on the flutter going out and she did not stir. Going in, she turned over. We set a clock to it. When the Charter men heard the city could be warm only half of each minute, they took the clock away.',
  },
  {
    id: 'chalkmark', zone: 'The Bore Head', title: 'Chalk on the derrick leg',
    text: 'Written large, in grey chalk, by someone who did not sign it: SHE IS NOT A MAIN.',
  },
];

export function epilogue2(s: StoryState, l: Ledger): { title: string; lines: string[] } {
  const v = s.verdict ?? 'cut';
  const restless = l.wake >= 60;
  let title = v === 'sink' ? (restless ? 'The Long Line, and She Opens Her Eyes' : 'The Long Line') : v === 'cut' ? 'Underhang Stands' : 'Keepers of the Breath';
  if (restless && v !== 'sink') title += ', Uneasily';

  const lines: string[] = [];
  if (v === 'sink') {
    lines.push(restless
      ? 'The Line runs for nine days. On the tenth she turns over, and the Divide takes the lower rim from the bridge to the ward school. The Line is still running. Nobody can reach it to shut it.'
      : 'By the end of the week every radiator on both rims is hot. People who have slept in their coats for three winters take them off.');
    lines.push('The shelves are cleared by spring. Sixty households move into heated rooms in the Lantern Ward and the Underbank. Odile Marrow keeps a knotted cord on her wall and does not explain it to visitors.');
  } else if (v === 'cut') {
    lines.push('The Charter files the Survey under losses. Next winter someone will stand at the Great Valve again, and feed one rim or half of each.');
    lines.push('Underhang goes on as it was. The gleaners still sell coal up top, a little less of it now that somebody above knows what it costs.');
  } else {
    lines.push('The Line runs on the out-breath, worked by hand wheel, a little more than half of every minute. It is not the winter Crake promised. It is warmer than any the city has had since the draw was capped.');
    lines.push('Underhang keeps the Line. The Charter pays them for it, badly at first, and has to write their names on the city roll to do it.');
  }

  if (restless) lines.push(v === 'sink' ? 'Under the town there is an eye, and it has not closed.' : 'Some nights the ropes still talk. Nettle says she is dreaming about you.');
  else lines.push(v === 'sink'
    ? 'Below the empty shelves her breathing changes, a little shallower each night. Nobody is left down there to hear it.'
    : 'Under the shelves her breathing is slow and even. The gleaners\u2019 children sleep through it.');

  if (s.flags.c2_rope) lines.push(v === 'sink'
    ? 'The gleaners had vouched for you. They do not speak your name down there again, and there is no down there left to speak it in.'
    : 'Crake sends one letter, about the figures, and you read it twice.');
  else lines.push(v === 'sink'
    ? 'Crake asks you to sign the completion sheet. You read every line of it first.'
    : 'The Reeve does not offer you tea when you visit. She offers you a chair, which Nettle says is better than nothing.');

  lines.push(s.flags.c2_idris_freed
    ? 'Idris walks out into daylight and asks to be posted anywhere without a winch.'
    : 'Idris is found four days later, thin, alive and very angry.');
  lines.push(`You took ${Math.round(l.deep)} measures off her, and ${l.wake < 1 ? 'she never felt it' : l.wake < 60 ? 'she felt some of it' : 'she felt far too much of it'}.`);
  if (s.flags.bette_done) lines.push('At the Great Valve someone has tied a knotted cord for a girl called Tamsin.');
  return { title, lines };
}
