# Performance report

Target: Ryzen 7 4800H, GTX 1650 Ti (4 GB), 16 GB RAM.

**The game has not been run on that machine, or on any real GPU. No frame rate is claimed.**

## Measured on 31 December 2026

| Measure | Value | Conditions |
|---|---|---|
| Size of `dist/index.html` | 935 KB | One file, fonts included |
| Draw calls, one frame | 402 | Wide shot of the city at the end of the chapter, Medium, all passes counted |
| Triangles, one frame | 81,315 | Same frame |
| Simulation cost per step | 0.010 ms | Node 22.24 on a 2.3 GHz Intel Xeon cloud machine, includes the scripted player's own decisions, 54,270 steps |

Draw calls and triangles vary by a few percent from run to run, with the particles and enemies on screen.

The browser tests render in software (SwiftShader). Their frame rates are not representative, so they are not listed.

## How to measure on the laptop

1. Open `dist/index.html`, then Settings, Frame rate, Show.
2. Make sure the browser is using the GTX 1650 Ti, not the integrated graphics.
3. Note the average and longest frame in Junction Yard, the Lantern Ward and the Stoker fight, on Medium and on High.

The results belong in this file.

## What the renderer does to stay light

Static geometry is merged by material, windows are instanced, only the 10 nearest lamps get real lights, and one light casts shadows. See [TECHNICAL_ARCHITECTURE.md](TECHNICAL_ARCHITECTURE.md) for the quality levels and the automatic step down to Low.
