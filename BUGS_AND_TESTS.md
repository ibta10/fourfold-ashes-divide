# Bugs and tests

## Automated checks, 30 December 2026

| Check | What it covers | Result |
|---|---|---|
| `npm run check` | TypeScript type check | Passes |
| `npm test` | 10 simulation tests: map reachability, page placement, dialogue links, puzzle, ledger, valve forecasts, save and restore, damage and dodge, two scripted playthroughs | 10 of 10 pass |
| `tests/smoke.py` | The built game in headless Chromium: title, dialogue, fights, puzzle, boss, drain, valve, epilogue, menus, bench, death and retry, save and continue, frame-rate readout, phone-sized screen, blocked gamepad | Passes, no script errors |
| `tests/audio_check.py` | Renders each sound offline and checks its peak level | 23 effects and 3 music states pass |

The scripted playthroughs finished with no deaths, in 42 and 49 seconds of game time, and lowest health 86 and 100. The script skips all reading and reacts to attack timing exactly, so these numbers say nothing about how hard or how long the game is for a person.

The browser test jumps the player between places through a debug handle. It does not check that a person can find their way.

## Found and fixed during testing

- Menu and dialogue layers stayed over the whole game because a style rule overrode `hidden`.
- The Lantern Ward page existed in the text but was not on the map.
- The sleeper's eye opened behind the shrine island, out of view.
- The boss floor cracks looked like lightning from a distance.
- The Pump House and the chasm were close to black.
- The hook swing, dodge, block and several other sounds were no louder than the wind.
- The interaction prompt showed behind dialogue.
- On a phone, HUD labels were clipped or wrapped.
- "New game" replaced a saved game without asking.
- In a frame that forbids the gamepad API, reading it would throw and stop the game loop. Found by reading the code. The browser test now simulates such a frame.

## Open

- No person has played it. Difficulty, pacing, length and how the controls feel are unknown.
- It has never run on the target laptop or any real GPU.
- Nobody has listened to the sound or music. Only levels were checked.
- The gamepad layout is untested. Touch movement and buttons are untested.
- Only Chromium has been tried.
- There is one save slot.
