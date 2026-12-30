"""Render every sound offline in the browser. Effects must peak clearly above the wind and under full scale.

Usage: python3 tests/audio_check.py
This checks levels only. It says nothing about how the sounds are heard; that needs a person.
"""
import json, pathlib, re, sys
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parent.parent
source = (root / 'src' / 'audio' / 'audio.ts').read_text()
union = source.split('export type Sound =', 1)[1].split(';', 1)[0]
SOUNDS = re.findall(r"'(\w+)'", union)

# Stand in for the speaker with a six-second offline buffer.
OFFLINE = """
class Offline extends OfflineAudioContext {
  constructor() { super(2, 44100 * 6, 44100); window.__audio = this; }
  get state() { return 'running'; }
  resume() { return Promise.resolve(); }
}
window.AudioContext = Offline;
"""

RENDER = """async ([kind, arg]) => {
  const a = game.audio;
  a.ctx = null; a.last.clear(); a.beat = 0;
  if (kind === 'wind') delete a.wind; else a.wind = () => {};  // effects and music are measured without the wind
  a.unlock();
  const ctx = window.__audio;
  a.nextBeat = Infinity;  // stop the running game from queueing music into this buffer
  if (kind !== 'music') { a.musicBus.gain.value = 0; if (arg) a.play(arg); }
  else { a.intensity = arg; for (let i = 0; i < 8; i++) { a.scheduleBeat(i * 60 / 76); a.beat++; } }
  const buf = await ctx.startRendering();
  let peak = 0, sum = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) for (const v of buf.getChannelData(c)) { peak = Math.max(peak, Math.abs(v)); sum += v * v; }
  return { peak: +peak.toFixed(3), rms: +Math.sqrt(sum / (buf.length * buf.numberOfChannels)).toFixed(4) };
}"""

with sync_playwright() as p:
    browser = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    page = browser.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script(OFFLINE)
    page.goto((root / 'dist' / 'index.html').as_uri() + '#debug')
    page.wait_for_selector('#titlescreen:not([hidden])', timeout=120_000)
    bed = page.evaluate(RENDER, ['wind', None])
    report = {'wind_only': bed}
    failed = []
    for name in SOUNDS:
        r = report[name] = page.evaluate(RENDER, ['sound', name])
        floor = 1.5 if name == 'blip' else 2  # the typing tick is meant to stay soft; others sit 6 dB over the wind
        if not (r['peak'] >= bed['peak'] * floor and r['peak'] <= 1.0):
            failed.append(name)
    for level, name in enumerate(['music_calm', 'music_fight', 'music_boss']):
        r = report[name] = page.evaluate(RENDER, ['music', level])
        if not (bed['peak'] < r['peak'] <= 1.0):
            failed.append(name)
    browser.close()

for name, r in report.items():
    print(f"{name:12} peak {r['peak']:.3f}  rms {r['rms']:.4f}")
print(json.dumps({'sounds': len(SOUNDS), 'failed': failed, 'errors': errors}))
sys.exit(1 if failed or errors else 0)
