# Technical architecture

## Stack

TypeScript and Three.js, bundled by esbuild into one HTML file. It runs anywhere with a modern browser, including an itch.io page, needs no paid tools and no engine install, and builds the same way from the lockfile. The cost of this choice is that there is no visual editor: levels, models and textures are all code.

## Layout

| Path | Contents |
|---|---|
| `src/sim/` | Game rules: world step, enemy AI, collision and pathfinding, the sleepfire ledger, story state, the pipe puzzle |
| `src/content/` | The map, dialogue, lore pages, epilogue text and tuning tables |
| `src/render/` | Three.js scene: level geometry, characters, effects, procedural textures, camera and post-processing |
| `src/ui/` | HTML overlay: HUD, dialogue, menus, title screen, styles |
| `src/audio/` | Synthesized sound effects and music |
| `src/input.ts` | Keyboard, mouse, gamepad and touch, reduced to one `InputFrame` |
| `src/main.ts` | Boot, game loop, modes, saving and settings |
| `tests/` | Unit tests, a scripted player, browser playthrough, frame-stepped combat check, sound level check |

## Simulation and presentation

`src/sim` has no DOM or rendering code. `World.step(input)` advances the game by 1/60 second and pushes `SimEvent` records (a hit, a discharge, a toast, a door opening) onto a queue. `main.ts` drains the queue and passes each event to the renderer, the audio engine and the UI. This lets the tests play the whole chapter in Node in a fraction of a second.

The loop uses a fixed step with an accumulator, capped at five steps per rendered frame. Below about 12 frames a second the game slows down instead of skipping.

## Saving

A checkpoint is a plain object (`SaveData`, version 1) holding position, health, story flags, ledger, spawned groups and puzzle state. Checkpoints happen on entering a new area out of combat, clearing a group, closing a dialogue, buying an upgrade and solving the puzzle. The save is kept in `localStorage` under `ashes.save.v1`, settings under `ashes.settings.v1`. All storage access is wrapped in `try`, so the game still runs where storage is blocked.

The map is not stored. Doors and enemies are rebuilt from the story flags on load.

## Rendering

- Static level geometry is merged by material, so the city costs few draw calls.
- Windows are instanced, with brightness per district so they can dim with the ledger.
- A pool of 10 point lights (6 on Low) is assigned to the lamps nearest the player.
- One directional light casts shadows.
- Bloom and a colour grade run after the scene. Walls in front of the player fade with a dithered shader patch.
- Low renders at 75% resolution without bloom or shadows. Medium renders at full resolution. High allows up to 1.5 times on dense screens and uses larger shadow maps.
- If play is slower than 40 frames a second early on, and the player has not picked a setting, graphics drop to Low once.

The simulation removes a dead enemy at once. The renderer keeps its model for a few seconds to play the death, so bodies on screen never affect the rules.

## Build

`build.mjs` bundles `src/main.ts`, inlines the styles, page markup and fonts, and writes two files. `dist/index.html` is the complete game. `dist/artifact.html` is the same content without the outer document tags, for hosts that add their own.

Opening the page with `#debug` exposes `window.game`, which the browser tests use to move the player and read state.

## Adding content

- Dialogue: add nodes to `content/dialogue.ts` and route to them in `entryNode`. A unit test checks that every link resolves.
- Enemy: add stats in `content/stats.ts`, behaviour in `sim/ai.ts` and a model in `render/actors.ts`.
- Area: extend the rows, zones and spawn regions in `content/map.ts`.

The game assumes a single map. A second chapter needs map loading and a change to the save format first.
