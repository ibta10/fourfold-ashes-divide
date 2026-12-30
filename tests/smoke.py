"""Play the built game in a real browser and fail on any script error.

Usage: python3 tests/smoke.py [screenshot_dir]
The browser here renders in software, so frame rates measured by this script say nothing about real hardware.
"""
import json, pathlib, sys, time
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parent.parent
out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else root / 'shots')
out.mkdir(parents=True, exist_ok=True)
errors, report = [], {}

with sync_playwright() as p:
    browser = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'])
    page = browser.new_page(viewport={'width': 1280, 'height': 720})
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'fonts.g' not in m.text and 'ERR_' not in m.text else None)

    def shot(name, settle=1.5):
        time.sleep(settle)
        page.screenshot(path=str(out / f'{name}.png'))

    def hidden(sel):
        assert not page.locator(sel).is_visible(), f'{sel} should be hidden'

    def js(code):
        return page.evaluate(code)

    t0 = time.time()
    page.goto((root / 'dist' / 'index.html').as_uri() + '#debug')
    page.wait_for_selector('#titlescreen:not([hidden])', timeout=120_000)
    report['seconds_to_title_software'] = round(time.time() - t0, 1)
    shot('01_title', 4)
    hidden('#modal')
    hidden('#dialogue')

    page.get_by_role('button', name='New game').click()
    page.wait_for_selector('#dialogue:not([hidden])', timeout=60_000)
    shot('02_intro', 3)
    for _ in range(12):
        if not js('!!game.world.dialogue'):
            break
        page.keyboard.press('e')
        time.sleep(0.4)
    assert not js('!!game.world.dialogue'), 'intro did not close'
    shot('03_start', 3)
    hidden('#modal')
    hidden('#dialogue')

    before = js('[game.world.player.x, game.world.player.z]')
    page.keyboard.down('a')
    time.sleep(2.5)
    page.keyboard.up('a')
    after = js('[game.world.player.x, game.world.player.z]')
    assert after[0] < before[0] - 1, f'player did not move left: {before} -> {after}'

    # Scene helpers: set story state directly, then let the game run.
    def place(x, z):
        js(f'(() => {{ const w = game.world; w.player.x = {x}; w.player.z = {z}; }})()')

    def mark(ch, dx=0, dz=3):
        m = js(f"(() => {{ const m = game.world.marker('{ch}'); return [m.x, m.z]; }})()")
        place(m[0] + dx, m[1] + dz)

    mark('T', 1.2, 2.2)
    shot('04_tamm', 3)
    page.keyboard.press('e')
    time.sleep(0.8)
    shot('05_dialogue', 2.5)
    for _ in range(20):
        if not js('!!game.world.dialogue'):
            break
        page.keyboard.press('e')
        time.sleep(0.35)
        if js('game.world.choices().length > 0'):
            time.sleep(1.5)
            page.keyboard.press('1')
            time.sleep(0.4)
    assert js('!!game.world.story.flags.met_tamm'), 'did not meet Tamm'

    js("game.world.story.flags.met_carrow = true")
    time.sleep(0.5)
    place(48, 46)
    shot('06_tutorial_fight', 2.0)
    page.mouse.click(700, 300)
    shot('07_swing', 0.2)

    js("(() => { const w = game.world; w.story.flags.tutorial_cleared = true; w.enemies.length = 0; w.chooseRoute('underbank'); w.player.hp = 100; })()")
    place(21, 36)
    shot('08_underbank', 3)
    place(80, 40)
    shot('09_lantern', 3)
    place(40, 24)
    shot('10_pumphouse', 3)
    js("game.world.ledger.held.clean = 60; game.world.ledger.held.lantern = 30; game.world.ledger.drawn.lantern = 45")
    page.mouse.move(900, 250)
    page.mouse.click(900, 250, button='right')
    shot('11_burst', 0.25)

    mark('Q', 0, 2)
    page.keyboard.press('e')
    page.wait_for_selector('.pipes', timeout=20_000)
    shot('12_puzzle', 1.5)
    js("(() => { const s = {5:0,6:0,7:1,8:0,9:0,11:0,12:0,13:3}; for (const [i,r] of Object.entries(s)) game.world.puzzle[+i].rot = r; })()")
    page.locator('.pipes button').nth(0).is_disabled()
    js("game.world.commitPuzzle(); game.ui.close()")
    mark('B', 0, 5)
    js("game.world.player.hp = 100")
    shot('13_boss', 4.0)
    shot('14_boss_attack', 1.2)

    js("(() => { const w = game.world; w.enemies.length = 0; w.story.flags.boss_dead = true; w.player.hp = 100; w.dead = false; })()")
    mark('I', 0, 2.4)
    shot('15_drain', 3)
    page.keyboard.press('e')
    time.sleep(0.6)
    for _ in range(24):
        if not js('!!game.world.dialogue'):
            break
        if js('game.world.choices().length > 0'):
            time.sleep(1.8)
            page.keyboard.press('1')
        else:
            page.keyboard.press('e')
        time.sleep(0.45)
    assert js('game.world.ledger.drainClosed'), 'drain was not closed'
    shot('16_stir', 3.2)
    # The cinematic clock advances at most 0.1 s per frame, so it runs long under software rendering.
    page.wait_for_function("game.mode === 'play'", timeout=90_000)

    mark('G', 1, 3)
    shot('17_great_valve', 2.5)
    report['valve_prompt'] = js('game.world.prompt()')
    page.keyboard.press('e')
    page.wait_for_selector('.allocs', timeout=20_000)
    shot('18_allocation', 1.0)
    page.get_by_role('button', name='Feed the Lantern Ward').click()
    page.get_by_role('button', name='Turn the wheel').click()
    shot('19_finale', 3.5)
    page.wait_for_selector('#modal.epilogue', timeout=60_000)
    shot('20_epilogue', 9)
    report['ending'] = page.locator('#panel h2').inner_text()

    report['render'] = js('game.renderer.stats()')
    page.get_by_role('button', name='Return to title').click()
    page.wait_for_selector('#titlescreen:not([hidden])')

    # A fresh game for the menus, the bench, death and saving.
    def finish_talking():
        for _ in range(24):
            if not js('!!game.world.dialogue'):
                return
            if js('game.world.choices().length > 0'):
                time.sleep(1.8)
                page.keyboard.press('1')
            else:
                page.keyboard.press('e')
            time.sleep(0.4)
        raise AssertionError('dialogue did not finish')

    page.get_by_role('button', name='New game').click()
    page.wait_for_selector('#dialogue:not([hidden])', timeout=60_000)
    finish_talking()
    page.keyboard.press('Escape')
    page.wait_for_selector('#panel h2')
    shot('23_pause')
    page.get_by_role('button', name='Settings').click()
    shot('24_settings', 0.6)
    page.get_by_role('button', name='Low').click()
    assert js('game.renderer.quality') == 'low'
    page.get_by_role('button', name='Medium').click()
    page.get_by_role('button', name='Show').click()
    time.sleep(1.5)
    report['fps_readout_software'] = page.locator('#fps').inner_text()
    assert 'fps' in report['fps_readout_software'], 'frame-rate readout did not appear'
    page.get_by_role('button', name='Hide').click()
    hidden('#fps')
    page.get_by_role('button', name='Back').click()
    page.get_by_role('button', name='Journal').click()
    shot('25_journal', 0.6)
    page.keyboard.press('Escape')
    page.get_by_role('button', name='Resume').click()
    assert not js('!!game.ui.modal'), 'pause did not close'

    js('game.world.story.salvage = 12')
    mark('F', 0, 2.4)
    page.keyboard.press('e')
    time.sleep(0.5)
    page.wait_for_selector('#dialogue:not([hidden])')
    time.sleep(1.5)
    page.keyboard.press('1')
    page.wait_for_selector('.wares', timeout=20_000)
    shot('26_bench', 0.8)
    page.get_by_role('button', name='6 salvage').first.click()
    assert js('game.world.story.upgrades.length') == 1, 'upgrade not bought'
    page.get_by_role('button', name='Step back').click()

    js('game.world.damagePlayer(500, 0, 0)')
    page.wait_for_selector('#panel h2:has-text("The cold takes you")', timeout=20_000)
    shot('27_death', 0.8)
    page.get_by_role('button', name='Retry from checkpoint').click()
    time.sleep(1.5)
    assert js('!game.world.dead && game.world.player.hp > 0'), 'retry did not revive'
    assert js('game.world.story.upgrades.length') == 1, 'upgrade lost on retry'

    page.reload()
    page.wait_for_selector('#titlescreen:not([hidden])', timeout=120_000)
    page.get_by_role('button', name='New game').click()
    page.get_by_role('button', name='Keep my save').click()
    page.get_by_role('button', name='Continue').click()
    time.sleep(2)
    assert js("game.mode") == 'play' and js('game.world.story.upgrades.length') == 1, 'save did not load'

    phone = browser.new_page(viewport={'width': 390, 'height': 780}, has_touch=True, is_mobile=True, device_scale_factor=1)
    phone.on('pageerror', lambda e: errors.append('phone: ' + str(e)))
    # Some embedded frames forbid the gamepad API. The game must keep running there.
    phone.add_init_script("navigator.getGamepads = () => { throw new DOMException('blocked', 'SecurityError'); };")
    phone.goto((root / 'dist' / 'index.html').as_uri() + '#debug')
    phone.wait_for_selector('#titlescreen:not([hidden])', timeout=120_000)
    time.sleep(3)
    phone.screenshot(path=str(out / '21_phone_title.png'))
    phone.get_by_role('button', name='New game').tap()
    phone.wait_for_selector('#dialogue:not([hidden])', timeout=60_000)
    for _ in range(10):
        if not phone.evaluate('!!game.world.dialogue'):
            break
        phone.locator('#dialogue .plate').tap()
        time.sleep(0.4)
    time.sleep(3)
    phone.screenshot(path=str(out / '22_phone_play.png'))
    before = phone.evaluate('game.world.time')
    time.sleep(2)
    assert phone.evaluate('game.world.time') > before, 'the game loop stopped'
    report['phone_scroll_width'] = phone.evaluate('document.documentElement.scrollWidth')
    browser.close()

report['errors'] = errors
print(json.dumps(report, indent=1))
sys.exit(1 if errors else 0)
