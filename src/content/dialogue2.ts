// Chapter 2 dialogue. The Reeve and the Surveyor are both right, and both have left something out.
import type { Choice, DialogueNode, StoryCtx } from '../sim/story.ts';
import { charge, spend } from '../sim/ledger.ts';

const NARRATOR = 'Six days later';
const NETTLE = 'Nettle, rope-runner';
const ODILE = 'Reeve Odile Marrow';
const CRAKE = 'Surveyor Anselm Crake';
const IDRIS = 'Idris, second surveyor';
const RELAY = 'Relay pump';

const flag = (c: StoryCtx, k: string) => { c.story.flags[k] = true; };
const rep = (c: StoryCtx, k: 'charter' | 'underbank' | 'hush' | 'gleaner', n: number) => { c.story.rep[k] += n; };
const bye = (label: string): Choice => ({ label });
const unasked = (k: string) => (c: StoryCtx) => !c.story.flags[k];

const goDown = (c: StoryCtx, side: 'rope' | 'licence') => {
  flag(c, `c2_${side}`);
  if (side === 'rope') { rep(c, 'gleaner', 15); rep(c, 'charter', -5); } else { rep(c, 'charter', 15); rep(c, 'gleaner', -10); }
  c.spawn('c2_hall');
  c.spawn('c2_west');
  c.spawn('c2_east');
  c.spawn('c2_sump');
  c.openDoor('4', side === 'rope' ? 'The gleaners haul the gallery gate open.' : 'Crake\u2019s Wardens unchain the gallery gate.');
};

const sideChoice = (side: 'rope' | 'licence', label: string): Choice => ({
  label,
  next: side === 'rope' ? 'odile_rope' : 'crake_licence',
  if: (c) => !c.story.flags.c2_rope && !c.story.flags.c2_licence,
  do: (c) => goDown(c, side),
});

const winch: Choice[] = [
  {
    label: 'Run the winch. (Give 20 charge)',
    if: (c) => charge(c.ledger) >= 20,
    next: 'idris_freed',
    do: (c) => { spend(c.ledger, 20); },
  },
  bye('I haven\u2019t got it yet.'),
];

/** One node for each relay pump, so the game knows which one you shut. */
const relay = (id: string): DialogueNode => ({
  who: RELAY,
  text: 'A Survey pump, still working, feeding something deep. The cock is stiff but it will turn.',
  choices: [
    { label: 'Close it quietly.', do: (c) => flag(c, `c2_relay_${id}`) },
    { label: 'Rip the line open and take what is in it. (+30 charge, she stirs)', do: (c) => { flag(c, `c2_relay_${id}`); c.tear(30, 18); rep(c, 'gleaner', -5); } },
    bye('Leave it for now.'),
  ],
});

