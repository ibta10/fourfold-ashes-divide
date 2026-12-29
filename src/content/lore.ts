// Ledger pages (hidden history) and the chapter epilogue.
import { forecast, type Ledger } from '../sim/ledger.ts';
import type { StoryState } from '../sim/story.ts';

export interface Page { id: string; zone: string; title: string; text: string }

export const PAGES: Page[] = [
  {
    id: 'chalk', zone: 'The Underbank', title: 'Chalk list on a tenement wall',
    text: 'Last winter: Jo Amsel, seventy-one. The Petrie twins. Old Mott who mended shoes. Nobody came down from the ledger office to write them anywhere, so we did.',
  },
  {
    id: 'minute', zone: 'Lantern Ward', title: 'Charter minute, year 41',
    text: 'Resolved: the widening of the Divide will be recorded as an earthquake. Resolved: draw from the deep mains is to be capped. The reason is not to be minuted.',
  },
  {
    id: 'rule', zone: 'Over the Divide', title: 'Stillwarden rule',
    text: 'We are her blanket. When the city takes from her, we give back. We give back quietly, for a city that knows will choose to wake her before it chooses to be cold.',
  },
  {
    id: 'notebook', zone: 'The Deep Pump', title: 'Notebook of the first valvewright',
    text: 'Third week below. The warmth rises and falls. I timed it with my watch: six breaths an hour. I have told no one. We will need it for the winter.',
  },
];

export function epilogue(s: StoryState, l: Ledger): { title: string; lines: string[] } {
  const alloc = s.ending ?? 'split';
  const r = forecast(l, alloc);
  const a = r.lantern.level, b = r.underbank.level;
  let title = 'A Long, Thin Night';
  if (a === 'warm' && b === 'warm') title = 'Both Rims Lit';
  else if (a === 'warm' && b === 'dark') title = 'The Infirmary Holds';
  else if (b === 'warm' && a === 'dark') title = 'The Underbank Burns Bright';
  else if (a === 'dark' && b === 'dark') title = 'The Coldest Night';
  else if (a === 'warm') title = 'The Lamps Lean East';
  else if (b === 'warm') title = 'The Lamps Lean West';
  if (l.drainClosed) title += ', and She Turns';

  const lines: string[] = [];
  lines.push({
    warm: 'In the Lantern Ward the infirmary windows stay gold all night. Some time before four, Carrow falls asleep in her chair.',
    thin: 'The Lantern Ward gets through on half heat. The infirmary crowds its worst cases into one room and burns the school desks.',
    dark: 'By midnight the ward school is freezing. In the morning Carrow reads her list, and some of the names have lines through them.',
  }[a]);
  lines.push({
    warm: 'The Underbank stoves hold. Tamm walks the rim checking windows and says nothing for a long while.',
    thin: 'The Underbank makes it on thin heat, three families to a room, as it has before.',
    dark: 'The Underbank goes dark for the fourth winter running. By dawn someone has chalked new names under the old ones.',
  }[b]);
  lines.push(l.drainClosed
    ? 'An hour before dawn the city shakes. A house on the lower rim slides into the Divide and a crack runs up the Junction cobbles to the foot of the Great Valve. Far below, something opens that might be an eye.'
    : 'Far below, the Sleeper does not stir. The drain takes its share, and will go on taking it.');

  const taken = Math.round(l.drawn.lantern + l.drawn.underbank);
  lines.push(taken === 0
    ? `Your ledger for the night reads zero. Every measure you spent, you took from machines (${l.cores} cores).`
    : `Your ledger for the night: ${Math.round(l.drawn.lantern)} drawn from the Lantern main, ${Math.round(l.drawn.underbank)} from the Underbank.`);
  if (s.flags.bette_done) lines.push('Rosa Dunn\u2019s daughter sees her first morning by a lamp you filled.');
  else if (s.flags.bette_met) lines.push('Rosa Dunn\u2019s child was born in the dark. Bette does not look at you in the morning.');
  if (s.flags.patrol_returned) lines.push('Warden Cass walks the Underbank at first light with ginger in her coat.');
  if (s.rep.hush > 0) lines.push('A grey-hooded stranger leaves bread on your step and is gone before you open the door.');
  else if (s.rep.charter >= 15) lines.push('The Charter sends you a sealed commission: Chief Valvewright. You have not opened it.');
  else if (s.rep.underbank >= 15) lines.push('Somebody has painted a gauntlet on the Underbank water tower.');
  return { title, lines };
}
