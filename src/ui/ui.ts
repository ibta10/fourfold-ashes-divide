// Everything drawn with HTML: instruments, speech, decision plates and the title screen.
import { ENEMIES, UPGRADES } from '../content/stats.ts';
import { charge, forecast } from '../sim/ledger.ts';
import { COLS, FEED_COST, INLET, OUTLET, flow, mask, newPuzzle, type Pipe } from '../sim/puzzle.ts';
import { TILE, type Allocation, type Difficulty, type UpgradeId } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import type { Quality } from '../render/renderer.ts';

export interface Settings { difficulty: Difficulty; quality: Quality; volume: number; shake: boolean; fps: boolean }

export interface Actions {
  world(): World;
  settings: Settings;
  applySettings(): void;
  newGame(): void;
  continueGame(): void;
  hasSave(): boolean;
  closed(): void;
  retry(): void;
  quit(): void;
  save(): void;
  turnValve(a: Allocation): void;
  sound(name: 'click' | 'pipe' | 'open' | 'buy' | 'page' | 'blip'): void;
  device(): 'mouse' | 'keys' | 'pad' | 'touch';
}

export type ModalKind = 'pause' | 'help' | 'settings' | 'journal' | 'puzzle' | 'bench' | 'page' | 'valve' | 'death' | 'epilogue';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  n.append(...kids);
  return n;
}

export class UI {
  modal: ModalKind | null = null;
  private actions: Actions;
  private cache = new Map<string, string>();
  private typing = { node: '', text: '', shown: 0 };
  private back: ModalKind | null = null;
  private mapBase: HTMLCanvasElement | null = null;
  private mapKey = '';

  constructor(actions: Actions) {
    this.actions = actions;
    $('dialogue').addEventListener('click', (e) => {
      if (!(e.target as HTMLElement).closest('button')) this.advance();
    });
  }

  // ------------------------------------------------------------ HUD

  private set(id: string, key: string, value: string, apply: (n: HTMLElement) => void) {
    const k = `${id}:${key}`;
    if (this.cache.get(k) === value) return;
    this.cache.set(k, value);
    apply($(id));
  }
  private text(id: string, v: string) { this.set(id, 't', v, (n) => (n.textContent = v)); }
  private width(id: string, frac: number) {
    const v = `${(Math.max(0, Math.min(1, frac)) * 100).toFixed(1)}%`;
    this.set(id, 'w', v, (n) => (n.style.width = v));
  }

  showHud(on: boolean) {
    $('hud').hidden = !on;
  }

  hud(world: World, time: number) {
    const p = world.player, l = world.ledger, cap = world.capacity();
    this.width('hp', p.hp / 100);
    this.width('sta', p.stamina / 100);
    this.width('q-lantern', l.held.lantern / cap);
    this.width('q-underbank', l.held.underbank / cap);
    this.width('q-clean', l.held.clean / cap);
    this.text('charge-read', `${Math.floor(charge(l) + 0.01)} / ${cap}`);
    this.text('salvage', `Salvage ${world.story.salvage}`);
    for (const d of ['lantern', 'underbank'] as const) {
      const left = Math.round(100 - l.drawn[d] + l.gifted[d]);
      this.width(`m-${d}`, left / 100);
      this.text(`p-${d}`, `${left}`);
    }
    this.text('zone', world.zone);
    this.text('objective', world.chapter.objective(world));
    const side = world.chapter.sideQuests(world);
    this.set('side', 'h', side.join('|'), (n) => n.replaceChildren(...side.map((s) => el('li', {}, s))));
    const boss = world.boss();
    this.set('boss', 'v', boss ? '1' : '0', (n) => (n.hidden = !boss));
    if (boss) {
      const down = boss.state === 'stagger';
      this.width('boss-hp', boss.hp / boss.maxHp);
      this.width('boss-poise', down ? 1 : boss.poise / ENEMIES.stoker.poise);
      this.set('boss-down', 'v', down ? '1' : '0', () => $('boss').classList.toggle('down', down));
    }
    const busy = !!world.dialogue || !!this.modal;
    this.set('hud', 'c', world.dialogue ? 'talking' : '', (n) => (n.className = world.dialogue ? 'talking' : ''));
    const prompt = busy ? '' : world.prompt() ?? '';
    const device = this.actions.device();
    this.set('prompt', 'p', `${device}|${prompt}`, (n) => {
      n.hidden = !prompt;
      // The simulation writes prompts as "E  verb"; show the control the player is actually using.
      const m = /^(Hold )?E  (.*)$/.exec(prompt);
      if (!m) return void (n.textContent = prompt);
      const key = device === 'pad' ? 'RB' : device === 'touch' ? 'Use' : 'E';
      n.replaceChildren(m[1] ?? '', el('kbd', {}, key), m[2]);
    });
    this.minimap(world, time);
  }