export const NODES_2: Record<string, DialogueNode> = {
  c2_intro_open: {
    who: NARRATOR,
    text: 'The mains held through the longest night, one way or another. They have been sinking ever since. The drain you left open still takes its share.',
    next: 'c2_intro_2',
  },
  c2_intro_closed: {
    who: NARRATOR,
    text: 'The mains held through the longest night, one way or another. The drain you closed is still closed, and the ground has not properly settled since. New cracks open in the Junction cobbles every morning.',
    next: 'c2_intro_2',
  },
  c2_intro_2: {
    who: NARRATOR,
    text: 'The Charter\u2019s answer is the Long Line: one deep main, sunk straight into the warmth under the city. Its surveyors went down into the Divide three days ago. Yesterday they stopped answering.',
    next: 'c2_intro_3',
  },
  c2_intro_3: {
    who: NARRATOR,
    text: 'Nobody at the Charter will say who else lives down there. Your mother used to: gleaners, on iron shelves bolted to the rock, who have been taking fire from below by hand for ninety years. The bucket lift carries one at a time. You are in it.',
  },

  nettle_intro: {
    who: NETTLE,
    text: 'You\u2019re the valvewright. Reeve said somebody would come down sooner or later. I had money on a Warden with a crowbar.',
    next: 'nettle_2',
  },
  nettle_2: {
    who: NETTLE,
    text: 'First thing. There\u2019s no main down here. You want fire, you take it off her, at a vent. The vents breathe quick, a few seconds a time, and you only take while they\u2019re breathing out.',
    next: 'nettle_3',
  },
  nettle_3: {
    who: NETTLE,
    text: 'Watch the glow. Bright and swelling, she\u2019s letting go, and what comes up is spare. Dim and pulling in, hands off. Take it then and she feels you.',
    do: (c) => flag(c, 'c2_met_nettle'),
    choices: [
      { label: 'What happens if she feels me?', next: 'nettle_wake' },
      bye('I\u2019ll try the vent.'),
    ],
  },
  nettle_wake: {
    who: NETTLE,
    text: 'Rock comes off the roof. Do it enough and, well. Nobody\u2019s ever done it enough, so I couldn\u2019t say. Try the vent at the end of the landing. I\u2019ll watch.',
  },
  nettle_vent: { who: NETTLE, text: 'Vent first. End of the landing. Bright and swelling, remember.' },
  nettle_go: { who: NETTLE, text: 'You\u2019ve got the knack. The Reeve is in Underhang, over the west bridge. Your Surveyor is in the camp on the east side, sulking.' },
  nettle_drills: { who: NETTLE, text: 'Those are his machines. They came up through the floor. I\u2019ve never seen anything do that except a bad winter.' },
  nettle_gone: { who: NETTLE, text: 'Ropes are quiet. I don\u2019t trust it, but they\u2019re quiet.' },

  odile_intro: {
    who: ODILE,
    text: 'Vey. I knew your grandmother. She bought breath-coal off my father and swore to the whole Underbank it came from a Charter dump.',
    next: 'odile_2',
  },
  odile_2: {
    who: ODILE,
    text: 'The Surveyor wants to sink a pipe down her throat and draw on it day and night, in-breath and all. We have taken from her for ninety years and she has not rolled over once, because we wait.',
    do: (c) => flag(c, 'c2_met_odile'),
    choices: [
      { label: 'He says the city needs it.', next: 'odile_city' },
      { label: 'Ninety years, and nothing ever went wrong?', next: 'odile_trouble' },
      { label: 'I went through your people\u2019s tunnel on the longest night.', next: 'odile_tunnel', if: (c) => c.story.route === 'underbank' },
      bye('I\u2019ll hear the Surveyor.'),
    ],
  },
  odile_tunnel: {
    who: ODILE,
    text: 'Tamm\u2019s hatch. He sends word down in the coal buckets. He says you kept your feet quiet, which from Tamm is a love song.',
  },
  odile_city: {
    who: ODILE,
    text: 'The city needs it every winter, and has never once asked who else does. Sixty households. His licence says he may clear our shelves to lay the pipe. Ask him, and watch him not enjoy it.',
    do: (c) => flag(c, 'c2_asked_city'),
    choices: [
      { label: 'Ninety years, and nothing ever went wrong?', if: unasked('c2_asked_trouble'), next: 'odile_trouble' },
      bye('I\u2019ll hear him.'),
    ],
  },
  odile_trouble: {
    who: ODILE,
    text: 'Five winters back the price of coal doubled up top. We took more. Not a lot more. You\u2019re a valvewright, you can work out what that did to your mains.',
    do: (c) => flag(c, 'c2_asked_trouble'),
    choices: [
      { label: 'He says the city needs it.', if: unasked('c2_asked_city'), next: 'odile_city' },
      bye('I\u2019ll hear him.'),
    ],
  },
  odile_early: { who: ODILE, text: 'Go and hear your Surveyor. I\u2019m not going anywhere. None of us are, that\u2019s rather the point.' },
  odile_square: { who: ODILE, text: 'Hear that under the boards? Move your feet.' },
  odile_side: {
    who: ODILE,
    text: 'His drills answer to three relay pumps in the galleries. Shut the pumps and the drills stop dreaming. His Wardens are in there with orders to keep us out. Go on our ropes and we\u2019ll open the gate for you.',
    choices: [
      sideChoice('rope', 'Go on the Reeve\u2019s word. (His Wardens will treat you as a gleaner)'),
      bye('Not yet.'),
    ],
  },
  odile_rope: { who: ODILE, text: 'Good. His second, Idris, went in yesterday and hasn\u2019t come out. If you find him, don\u2019t leave him there.' },
  odile_wait: { who: ODILE, text: 'The gate is open. Mind your feet in there.' },
  odile_bore: { who: ODILE, text: 'The pumps have gone quiet. Whatever is left is at the bore head, and it is his biggest.' },
  odile_after: { who: ODILE, text: 'It\u2019s stopped. Now comes the part you can\u2019t hit with a hook.' },

  crake_intro: {
    who: CRAKE,
    text: 'Miss Vey. Anselm Crake, Charter Survey. Forgive the camp. Half my people are on the wrong side of a rockfall and the Reeve has my ropes.',
    next: 'crake_2',
  },
  crake_2: {
    who: CRAKE,
    text: 'The Long Line means a full winter for both rims, every year. No more Great Valve. Nobody choosing who goes cold. I have checked the figures six times.',
    do: (c) => flag(c, 'c2_met_crake'),
    choices: [
      { label: 'The Reeve says you\u2019ll clear their homes.', next: 'crake_clear' },
      { label: 'And when she breathes in?', next: 'crake_breath' },
      { label: 'What if there is no Line?', next: 'crake_none' },
      { label: 'I carried the Magistrate\u2019s seal on the longest night.', next: 'crake_seal', if: (c) => c.story.route === 'charter' },
      { label: 'The Lantern Ward went dark.', next: 'crake_dark_lantern', if: (c) => c.story.past?.lantern === 'dark' },
      { label: 'The Underbank went dark.', next: 'crake_dark_underbank', if: (c) => c.story.past?.underbank === 'dark' },
      bye('I\u2019ll think about it.'),
    ],
  },
  crake_seal: {
    who: CRAKE,
    text: 'Carrow told me. She said you read the licence on the seal before you took it. So read mine. I would rather you objected to what it says than to what you have heard.',
  },
  crake_dark_lantern: {
    who: CRAKE,
    text: 'I know. The ward school has been sleeping in its coats since the longest night. I went and looked. Weigh that against sixty households. I do, most nights.',
  },
  crake_dark_underbank: {
    who: CRAKE,
    text: 'I know. There are new names chalked up over there since the longest night. I read them on my way to the lift. Weigh that against sixty households. I do, most nights.',
  },
  crake_clear: {
    who: CRAKE,
    text: 'The licence clears the shelves, yes. Sixty households moved up top into heated rooms, most of them for the first time in their lives. I would not call that cruelty. They would.',
    do: (c) => flag(c, 'c2_asked_clear'),
    choices: [
      { label: 'And when she breathes in?', if: unasked('c2_knows_drills'), next: 'crake_breath' },
      { label: 'What if there is no Line?', if: unasked('c2_asked_none'), next: 'crake_none' },
      bye('I see.'),
    ],
  },
  crake_breath: {
    who: CRAKE,
    text: 'A governor can pace the draw to her breathing. Mine is not finished. The drills I ran without it have\u2026 stopped taking instruction.',
    do: (c) => flag(c, 'c2_knows_drills'),
    choices: [
      { label: 'You knew that when they came down here.', next: 'crake_knew' },
      { label: 'What if there is no Line?', if: unasked('c2_asked_none'), next: 'crake_none' },
      bye('We\u2019ll see.'),
    ],
  },
  crake_knew: {
    who: CRAKE,
    text: 'I knew one had. I thought it was a bad bearing. Idris told me it wasn\u2019t, and I sent him in to prove it.',
  },
  crake_none: {
    who: CRAKE,
    text: 'Then every winter somebody stands at your Great Valve and decides who freezes. You have done it once. How did you like it?',
    do: (c) => flag(c, 'c2_asked_none'),
  },
  crake_early: { who: CRAKE, text: 'Have you seen the Reeve? She will tell you I am a vandal. Listen to her anyway. She isn\u2019t wrong about everything.' },
  crake_square: { who: CRAKE, text: 'That noise under the boards. That is mine, I\u2019m afraid.' },
  crake_side: {
    who: CRAKE,
    text: 'Three relay pumps are keeping my drills awake. Shut them and the drills stop. There are gleaners in those galleries who are past listening to their Reeve. Take my licence and my Wardens will stand with you.',
    choices: [
      sideChoice('licence', 'Take the Survey\u2019s licence. (The gleaners in there will treat you as Survey)'),
      bye('Not yet.'),
    ],
  },
  crake_licence: { who: CRAKE, text: 'Thank you. Idris, my second, went in yesterday. If he is alive, please bring him out.' },
  crake_wait: { who: CRAKE, text: 'The gate is open. Please don\u2019t die in there. I have enough of that to write up.' },
  crake_bore: { who: CRAKE, text: 'Quiet, at last. Except the big one. The Sounder. I built it to listen for her.' },
  crake_after: { who: CRAKE, text: 'Well. That is the last of my drills. Let us go and look at what is left.' },

  idris_intro: {
    who: IDRIS,
    text: 'Is that the valvewright? Idris. Second surveyor. I have been arguing with this winch for a day and a half.',
    next: 'idris_2',
  },
  idris_2: {
    who: IDRIS,
    text: 'The lift plate is up and the winch needs charge to lower it. Twenty measures and I can walk out of here.',
    do: (c) => flag(c, 'c2_idris_met'),
    choices: winch,
  },
  idris_wait: { who: IDRIS, text: 'Winch is still waiting. So am I.', choices: winch },
  idris_freed: {
    who: IDRIS,
    text: 'You have saved my legs. Listen. The governor works. All it ever needed was a core that doesn\u2019t pull on her, and a clean one would do. He won\u2019t tell you that. He would have to say out loud that his drills are on raw breath.',
    do: (c) => { flag(c, 'c2_idris_freed'); rep(c, 'charter', 5); c.story.salvage += 4; c.toast('Received 4 salvage.'); },
  },
  idris_after: { who: IDRIS, text: 'I will sit here until it is done. I have had enough of ropes.' },

  relay_w: relay('w'),
  relay_e: relay('e'),
  relay_s: relay('s'),
};

