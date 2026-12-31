// Glue: the fixed-step loop, screen flow, saving and event routing.
import { Audio } from './audio/audio.ts';
import { Input, type MenuKey } from './input.ts';
import { Renderer } from './render/renderer.ts';
import { TICK, type SimEvent } from './sim/types.ts';
import { World, migrate, saveFinished, type SaveData } from './sim/world.ts';
import { UI, type Settings } from './ui/ui.ts';

const SAVE_KEY = 'ashes.save.v1';
const SETTINGS_KEY = 'ashes.settings.v1';

// Storage can be missing or refuse writes (private windows); the game must run regardless.
function read<T>(key: string): T | null {
  try {
    const s = localStorage.getItem(key);
    return s ? (JSON.parse(s) as T) : null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* progress simply is not kept */
  }
}

function boot() {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const loading = document.getElementById('loading')!;
  const curtain = document.getElementById('curtain')!;
  const stored = read<Partial<Settings>>(SETTINGS_KEY);
  const settings: Settings = { difficulty: 'standard', quality: 'medium', volume: 0.9, shake: true, fps: false, ...stored };
  let qualityChosen = !!stored;

  let renderer: Renderer;
  try {
    renderer = new Renderer(canvas);
  } catch {
    loading.textContent = 'This game needs WebGL. Try a current browser with hardware acceleration on.';
    return;
  }
  const audio = new Audio();
  const input = new Input(canvas);
  input.onGesture = () => audio.unlock();

  let world = new World(settings.difficulty);
  let mode: 'title' | 'play' | 'cinema' = 'title';
  let cinema = { t: 0, dur: 0, skippable: true, done: () => {} };
  // freeze is hit-stop; slow is the brief stretch of time after a last-moment dodge.
  let freeze = 0, slow = 0, acc = 0, clock = 0, deathTimer = -1, aim = -Math.PI / 2;
  let stirPending = false;
  let saved: SaveData | null = null;
  let switching = false;
  const perf = { frames: 0, total: 0 };
  const fpsBox = document.getElementById('fps')!;
  const meter = { frames: 0, time: 0, worst: 0 };

  const ui = new UI({
    world: () => world,
    settings,
    applySettings() {
      if (renderer.quality !== settings.quality) {
        qualityChosen = true;
        renderer.setQuality(settings.quality);
      }
      renderer.shakeEnabled = settings.shake;
      audio.setVolume(settings.volume);
      fpsBox.hidden = !settings.fps;
      world.difficulty = settings.difficulty;
      write(SETTINGS_KEY, settings);
    },
    newGame: () => start(new World(settings.difficulty), true),
    continueGame() {
      const s = loadSave();
      if (s) start(restore(s), false);
    },
    hasSave: () => !!loadSave(),
    closed() {
      input.release();
      if (stirPending && !world.dialogue && mode === 'play') {
        stirPending = false;
        audio.play('stir');
        play('eye', 5.2, true, () => renderer.setShot('play'));
      }
    },
    retry() {
      const s = world.checkpoint ?? loadSave();
      start(s ? restore(s) : new World(settings.difficulty), false);
    },
    quit: () => toTitle(),
    save() {
      world.saveCheckpoint();
      persist();
    },
    turnValve(choice) {
      world.turnGreatValve(choice);
      persist();
      audio.play('door');
      audio.play('open');
      play('finale', 4, false, () => ui.open('epilogue'));
    },
    sound: (name) => audio.play(name),
    device: () => input.device,
  });

  function loadSave(): SaveData | null {
    const raw = read<Parameters<typeof migrate>[0]>(SAVE_KEY);
    const s = raw && migrate(raw);
    return s && !saveFinished(s) ? s : null;
  }

  function restore(s: SaveData) {
    const w = World.restore(s);
    w.difficulty = settings.difficulty;
    return w;
  }

  function persist() {
    if (mode !== 'title' && world.checkpoint && world.checkpoint !== saved) {
      saved = world.checkpoint;
      write(SAVE_KEY, saved);
    }
  }

  function attach(w: World) {
    world = w;
    renderer.load(w);
    ui.clearTransient();
    input.release();
    freeze = slow = acc = 0;
    deathTimer = -1;
    stirPending = false;
  }

  function play(shot: 'eye' | 'finale', dur: number, skippable: boolean, done: () => void) {
    mode = 'cinema';
    cinema = { t: 0, dur, skippable, done };
    renderer.setShot(shot);
    ui.showHud(false);
    input.showTouch(false);
  }

  function endCinema() {
    const done = cinema.done;
    // The finale keeps its camera behind the epilogue.
    if (renderer.shot === 'eye') {
      mode = 'play';
      ui.showHud(true);
      input.showTouch(true);
      input.release();
    }
    cinema.done = () => {};
    cinema.dur = Infinity;
    done();
  }

  function start(w: World, intro: boolean) {
    if (switching) return;
    switching = true;
    audio.unlock();
    ui.close(false);
    curtain.classList.add('on');
    setTimeout(() => {
      switching = false;
      attach(w);
      mode = 'play';
      renderer.setShot('play');
      ui.title(false);
      ui.showHud(true);
      input.showTouch(true);
      curtain.classList.remove('on');
      if (intro) {
        write(SAVE_KEY, null);
        world.openDialogue('intro');
      }
    }, 450);
  }

  function toTitle() {
    ui.close(false);
    mode = 'title';
    attach(new World(settings.difficulty));
    renderer.setShot('title');
    ui.showHud(false);
    ui.title(true);
    input.showTouch(false);
    audio.intensity = 0;
  }

  function handle(e: SimEvent) {
    renderer.event(e, world);
    switch (e.t) {
      case 'toast': ui.toast(e.text); break;
      case 'swing': audio.play(e.step === 3 ? 'hook' : 'swing'); break;
      case 'hit': {
        audio.play(e.who === 'shield' ? 'shield' : e.who === 'player' ? 'hurt' : 'hit');
        const at = renderer.project(e.x, 1.9, e.z);
        if (at.visible) ui.floater(at.x, at.y, e.who === 'shield' ? 'Blocked' : String(e.amount), e.who === 'enemy' && e.heavy ? 'heavy' : e.who);
        if (e.who === 'enemy') freeze = Math.max(freeze, e.heavy ? 0.07 : 0.035);
        break;
      }
      case 'discharge': audio.play('discharge'); break;
      case 'dodge': audio.play('dodge'); break;
      case 'siphon': audio.play('siphon'); break;
      case 'rupture': audio.play('rupture'); break;
      case 'flask': audio.play('flask'); break;
      case 'explode': audio.play('explode'); break;
      case 'slam': audio.play('slam'); break;
      case 'death':
        audio.play('death');
        freeze = Math.max(freeze, e.kind === 'stoker' ? 0.2 : 0.06);
        if (e.kind === 'stoker') audio.play('explode');
        break;
      case 'core': audio.play('core'); break;
      case 'stagger': audio.play('stagger'); freeze = Math.max(freeze, 0.08); break;
      case 'windup': audio.play(e.attack === 'flask' ? 'fuse' : e.attack === 'slam' || e.attack === 'charge' ? 'roar' : 'tell'); break;
      case 'evade': {
        audio.play('evade');
        slow = 0.3;
        const at = renderer.project(e.x, 2.4, e.z);
        if (at.visible) ui.floater(at.x, at.y, 'Counter', 'counter');
        break;
      }
      case 'door': audio.play('door'); break;
      case 'bossStart': audio.play('boss'); break;
      case 'stir': stirPending = true; break;
      case 'dialogue': input.release(); break;
      case 'puzzle': ui.open('puzzle'); break;
      case 'greatValve': ui.open('valve'); break;
      case 'bench': ui.open('bench'); break;
      case 'page': ui.open('page', e.id); break;
      case 'playerDead': audio.play('death'); deathTimer = 1.3; break;
      default: break;
    }
  }

  function drain() {
    while (world.events.length) handle(world.events.shift()!);
  }

  function focusStep(dir: number) {
    const scope = ui.modal ? '#panel' : world.dialogue ? '#choices' : '#titlescreen';
    const list = [...document.querySelectorAll<HTMLButtonElement>(`${scope} button:not(:disabled)`)];
    if (!list.length) return false;
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    list[(i + dir + list.length) % list.length].focus();
    return true;
  }

  input.onMenu = (key: MenuKey) => {
    const focused = document.activeElement as HTMLElement | null;
    const clickFocused = () => {
      if (focused?.tagName !== 'BUTTON') return false;
      focused.click();
      return true;
    };
    if (mode === 'cinema' && !ui.modal) {
      if (cinema.skippable && (key === 'confirm' || key === 'pause')) endCinema();
      return true;
    }
    if (ui.modal) {
      if (key === 'pause' || key === 'back' || (key === 'journal' && ui.modal === 'journal')) return ui.escape();
      if (key === 'up') return focusStep(-1);
      if (key === 'down') return focusStep(1);
      if (key === 'confirm') return clickFocused();
      return false;
    }
    if (mode === 'title') {
      if (key === 'up') return focusStep(-1);
      if (key === 'down') return focusStep(1);
      if (key === 'confirm') return clickFocused() || focusStep(1);
      return false;
    }
    if (world.dialogue) {
      if (key === 'confirm') { if (!clickFocused()) ui.advance(); return true; }
      if (key.startsWith('choice')) { ui.choose(Number(key.slice(6)) - 1); return true; }
      if (key === 'up') return focusStep(-1);
      if (key === 'down') return focusStep(1);
    }
    if (key === 'pause') { ui.open('pause'); return true; }
    if (key === 'journal') { ui.open('journal'); return true; }
    return false;
  };

  canvas.addEventListener('pointerdown', () => {
    if (mode === 'cinema' && cinema.skippable && !ui.modal) endCinema();
    else if (mode === 'play' && world.dialogue && !ui.modal) ui.advance();
  });
  document.getElementById('pause-btn')!.addEventListener('click', (e) => {
    (e.currentTarget as HTMLElement).blur();
    if (mode === 'play' && !ui.modal) ui.open('pause');
  });
  addEventListener('resize', () => renderer.resize());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && mode === 'play' && !ui.modal && !world.dialogue && !world.dead) ui.open('pause');
  });

  let last = performance.now();
  function loop(now: number) {
    requestAnimationFrame(loop); // first, so that one bad frame cannot stop the game
    const real = Math.max(0, (now - last) / 1000);
    const dt = Math.min(0.1, real);
    last = now;
    clock += dt;
    input.pollPad();
    const running = mode === 'play' && !ui.modal && !world.dialogue && !world.dead;
    if (running) {
      if (freeze > 0) freeze -= dt;
      else {
        slow = Math.max(0, slow - dt);
        acc = Math.min(acc + dt * (slow > 0 ? 0.4 : 1), TICK * 5);
        while (acc >= TICK) {
          const frame = input.frame(world, renderer);
          aim = frame.aim;
          world.step(frame);
          input.consume();
          acc -= TICK;
          drain();
          if (world.dialogue || ui.modal || freeze > 0 || world.dead) break;
        }
      }
    }
    drain();
    if (mode === 'cinema' && !ui.modal) {
      cinema.t += dt;
      if (cinema.t >= cinema.dur) endCinema();
    }
    if (deathTimer > 0) {
      deathTimer -= dt;
      if (deathTimer <= 0) ui.open('death');
    }
    ui.dialogue(world, dt);
    if (mode === 'play') ui.hud(world, clock);
    audio.intensity = mode !== 'play' ? 0 : world.boss() ? 2 : world.inCombat() ? 1 : 0;
    audio.update();
    persist();
    renderer.frame(world, clock, ui.modal === 'pause' ? 0 : dt, aim, mode === 'play');
    if (mode === 'play') ui.foes(world, (x, y, z) => renderer.project(x, y, z));

    // Frame-rate readout: the average and the longest frame of each half second.
    meter.frames++;
    meter.time += real;
    meter.worst = Math.max(meter.worst, real);
    if (meter.time >= 0.5) {
      if (settings.fps) fpsBox.textContent = `${Math.round(meter.frames / meter.time)} fps, longest frame ${Math.round(meter.worst * 1000)} ms`;
      meter.frames = meter.time = meter.worst = 0;
    }

    // If the first stretch of play is slow, step the graphics down once.
    if (running && !qualityChosen && !navigator.webdriver && perf.frames >= 0) {
      perf.frames++;
      if (perf.frames > 90) perf.total += real;
      if (perf.frames >= 330) {
        if (perf.total / 240 > 1 / 40) {
          settings.quality = 'low';
          renderer.setQuality('low');
          ui.toast('Graphics set to Low to keep the frame rate up. You can change this in Settings.');
        }
        perf.frames = -1;
      }
    }
  }

  renderer.setQuality(settings.quality);
  renderer.shakeEnabled = settings.shake;
  audio.setVolume(settings.volume);
  fpsBox.hidden = !settings.fps;
  toTitle();
  loading.remove();
  requestAnimationFrame(loop);

  if (location.hash.includes('debug')) {
    Object.assign(window, {
      game: {
        get world() { return world; },
        get mode() { return mode; },
        renderer, ui, audio, settings, start, drain,
        World,
      },
    });
  }
}

// Give the loading line a frame to appear before the city is built.
requestAnimationFrame(() => setTimeout(boot, 0));