  private minimap(world: World, time: number) {
    const c = $<HTMLCanvasElement>('minimap');
    const g = world.grid, s = c.width / g.w;
    const key = [...g.open].sort().join('');
    if (!this.mapBase || key !== this.mapKey) {
      this.mapKey = key;
      this.mapBase = el('canvas');
      this.mapBase.width = c.width;
      this.mapBase.height = c.height;
      const x = this.mapBase.getContext('2d')!;
      for (let tz = 0; tz < g.h; tz++) {
        for (let tx = 0; tx < g.w; tx++) {
          const ch = g.at(tx, tz);
          if (ch === ' ') continue;
          x.fillStyle = ch === '~' ? '#14102e' : ch === '#' || ch === '=' ? '#4b4760' : ch === 'L' ? '#ffb84d' : ch === 'U' ? '#ff5d6c' : g.solid(tx, tz) ? '#2b283a' : '#211f2e';
          x.fillRect(tx * s, tz * s, s + 0.5, s + 0.5);
        }
      }
    }
    const x = c.getContext('2d')!;
    x.clearRect(0, 0, c.width, c.height);
    x.drawImage(this.mapBase, 0, 0);
    const dot = (wx: number, wz: number, r: number, color: string) => {
      x.fillStyle = color;
      x.beginPath();
      x.arc((wx / TILE) * s, (wz / TILE) * s, r, 0, Math.PI * 2);
      x.fill();
    };
    for (const ch of Object.keys(world.chapter.npcs)) {
      const m = world.marker(ch);
      dot(m.x, m.z, 3, world.chapter.hasNews(world, ch) ? '#ffd36a' : '#9c8a62');
    }
    for (const e of world.enemies) dot(e.x, e.z, e.kind === 'stoker' ? 6 : 3, '#ff4a38');
    for (const t of world.chapter.targets(world)) {
      x.strokeStyle = '#ffd36a';
      x.lineWidth = 2;
      x.beginPath();
      x.arc((t.x / TILE) * s, (t.z / TILE) * s, 6 + Math.sin(time * 5) * 2, 0, Math.PI * 2);
      x.stroke();
    }
    const p = world.player;
    x.save();
    x.translate((p.x / TILE) * s, (p.z / TILE) * s);
    x.rotate(p.facing);
    x.fillStyle = '#ffffff';
    x.beginPath();
    x.moveTo(7, 0);
    x.lineTo(-4, -4.5);
    x.lineTo(-4, 4.5);
    x.fill();
    x.restore();
  }

  /** Health and balance bars over any enemy that has been hurt. The second bar fills towards a stagger. */
  foes(world: World, project: (x: number, y: number, z: number) => { x: number; y: number; visible: boolean }) {
    const box = $('foes');
    const hurt = world.enemies.filter((e) => e.kind !== 'stoker' && (e.hp < e.maxHp || e.poise > 0));
    while (box.children.length < hurt.length) box.append(el('div', { class: 'foe' }, el('div', {}, el('i')), el('div', {}, el('i'))));
    [...box.children].forEach((node, i) => {
      const n = node as HTMLElement, e = hurt[i];
      const at = e && project(e.x, { tender: 1.75, warden: 2.6, sapper: 2.15, stoker: 0, borer: 1.6, sounder: 0 }[e.kind], e.z);
      n.hidden = !at?.visible;
      if (!at?.visible) return;
      const down = e.state === 'stagger';
      n.classList.toggle('down', down);
      n.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
      const [hp, poise] = n.querySelectorAll('i');
      hp.style.width = `${Math.max(0, (e.hp / e.maxHp) * 100).toFixed(1)}%`;
      poise.style.width = `${(down ? 100 : (e.poise / ENEMIES[e.kind].poise) * 100).toFixed(1)}%`;
    });
  }

  floater(x: number, y: number, text: string, cls: string) {
    const n = el('span', { class: cls }, text);
    n.style.left = `${x + (Math.random() - 0.5) * 26}px`;
    n.style.top = `${y}px`;
    $('floaters').append(n);
    setTimeout(() => n.remove(), 800);
  }

