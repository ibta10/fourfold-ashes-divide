// Chapter 1 dialogue. Everyone here is right about something and hiding something.
import type { DialogueNode, StoryCtx } from '../sim/story.ts';
import { charge } from '../sim/ledger.ts';

const CARROW = 'Magistrate Carrow';
const TAMM = 'Foreman Tamm';
const FERRO = 'Nan Ferro';
const BETTE = 'Bette, midwife';
const CASS = 'Warden Cass';
const ILEX = 'Brother Ilex';

const rep = (c: StoryCtx, k: 'charter' | 'underbank' | 'hush', n: number) => { c.story.rep[k] += n; };
const flag = (c: StoryCtx, k: string) => { c.story.flags[k] = true; };
const lampChoices = [
  { label: 'Take it. (Give 20 charge)', if: (c: StoryCtx) => charge(c.ledger) >= 20, next: 'bette_thanks', do: (c: StoryCtx) => { c.giftCharge('underbank', 20); } },
  { label: 'I haven\u2019t got it to give yet.' },
];

export const NODES: Record<string, DialogueNode> = {
  intro: {
    who: 'The longest night',
    text: 'Pressure is falling on both rim mains. The Charter and the Underbank have each sent for the one valvewright they half trust: you, Tamsin Vey.',
    next: 'intro_2',
  },
  intro_2: {
    who: 'The longest night',
    text: 'Magistrate Carrow waits east of the Great Valve. Foreman Tamm waits west. Hear them both before you touch anything.',
  },

  carrow_intro: {
    who: CARROW,
    text: 'Vey. Good. Pressure on both rim mains has fallen by a fifth since dusk, and it is still falling.',
    next: 'carrow_2',
  },
  carrow_2: {
    who: CARROW,
    text: 'The leak is under the Pump House. The Underbank will tell you it is a Charter pipe. I say their illegal taps have been bleeding the mains all winter.',
    next: 'carrow_3',
  },
  carrow_3: {
    who: CARROW,
    text: 'I have forty patients in the infirmary and two hundred people sleeping in the ward school. If the Lantern main goes cold, some of them die. I can show you the list.',
    do: (c) => flag(c, 'met_carrow'),
    choices: [
      { label: 'And the Underbank? Nine hundred people.', next: 'carrow_under' },
      { label: 'I\u2019ll look at the Pump House.' },
    ],
  },
  carrow_under: {
    who: CARROW,
    text: 'They have stoves, blankets and each other. My patients cannot walk to a neighbour. I did not choose which people can.',
  },
  carrow_early: { who: CARROW, text: 'Hear Tamm out if you must. Then we have work.' },
  carrow_twitch: { who: CARROW, text: 'Watch the tenders. They have been twitching all evening.' },
  carrow_route: {
    who: CARROW,
    text: 'You have seen what a surge does to one tender. Picture it in the deep pumps. My seal opens the front gate. The Underbank squatters inside will not be pleased to see it.',
    choices: [
      { label: 'Give me the seal. (Go in as the Charter\u2019s wright)', do: (c) => { c.chooseRoute('charter'); rep(c, 'charter', 15); rep(c, 'underbank', -10); } },
      { label: 'Not yet.' },
    ],
  },
  carrow_wait: { who: CARROW, text: 'The gauges do not wait for us. Go.' },
  carrow_late: { who: CARROW, text: 'The valve is yours. Before you turn it, remember that I showed you names, not numbers.' },

  tamm_intro: {
    who: TAMM,
    text: 'There she is. Charter-trained and Underbank-born. Which one are you tonight?',
    choices: [
      { label: 'The one who fixes the pressure.', next: 'tamm_2' },
      { label: 'Depends who is lying to me.', next: 'tamm_2' },
    ],
  },
  tamm_2: {
    who: TAMM,
    text: 'Three winters running, when the mains ran low, they shut our side first. Quietly, at night. Tonight they\u2019ll do it again and call it a fault.',
    next: 'tamm_3',
  },
  tamm_3: {
    who: TAMM,
    text: 'Something under the Pump House is drinking. We\u2019ve got taps, I won\u2019t pretend otherwise. They take enough to boil water. This is a river.',
    do: (c) => flag(c, 'met_tamm'),
    choices: [
      { label: 'So you do have illegal taps.', next: 'tamm_taps' },
      { label: 'I\u2019ll find your river.' },
    ],
  },
  tamm_taps: { who: TAMM, text: 'We\u2019ve got children. Find the river first, then come and count our cups.' },
  tamm_early: { who: TAMM, text: 'Go on, let her Honour say her piece. I\u2019ll be here.' },
  tamm_twitch: { who: TAMM, text: 'Hear that scraping? That\u2019s a tender off its leash.' },
  tamm_route: {
    who: TAMM,
    text: 'Charter\u2019s got Wardens behind every gate. We\u2019ve got a tunnel they don\u2019t know about. Use ours and you go in as one of us, and their Wardens will treat you like it.',
    choices: [
      { label: 'Show me the tunnel. (Go in with the Underbank)', do: (c) => { c.chooseRoute('underbank'); rep(c, 'underbank', 15); rep(c, 'charter', -10); } },
      { label: 'Not yet.' },
    ],
  },
  tamm_wait: { who: TAMM, text: 'Go careful. Come back with something true.' },
  tamm_late: { who: TAMM, text: 'Whatever you do at that wheel, do it looking at me.' },

  ferro_intro: {
    who: FERRO,
    text: 'Salvage on the bench. I don\u2019t do credit, not tonight.',
    choices: [
      { label: 'Show me what you can do.', do: (c) => c.openBench() },
      { label: 'Tell me about tenders.', next: 'ferro_tenders' },
      { label: 'Later.' },
    ],
  },
  ferro_tenders: {
    who: FERRO,
    text: 'Little maintenance frames. Each runs on a core of bottled sleepfire. Knock one silly, then crack the shell while it\u2019s down, and the core is yours. Nobody was keeping warm with it.',
  },

  bette_intro: {
    who: BETTE,
    text: 'You\u2019re the valvewright. Rosa Dunn is in labour two doors down and her lamp is out. I need twenty measures in it now, not after your politics.',
    do: (c) => flag(c, 'bette_met'),
    choices: lampChoices,
  },
  bette_wait: { who: BETTE, text: 'The lamp, Tamsin.', choices: lampChoices },
  bette_thanks: {
    who: BETTE,
    text: 'There. Look at that. A light for somebody who\u2019s never seen one.',
    do: (c) => { flag(c, 'bette_done'); rep(c, 'underbank', 10); },
  },
  bette_after: { who: BETTE, text: 'A girl. Loud one. Her mother wants to name her for the valvewright. I told her to see what you do tonight first.' },

  cass_intro: {
    who: CASS,
    text: 'Pell went into the Pump House at noon to read the gauges. He hasn\u2019t come out. If you find his tag, bring it to me. I\u2019d rather know.',
    do: (c) => flag(c, 'cass_met'),
  },
  cass_wait: { who: CASS, text: 'Any sign of him?' },
  cass_found: {
    who: CASS,
    text: 'That\u2019s his. He kept a twist of ginger in his coat for the cold tunnels. Stupid thing to remember. Here, take his spares. He\u2019d want them used.',
    do: (c) => { flag(c, 'patrol_returned'); rep(c, 'charter', 10); c.story.salvage += 4; c.toast('Received 4 salvage.'); },
  },
  cass_after: { who: CASS, text: 'I\u2019ll walk the Underbank side tonight. Not on patrol. Only walking.' },

  ilex_intro: { who: ILEX, text: 'You broke the old pump. Good. It was frightened.', next: 'ilex_2' },
  ilex_2: {
    who: ILEX,
    text: 'I opened the drain. The pressure you are hunting goes back down to her. While she is warm, she sleeps.',
    next: 'ilex_3',
  },
  ilex_3: {
    who: ILEX,
    text: 'Your first wrights drew too deep once. You were taught it was an earthquake. It was her turning over, and the Divide grew wider by a street.',
    choices: [
      { label: 'People will freeze tonight because of this wheel.', next: 'ilex_count' },
      { label: 'How do you know she would wake?', next: 'ilex_proof' },
    ],
  },
  ilex_count: {
    who: ILEX,
    text: 'Some will. I have counted them as carefully as your Magistrate counts hers. I found fewer than a waking would take.',
    next: 'ilex_choice',
  },
  ilex_proof: {
    who: ILEX,
    text: 'Put your hand on the floor. That is her breathing faster because you fought in her bed.',
    next: 'ilex_choice',
  },
  ilex_choice: {
    who: ILEX,
    text: 'The wheel is yours now. Close it and there is nearly heat enough for both rims tonight. And she will stir.',
    choices: [
      { label: 'Close the drain. The city needs the heat.', next: 'ilex_closed', do: (c) => { c.closeDrain(); rep(c, 'hush', -30); rep(c, 'charter', 5); rep(c, 'underbank', 5); } },
      { label: 'Leave it open. Let her sleep.', next: 'ilex_open', do: (c) => { flag(c, 'drain_decided'); rep(c, 'hush', 30); } },
    ],
  },
  ilex_closed: { who: ILEX, text: 'Then stand very still when the ground moves, and remember that you asked it to.' },
  ilex_open: { who: ILEX, text: 'Thank you. Now go and choose who shivers. I am sorry that it is you.' },
  ilex_after: { who: ILEX, text: 'Listen for her on your way up.' },
  ilex_wait: { who: ILEX, text: 'Step away from the wheel. The pump will not let you near it.' },
};

/** Which node a conversation with this map character should open on. */
export function entryNode(ch: string, c: StoryCtx): string {
  const f = c.story.flags;
  switch (ch) {
    case 'C':
    case 'T': {
      const who = ch === 'C' ? 'carrow' : 'tamm';
      if (!f[`met_${who}`]) return `${who}_intro`;
      if (!f.met_carrow || !f.met_tamm) return `${who}_early`;
      if (!f.tutorial_cleared) return `${who}_twitch`;
      if (!c.story.route) return `${who}_route`;
      return f.drain_decided ? `${who}_late` : `${who}_wait`;
    }
    case 'F': return 'ferro_intro';
    case 'M': return f.bette_done ? 'bette_after' : f.bette_met ? 'bette_wait' : 'bette_intro';
    case 'W':
      if (f.patrol_returned) return 'cass_after';
      if (f.patrol_tag) return 'cass_found';
      return f.cass_met ? 'cass_wait' : 'cass_intro';
    default:
      if (!f.boss_dead) return 'ilex_wait';
      return f.drain_decided ? 'ilex_after' : 'ilex_intro';
  }
}
