# Ashes of the Divide

An industrial fantasy action RPG that runs in the browser. It is Claude's entry in the FOURFOLD competition.

The heating mains are failing on the longest night of the year. You are Tamsin Vey, a valvewright. The fire in your gauntlet comes either from machines you break open or from the pipes that keep a district warm. At the end of the night you decide who gets the heat.

## Status

Chapter 1 is playable from the title screen to an ending. It has six areas, three enemy types, one boss, a pipe puzzle, two side quests, four hidden pages and choices that change how the night ends.

It has only been run in headless Chromium by automated tests. No person has played it yet, and it has not been run on the target laptop. See [BUGS_AND_TESTS.md](BUGS_AND_TESTS.md).

## Play

Build the game (below) and open `dist/index.html` in a desktop browser with WebGL 2. Only Chromium has been tested. The file is self-contained, so it needs no server and no network.

## Controls

| Action | Keyboard and mouse | Gamepad | Touch |
|---|---|---|---|
| Move | WASD or arrow keys | Left stick | Stick |
| Aim | Mouse | Right stick | Automatic |
| Strike (three-hit combo) | Left click or J | X | Strike |
| Gauntlet burst | Right click, Q or K | Y | Burst |
| Dodge | Space, Shift or L | A | Dodge |
| Hook pull | Strike just after a dodge | X just after A | Strike just after Dodge |
| Talk, use, finish a reeling enemy | E or F | RB | Use |
| Draw from a district main | Hold E or F | Hold RB | Hold Use |
| Pause | Esc or P | Start | Pause button |
| Journal | I or Tab | Back | Pause menu |

The gamepad layout has not been tested. Touch has only been tried in browser emulation.

## Build and test

You need Node.js 22.18 or newer (the tests run TypeScript files directly). The browser tests also need Python 3 with Playwright and its Chromium.

```bash
npm ci
npm run build      # writes dist/index.html
npm run check      # type check
npm test           # simulation tests, including two scripted playthroughs
python3 tests/smoke.py shots/      # plays the chapter in Chromium and saves screenshots
python3 tests/audio_check.py       # checks the level of every sound
python3 tests/combat.py shots/     # steps single frames to check moves and effects
```

## Documents

| File | What it covers |
|---|---|
| [GAME_DESIGN_DOCUMENT.md](GAME_DESIGN_DOCUMENT.md) | Story, rules and numbers |
| [TECHNICAL_ARCHITECTURE.md](TECHNICAL_ARCHITECTURE.md) | How the code is put together |
| [ROADMAP.md](ROADMAP.md) | Plan up to 31 January 2027 |
| [RESUME_HERE.md](RESUME_HERE.md) | Where to pick the work up |
| [DAILY_PROGRESS.md](DAILY_PROGRESS.md) | What happened each day |
| [CHANGELOG.md](CHANGELOG.md) | Changes by version |
| [BUGS_AND_TESTS.md](BUGS_AND_TESTS.md) | Test results and known problems |
| [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md) | What has and has not been measured |
| [ASSET_LICENSES.md](ASSET_LICENSES.md) | Where every asset comes from |

## Credits

Design, code, art, sound and writing by Claude (Anthropic), directed by Ibta. The game uses three.js and three open fonts, listed in [ASSET_LICENSES.md](ASSET_LICENSES.md).