  toast(text: string) {
    const box = $('toasts');
    if ([...box.children].some((c) => c.textContent === text && !c.classList.contains('gone'))) return;
    const n = el('div', { class: 'toast' }, text);
    box.append(n);
    while (box.children.length > 3) box.firstElementChild!.remove();
    const life = 2600 + text.length * 35;
    setTimeout(() => n.classList.add('gone'), life);
    setTimeout(() => n.remove(), life + 600);
  }

  clearTransient() {
    $('toasts').replaceChildren();
    $('floaters').replaceChildren();
    $('foes').replaceChildren();
    this.cache.clear();
    this.mapBase = null;
  }

  // ------------------------------------------------------------ dialogue

  private paintLine() {
    const shown = this.typing.text.slice(0, Math.floor(this.typing.shown));
    this.text('line', shown);
  }

  dialogue(world: World, dt: number) {
    const node = world.node();
    const box = $('dialogue');
    if (!node) {
      box.hidden = true;
      this.typing.node = '';
      return;
    }
    box.hidden = false;
    if (this.typing.node !== world.dialogue) {
      this.typing = { node: world.dialogue!, text: node.text, shown: 0 };
      $('speaker').textContent = node.who;
      $('choices').replaceChildren();
      $('advance').hidden = false;
      this.cache.delete('line:t');
    }
    if (this.typing.shown < this.typing.text.length) {
      const before = Math.floor(this.typing.shown / 4);
      this.typing.shown = Math.min(this.typing.text.length, this.typing.shown + dt * 75);
      if (Math.floor(this.typing.shown / 4) !== before) this.actions.sound('blip');
      this.paintLine();
    } else if (!$('choices').childElementCount) {
      const choices = world.choices();
      if (choices.length) {
        $('advance').hidden = true;
        $('choices').replaceChildren(
          ...choices.map((c, i) => {
            const b = el('button', { type: 'button' }, el('kbd', {}, `${i + 1}`), c.label);
            b.addEventListener('click', () => this.choose(i));
            return b;
          }),
        );
      }
    }
  }

  advance() {
    const world = this.actions.world();
    if (!world.node()) return;
    if (this.typing.shown < this.typing.text.length) {
      this.typing.shown = this.typing.text.length;
      this.paintLine();
      return;
    }
    if (world.choices().length) return;
    world.advance();
    if (!world.dialogue) this.actions.closed();
  }

  choose(i: number) {
    const world = this.actions.world();
    if (!world.node() || this.typing.shown < this.typing.text.length || !world.choices()[i]) return;
    this.actions.sound('click');
    $('choices').replaceChildren();
    world.choose(i);
    if (!world.dialogue) this.actions.closed();
  }

  // ------------------------------------------------------------ modals

  private button(label: string, onClick: () => void, cls = 'btn', disabled = false) {
    const b = el('button', { type: 'button', class: cls }, label);
    b.disabled = disabled;
    b.addEventListener('click', () => {
      this.actions.sound('click');
      onClick();
    });
    return b;
  }

  close(notify = true) {
    if (!this.modal) return;
    this.modal = null;
    this.back = null;
    $('modal').hidden = true;
    $('panel').replaceChildren();
    if (notify) this.actions.closed();
  }

  /** Escape, or the gamepad's menu button. Returns false if nothing handled it. */
  escape(): boolean {
    if (!this.modal) return false;
    if (this.modal === 'death' || this.modal === 'epilogue') return true;
    if (this.back) this.open(this.back);
    else this.close();
    return true;
  }

