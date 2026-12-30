"""Drive single frames of the built game to check combat through real key presses, and to
photograph effects that only last a few frames.

Usage: python3 tests/combat.py [screenshot_dir]
"""
import json, pathlib, sys, time
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parent.parent
out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else root / 'shots')
out.mkdir(parents=True, exist_ok=True)
errors, report = [], {}

# Replace the browser's frame clock with one this script advances.
MANUAL_FRAMES = """
(() => {
  const queue = [];
  let clock = null;
  window.requestAnimationFrame = (callback) => queue.push(callback);
  window.__frames = (count, ms = 1000 / 60) => {
    for (let i = 0; i < count; i++) {
      clock = (clock ?? performance.now()) + ms;
      for (const callback of queue.splice(0)) callback(clock);
    }
  };
})();
"""

SCENE = """() => {
  const w = new game.World('standard');
  w.story.flags.tutorial_cleared = true;  // no scripted spawns
  const m = w.marker('C');
  w.player.x = m.x;
  w.player.z = m.z + 3;
  game.start(w, false);
}"""

# A direction from the player with room to fight in; east and west read best on screen.
OPEN = """() => {
  const w = game.world, p = w.player;
  return [0, Math.PI, Math.PI / 4, 3 * Math.PI / 4, -Math.PI / 4, -3 * Math.PI / 4, Math.PI / 2, -Math.PI / 2]
    .find((a) => w.grid.lineOfSight(p.x, p.z, p.x + Math.cos(a) * 7, p.z + Math.sin(a) * 7));
}"""

SPAWN = """([kind, a, distance, state]) => {
  const w = game.world, p = w.player;
  w.enemies.length = 0;
  const e = w.addEnemy(kind, 'tutorial', p.x + Math.cos(a) * distance, p.z + Math.sin(a) * distance);
  Object.assign(e, { facing: a + Math.PI, cd: 99, ...state });
  return e.id;
}"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    page = browser.new_page(viewport={'width': 960, 'height': 600})
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script(MANUAL_FRAMES)
    page.goto((root / 'dist' / 'index.html').as_uri() + '#debug')
    for _ in range(200):
        page.evaluate('__frames(1)')
        if page.evaluate('!!window.game'):
            break
        time.sleep(0.1)

    def frames(count, ms=1000 / 60):
        page.evaluate(f'__frames({count}, {ms})')

    def shot(name):
        page.screenshot(path=str(out / f'combat_{name}.png'))

    def seen(kind):
        return page.evaluate(f"(window.__seen || []).includes('{kind}')")

    def watch():
        page.evaluate("""() => {
          window.__seen = [];
          const w = game.world, emit = Object.getPrototypeOf(w).emit;
          w.emit = function (e) { window.__seen.push(e.t); emit.call(this, e); };
        }""")

    def scene():
        page.evaluate(SCENE)
        time.sleep(0.8)  # the curtain is on a real timer
        frames(20, 100)
        watch()

    def until(kind, limit=90):
        for _ in range(limit):
            if seen(kind):
                return True
            frames(1)
        return False

    # Hook pull, from the keyboard: dodge, then a fresh strike.
    scene()
    a = page.evaluate(OPEN)
    page.evaluate(SPAWN, ['tender', a, 5.5, {'state': 'stun', 'dur': 99}])
    frames(10)
    distance = "Math.hypot(game.world.enemies[0].x - game.world.player.x, game.world.enemies[0].z - game.world.player.z)"
    before = page.evaluate(distance)
    at = page.evaluate('(() => { const e = game.world.enemies[0]; return game.renderer.project(e.x, 0.9, e.z); })()')
    page.mouse.move(at['x'], at['y'])
    frames(2)
    page.keyboard.press('Space')
    frames(2)
    page.keyboard.press('j')
    assert until('hooked'), 'dodge then strike did not hook'
    frames(3)
    shot('1_hook')
    frames(30)
    report['hook_distance'] = [round(before, 2), round(page.evaluate(distance), 2)]
    assert page.evaluate(distance) < 2.0, 'the tender was not dragged in'
    report['bars_shown'] = page.locator('#foes .foe:visible').count()
    assert report['bars_shown'] == 1, 'no health bar over the hurt enemy'
    shot('2_bars')

    # The glint when a Warden commits, then a last-moment dodge for a counter.
    scene()
    a = page.evaluate(OPEN)
    page.evaluate(SPAWN, ['warden', a, 2.2, {'state': 'windup', 'attack': 'baton', 'dur': 0.7, 't': 0.44}])
    frames(5)
    shot('3_glint')
    page.evaluate('game.world.enemies[0].t = 0.62')
    page.keyboard.down('a' if abs(a) < 1.6 else 'd')
    page.keyboard.press('Space')
    assert until('evade', 30), 'a late dodge did not count'
    page.keyboard.up('a' if abs(a) < 1.6 else 'd')
    frames(2)
    shot('4_counter')
    assert page.evaluate('game.world.player.hp') == 100

    # Recoil on a heavy hit.
    scene()
    a = page.evaluate(OPEN)
    page.evaluate(SPAWN, ['warden', a, 2.0, {'state': 'stun', 'dur': 99}])
    frames(10)
    page.evaluate('(() => { const w = game.world, e = w.enemies[0]; w.damageEnemy(e, 20, 0, w.player.x, w.player.z, 0.9, true); game.drain(); })()')
    frames(3)
    shot('5_recoil')

    # A Warden falls, lies, and fades.
    page.evaluate('(() => { const w = game.world, e = w.enemies[0]; w.damageEnemy(e, 999, 0, w.player.x, w.player.z, 0, true); game.drain(); })()')
    frames(8)
    shot('6_falling')
    frames(40)
    shot('7_down')
    assert page.evaluate('game.renderer.dying.length') == 1
    frames(45, 100)
    assert page.evaluate('game.renderer.dying.length') == 0, 'the body never cleared'

    # Finishing a staggered machine.
    scene()
    a = page.evaluate(OPEN)
    page.evaluate(SPAWN, ['tender', a, 1.8, {'state': 'stagger', 'dur': 99, 'hp': 20}])
    frames(10)
    page.keyboard.press('e')
    assert until('core', 20), 'E did not take the core'
    frames(9)
    shot('8_finisher')
    frames(30)
    shot('9_wreck')

    # The Stoker: balance bar, then the wreck.
    scene()
    a = page.evaluate(OPEN)
    page.evaluate(SPAWN, ['stoker', a, 5.0, {'state': 'stun', 'dur': 99, 'poise': 70}])
    frames(20, 50)
    report['boss_balance'] = page.evaluate("document.getElementById('boss-poise').style.width")
    shot('10_boss')
    page.evaluate('(() => { const w = game.world, e = w.enemies[0]; w.damageEnemy(e, 9999, 0, w.player.x, w.player.z, 0, true); game.drain(); })()')
    frames(20, 100)
    shot('11_boss_down')
    frames(60, 100)
    assert page.evaluate('game.renderer.dying.length') == 0

    browser.close()

report['errors'] = errors
print(json.dumps(report, indent=1))
sys.exit(1 if errors else 0)