/** Which node a conversation with this map character should open on. */
export function entryNode2(ch: string, c: StoryCtx): string {
  const f = c.story.flags;
  const relaysShut = f.c2_relay_w && f.c2_relay_e && f.c2_relay_s;
  switch (ch) {
    case 'N':
      if (!f.c2_met_nettle) return 'nettle_intro';
      if (!f.c2_drew) return 'nettle_vent';
      if (f.c2_boss_dead) return 'nettle_gone';
      return f.c2_square_cleared || (f.c2_met_odile && f.c2_met_crake) ? 'nettle_drills' : 'nettle_go';
    case 'O':
    case 'K': {
      const who = ch === 'O' ? 'odile' : 'crake';
      if (!f[`c2_met_${who}`]) return `${who}_intro`;
      if (!f.c2_met_odile || !f.c2_met_crake) return `${who}_early`;
      if (!f.c2_square_cleared) return `${who}_square`;
      if (!f.c2_rope && !f.c2_licence) return `${who}_side`;
      if (f.c2_boss_dead) return `${who}_after`;
      return relaysShut ? `${who}_bore` : `${who}_wait`;
    }
    default: // Idris
      if (f.c2_idris_freed) return 'idris_after';
      return f.c2_idris_met ? 'idris_wait' : 'idris_intro';
  }
}