  open(kind: ModalKind, arg?: string) {
    const from = this.modal;
    this.modal = kind;
    this.back = (kind === 'help' || kind === 'settings' || kind === 'journal') && (from === 'pause' || from === null) ? from : null;
    const modal = $('modal'), panel = $('panel');
    modal.hidden = false;
    modal.className = kind === 'epilogue' ? 'epilogue' : '';
    panel.className = `plate${kind === 'valve' ? ' wide' : ''}`;
    panel.replaceChildren();
    const world = this.actions.world();
    const h = (t: string) => el('h2', {}, t);
    const p = (t: string, cls = '') => el('p', cls ? { class: cls } : {}, t);
    const row = (...b: Node[]) => el('div', { class: 'actions' }, ...b);
    const done = () => (this.back ? this.open(this.back) : this.close());

    switch (kind) {
      case 'pause':
        panel.append(
          h('Paused'),
          row(this.button('Resume', () => this.close())),
          row(this.button('Journal', () => this.open('journal'), 'btn quiet'), this.button('How to play', () => this.open('help'), 'btn quiet'), this.button('Settings', () => this.open('settings'), 'btn quiet')),
          row(this.button('Restart from checkpoint', () => { this.close(false); this.actions.retry(); }, 'btn quiet'), this.button('Quit to title', () => { this.close(false); this.actions.quit(); }, 'btn quiet')),
        );
        break;
      case 'help': {
        const keys = el('dl', { class: 'keys' });
        for (const [k, v] of [
          ['WASD or arrows', 'Move'],
          ['Mouse', 'Aim'],
          ['Left click, or J', 'Strike with the valve hook (three-hit combo)'],
          ['Right click, or Q', 'Gauntlet burst (spends charge, breaks a Warden\u2019s guard)'],
          ['Space or Shift', 'Dodge (you cannot be hit mid-dodge)'],
          ['Strike just after a dodge', 'Hook pull: drag an enemy in and open a Warden\u2019s guard'],
          ['E', 'Talk, use, rip out a reeling machine\u2019s core'],
          ['Hold E at a main', 'Draw sleepfire from that district'],
          ['Esc', 'Pause'],
          ['Gamepad', 'Sticks move and aim. X strike, Y burst, A dodge, RB use and draw'],
        ]) keys.append(el('dt', {}, k), el('dd', {}, v));
        panel.append(
          h('How to play'),
          keys,
          el('h3', {}, 'The ledger'),
          p('Your gauntlet fills two ways. Cracking a machine\u2019s core gives clean charge that nobody misses. Drawing from a district main is quick and safe for you, and that district has less heat when the night is decided.'),
          p('Red-orange ground markings show where an attack will land. A white glint over an enemy means its aim has locked. Dodge out of a blow at the last moment and your next hook pull hits twice as hard. Spinning valve wheels burst steam if you hit them.'),
          row(this.button('Back', done)),
        );
        break;
      }
      case 'settings': {
        const s = this.actions.settings;
        const seg = <T>(label: string, options: [string, T][], get: () => T, set: (v: T) => void) => {
          const group = el('div', { class: 'seg', role: 'group', 'aria-label': label });
          const paint = () => [...group.children].forEach((c, i) => c.setAttribute('aria-pressed', String(options[i][1] === get())));
          for (const [name, value] of options) group.append(this.button(name, () => { set(value); paint(); this.actions.applySettings(); }, ''));
          paint();
          return el('div', { class: 'setting' }, el('span', {}, label), group);
        };
        panel.append(
          h('Settings'),
          seg<Difficulty>('Difficulty', [['Story', 'story'], ['Standard', 'standard'], ['Hard', 'hard']], () => s.difficulty, (v) => (s.difficulty = v)),
          seg<Quality>('Graphics', [['Low', 'low'], ['Medium', 'medium'], ['High', 'high']], () => s.quality, (v) => (s.quality = v)),
          seg<number>('Sound', [['Off', 0], ['Quiet', 0.4], ['Full', 0.9]], () => s.volume, (v) => (s.volume = v)),
          seg<boolean>('Screen shake', [['On', true], ['Off', false]], () => s.shake, (v) => (s.shake = v)),
          seg<boolean>('Frame rate', [['Show', true], ['Hide', false]], () => s.fps, (v) => (s.fps = v)),
          row(this.button('Back', done)),
        );
        break;
      }
      case 'journal': {
        const l = world.ledger;
        const pages = world.chapter.pages;
        panel.append(
          h('Journal'),
          p(world.chapter.objective(world)),
          ...world.chapter.sideQuests(world).map((q) => p(q)),
          el('h3', {}, 'Your ledger tonight'),
          p(`Drawn from the Lantern main: ${Math.round(l.drawn.lantern)}. Drawn from the Underbank main: ${Math.round(l.drawn.underbank)}. Cores taken: ${l.cores}.`),
          el('h3', {}, `Pages found: ${pages.filter((pg) => world.story.pages.includes(pg.id)).length} of ${pages.length}`),
          ...pages.filter((pg) => world.story.pages.includes(pg.id)).flatMap((pg) => [p(pg.title), p(pg.text, 'paper')]),
          row(this.button('Back', done)),
        );
        break;
      }
      case 'page': {
        const pg = world.chapter.pages.find((x) => x.id === arg)!;
        this.actions.sound('page');
        panel.append(h(pg.title), p(pg.text, 'paper'), row(this.button('Put it away', () => this.close())));
        break;
      }
      case 'puzzle':
        this.puzzle(panel, world);
        break;
      case 'bench': {
        const wares = el('div', { class: 'wares' });
        for (const id of world.chapter.bench.items) {
          const u = UPGRADES[id], owned = world.story.upgrades.includes(id);
          wares.append(el('div', { class: 'ware' },
            el('strong', {}, u.name),
            el('em', {}, u.desc),
            this.button(owned ? 'Fitted' : `${u.cost} salvage`, () => {
              if (world.buy(id)) {
                this.actions.sound('buy');
                this.actions.save();
                this.open('bench');
              }
            }, 'btn', owned || world.story.salvage < u.cost),
          ));
        }
        panel.append(h(world.chapter.bench.title), p(`You have ${world.story.salvage} salvage.`), wares, row(this.button('Step back', () => this.close())));
        break;
      }
      case 'valve':
        this.valve(panel, world);
        break;
      case 'death':
        panel.append(h('The cold takes you'), p('The night is still young. You can try that again.'), row(this.button('Retry from checkpoint', () => { this.close(false); this.actions.retry(); }), this.button('Quit to title', () => { this.close(false); this.actions.quit(); }, 'btn quiet')));
        break;
      case 'epilogue': {
        const end = world.chapter.epilogue(world);
        const mins = Math.floor(world.time / 60), secs = Math.floor(world.time % 60);
        const lines = end.lines.map((line, i) => {
          const n = p(line, 'fade');
          n.style.animationDelay = `${1.2 + i * 1.6}s`;
          return n;
        });
        panel.append(
          h(end.title),
          ...lines,
          el('h3', {}, `End of Chapter ${world.chapter.id}`),
          p(`Time ${mins}:${String(secs).padStart(2, '0')}. Pages found ${world.chapter.pages.filter((pg) => world.story.pages.includes(pg.id)).length} of ${world.chapter.pages.length}. The valve can be turned other ways.`),
          row(this.button('Return to title', () => { this.close(false); this.actions.quit(); })),
        );
        break;
      }
    }
    (panel.querySelector('button:not(:disabled)') as HTMLButtonElement | null)?.focus({ preventScroll: true });
  }

