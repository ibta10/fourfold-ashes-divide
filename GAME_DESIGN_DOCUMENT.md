# Game design document

This describes what is in the game now. Plans are in [ROADMAP.md](ROADMAP.md).

## Core idea

Fighting power and winter heat are the same substance. Every charge in your gauntlet came from somewhere, and the game remembers where. Drawing from a district's main is quick and safe for you, and that district has less heat when the night is decided. Tearing a core out of a machine costs nobody anything, but you have to get close and take a risk. The final choice then plays out with whatever you did along the way.

## Setting

A city stands on both rims of a chasm called the Divide. It is heated by sleepfire, piped up from below. The official record says the Divide widened in an earthquake. In fact something is asleep under the city, the warmth is hers, and drawing too hard once made her turn over.

## People

| Character | Side | What they want | What complicates it |
|---|---|---|---|
| Magistrate Carrow | The Charter (Lantern Ward) | Heat for forty patients and two hundred people sleeping in the ward school | The Charter hid the cause of the Divide, and the Underbank says it has been cut off first three winters running |
| Foreman Tamm | The Underbank | Heat for nine hundred people | The Underbank runs illegal taps |
| Brother Ilex | The Stillwardens | Keep the sleeper asleep | He opened the drain that is causing tonight's pressure loss |

Also: Nan Ferro, who upgrades your gear. Bette, a midwife. Warden Cass, who has lost a man in the Pump House.

## Chapter 1

1. Junction Yard. Hear Carrow and Tamm.
2. Two maintenance machines tear loose. This fight teaches striking, dodging and taking cores.
3. Choose a way into the Pump House: Carrow's seal opens the front gate, or Tamm's tunnel opens a back door.
4. Pump House. Fight through, then route pressure to the lift.
5. Deep Pump. Fight the Stoker.
6. Brother Ilex offers you the drain wheel.
7. Back at the Great Valve, feed the Lantern Ward, feed the Underbank, or split the city reserve.

A small shrine across a bridge over the Divide is optional.

## The sleepfire ledger

- The gauntlet holds 100 charge, or 130 with the Deep Cell upgrade.
- Drawing from a district main gives 26 a second. Each district's line holds 100. Its lamps and windows dim as you draw.
- Finishing a staggered machine gives 25 clean charge. The Stoker gives 30.
- A gauntlet burst costs 25, or 18 with the Governor Coil. District charge burns first and clean charge last.
- At the Great Valve, a district's heat is: 100, minus what you drew, plus any of its charge you did not spend, plus what you gave it, plus its share of the city reserve.
- The reserve is 100. It is 160 if you close the drain.
- Clean charge then tops up whichever district is closest to warm.
- 160 or more is warm. 120 to 159 is thin. Below 120 is dark.

With the drain open and nothing drawn, an even split leaves both districts at 150, which is thin. Saving 20 clean charge lifts both to warm. That gives the player a reason to fight for cores instead of drawing from the mains.

## Combat

| Move | Numbers |
|---|---|
| Valve hook, three hits | 12, 13 and 24 damage |
| Gauntlet burst | 30 damage, range 6.8, narrow cone, drops a Warden's guard for 4 seconds |
| Dodge | 30 stamina, 0.26 seconds untouchable |
| Hook pull | A fresh strike during a dodge or within a quarter second after it. 14 damage. Drags enemies in, opens a Warden's guard for 2.5 seconds and stops a tender's or sapper's wind-up. The Stoker takes the damage but does not move |
| Counter | Dodge within 0.35 seconds of an attack that would have caught you, either out of it or through it. For 0.7 seconds the next hook pull does half again as much damage and twice the stagger pressure |
| Stagger | Enough pressure on an enemy staggers it. It then takes 40% more damage, and any enemy but the Stoker can be finished with E |
| Steam valves | A hit valve stuns and damages everything within 4.4, including you if you stand close. 11 second cooldown |

Health is 100 and returns slowly out of combat. Stamina is 100 and returns at 34 a second.

Attacks show a red-orange mark on the ground before they land. Each kind has its own sound cue. When the aim locks, a glint flashes over the attacker, and that is the moment to move. Only a few enemies may attack at once.

Hurt enemies show two bars: health, and the pressure that builds towards a stagger.

| Enemy | Health | Damage | Behaviour |
|---|---|---|---|
| Tender (machine) | 46 | 11 | Circles, then lunges |
| Warden (person) | 82 | 16 | Shield blocks frontal strikes and turns slowly |
| Sapper (person) | 40 | 14 | Keeps distance and throws fire flasks. The flasks also hurt other enemies |
| The Stoker (boss) | 560 | 22 | Slams up close and charges from afar. Stuns itself on walls. Calls two tenders at 60% health and speeds up and leaves fire at 30% |

The route changes who guards the way in. The front gate has two sappers and a tender. The back door has a warden and a tender.

## Difficulty

| Setting | Damage taken | Enemies attacking at once | Wind-up time |
|---|---|---|---|
| Story | 45% | 1 | 120% |
| Standard | 100% | 2 | 100% |
| Hard | 135% | 3 | 85% |

No person has tuned these by playing.

## Upgrades

Bought from Nan Ferro with salvage from defeated enemies.

| Upgrade | Cost | Effect |
|---|---|---|
| Governor Coil | 6 | Burst costs 18 |
| Tempered Hook | 6 | Hook hits 35% harder |
| Bellows Lining | 4 | Stamina returns 50% faster |
| Deep Cell | 7 | Gauntlet holds 130 |

## Lift puzzle

A 5 by 3 grid of pipes to rotate. The short solution runs through the Underbank's feed cell and takes 20 from their line. A longer solution leaves it alone.

## Side quests and pages

- A lamp for a birth: give Bette 20 charge for a woman in labour.
- Missing patrol: find Warden Pell's tag in the Pump House and take it to Cass.
- Four pages of hidden history, one each in the Underbank, the Lantern Ward, the Deep Pump and the shrine.

Both quests add lines to the epilogue.

## Choices and endings

The way in, the drain and the valve are the main decisions. The route changes who guards the entrance and your standing with each side. The drain changes how much heat there is and whether the city shakes before dawn. The valve sets the result for each district.

There are 14 epilogue titles. A script that enumerates ledger states confirmed that all 14 can be reached. They have not all been played. Reputation with the three sides is tracked, but in this chapter it only changes one closing line.

## Look and sound

The camera looks down at an angle. It is night and snowing. Lantern Ward light is amber, Underbank light is red, and clean sleepfire is blue. All sound is synthesized: a slow theme in the streets, percussion in fights and a busier layer for the boss.