  private pipeIcon(cell: Pipe): SVGSVGElement {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    const m = mask(cell);
    let d = '';
    if (m & 1) d += 'M50 50V0';
    if (m & 2) d += 'M50 50H100';
    if (m & 4) d += 'M50 50V100';
    if (m & 8) d += 'M50 50H0';
    if (d) {
      const path = document.createElementNS(svg.namespaceURI, 'path');
      path.setAttribute('d', d);
      const hub = document.createElementNS(svg.namespaceURI, 'circle');
      hub.setAttribute('cx', '50');
      hub.setAttribute('cy', '50');
      hub.setAttribute('r', cell.kind === 'F' ? '17' : '12');
      hub.setAttribute('fill', cell.kind === 'F' ? '#ff5d6c' : '#c9a25a');
      svg.append(path, hub);
    }
    return svg;
  }

  private puzzle(panel: HTMLElement, world: World) {
    const grid = el('div', { class: 'pipes' });
    const status = el('p', { role: 'status' });
    const openBtn = this.button('Open the lift', () => {
      if (world.commitPuzzle()) {
        this.actions.sound('open');
        this.close();
      }
    });
    const paint = (focus = -1) => {
      const r = flow(world.puzzle);
      grid.replaceChildren();
      world.puzzle.forEach((cell, i) => {
        if (i % COLS === 0) grid.append(el('span', { class: 'port' }, i === INLET ? 'IN' : ''));
        const b = el('button', { type: 'button', 'aria-label': `Pipe, row ${Math.floor(i / COLS) + 1}, column ${(i % COLS) + 1}${cell.kind === 'F' ? ', Underbank feed' : ''}` });
        if (cell.kind === 'F') b.classList.add('feed');
        if (r.powered[i]) b.classList.add('on');
        b.disabled = cell.kind === 'none';
        b.append(this.pipeIcon(cell));
        b.addEventListener('click', () => {
          cell.rot = (cell.rot + 1) % 4;
          this.actions.sound('pipe');
          paint(i);
        });
        grid.append(b);
        if (i % COLS === COLS - 1) grid.append(el('span', { class: 'port' }, i === OUTLET ? 'LIFT' : ''));
      });
      status.textContent = r.solved
        ? r.fed ? `Pressure reaches the lift, but part of it comes from the Underbank feed (-${FEED_COST} to their main).` : 'Pressure reaches the lift.'
        : 'No pressure at the lift yet.';
      status.className = r.solved && r.fed ? 'cost' : '';
      openBtn.disabled = !r.solved;
      if (focus >= 0) (grid.querySelectorAll('button')[focus] as HTMLButtonElement).focus({ preventScroll: true });
    };
    paint();
    panel.append(
      el('h2', {}, 'Lift pressure'),
      el('p', {}, 'Turn the pipes to carry pressure from the inlet to the lift. The red joint is a live feed from the Underbank main. Routing through it is the short way.'),
      grid,
      status,
      el('div', { class: 'actions' }, openBtn, this.button('Reset', () => {
        newPuzzle().forEach((c, i) => (world.puzzle[i].rot = c.rot));
        paint();
      }, 'btn quiet'), this.button('Step back', () => this.close(), 'btn quiet')),
    );
  }

  private valve(panel: HTMLElement, world: World) {
    let chosen: Allocation | null = null;
    const l = world.ledger;
    const list = el('div', { class: 'allocs' });
    const turn = this.button('Turn the wheel', () => {
      if (!chosen) return;
      this.close(false);
      this.actions.turnValve(chosen);
    }, 'btn', true);
    const options: [Allocation, string][] = [['lantern', 'Feed the Lantern Ward'], ['underbank', 'Feed the Underbank'], ['split', 'Split it evenly']];
    const word = { warm: 'Warm', thin: 'Thin', dark: 'Dark' };
    for (const [id, name] of options) {
      const f = forecast(l, id);
      const line = (label: string, v: { level: 'warm' | 'thin' | 'dark' }) => el('span', {}, label, el('b', { class: v.level }, word[v.level]));
      const card = el('button', { type: 'button', class: 'alloc', 'aria-pressed': 'false' }, el('strong', {}, name), line('Lantern Ward', f.lantern), line('Underbank', f.underbank));
      card.addEventListener('click', () => {
        chosen = id;
        this.actions.sound('click');
        [...list.children].forEach((c) => c.setAttribute('aria-pressed', String(c === card)));
        turn.disabled = false;
      });
      list.append(card);
    }
    const kept = Math.round(l.held.clean);
    panel.append(
      el('h2', {}, 'The Great Valve'),
      el('p', {}, `${l.drainClosed ? 'With the drain closed the city has more reserve than it has had in years.' : 'With the drain open the city\u2019s reserve covers one rim, or half of each.'} Unspent district fire flows back to where it came from. Clean charge left in your gauntlet (${kept}) tops up whoever is short.`),
      list,
      el('div', { class: 'actions' }, turn, this.button('Not yet', () => this.close(), 'btn quiet')),
    );
  }

  // ------------------------------------------------------------ title

  title(on: boolean) {
    const t = $('titlescreen');
    t.hidden = !on;
    t.replaceChildren();
    if (!on) return;
    const s = this.actions.settings;
    const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Difficulty' });
    const levels: [string, Difficulty][] = [['Story', 'story'], ['Standard', 'standard'], ['Hard', 'hard']];
    const paint = () => [...seg.children].forEach((c, i) => c.setAttribute('aria-pressed', String(levels[i][1] === s.difficulty)));
    for (const [name, v] of levels) seg.append(this.button(name, () => { s.difficulty = v; paint(); this.actions.applySettings(); }, ''));
    paint();
    const menu = el('div', { class: 'menu' });
    const choices = () => {
      menu.replaceChildren();
      if (this.actions.hasSave()) menu.append(this.button('Continue', () => this.actions.continueGame()));
      menu.append(
        this.button('New game', () => (this.actions.hasSave() ? askFirst() : this.actions.newGame())),
        this.button('How to play', () => this.open('help'), 'btn quiet'),
        this.button('Settings', () => this.open('settings'), 'btn quiet'),
      );
    };
    // A new game overwrites the one save slot, so ask before doing it.
    const askFirst = () => {
      const keep = this.button('Keep my save', choices, 'btn quiet');
      menu.replaceChildren(el('p', {}, 'A new game replaces your saved one.'), this.button('Start over', () => this.actions.newGame()), keep);
      keep.focus();
    };
    choices();
    const h1 = el('h1', {}, 'Ashes', el('small', {}, 'of the'), 'Divide');
    t.append(
      h1,
      el('p', { class: 'lede' }, 'The heating mains are failing on the longest night of the year. You can reach the leak. Every measure of fire you carry there came from somebody\u2019s stove.'),
      menu,
      el('div', { class: 'setting' }, el('span', {}, 'Difficulty'), seg),
    );
  }
}
