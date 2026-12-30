// Keyboard, mouse, gamepad and touch, reduced to one InputFrame per simulation step.
import { angleDiff, type World } from './sim/world.ts';
import { idleInput, type InputFrame } from './sim/types.ts';
import type { Renderer } from './render/renderer.ts';

export type Action = 'attack' | 'discharge' | 'dodge' | 'interact';
export type MenuKey = 'pause' | 'journal' | 'confirm' | 'back' | 'up' | 'down' | `choice${number}`;

const KEYS: Record<string, Action> = {
  KeyJ: 'attack', KeyQ: 'discharge', KeyK: 'discharge', Space: 'dodge', ShiftLeft: 'dodge', ShiftRight: 'dodge', KeyL: 'dodge',
  KeyE: 'interact', KeyF: 'interact',
};
const PAD: Record<number, Action> = { 2: 'attack', 3: 'discharge', 0: 'dodge', 5: 'interact' };

export class Input {
  private keys = new Set<string>();
  private pressed = new Set<Action>();
  private mouse = { x: 0, y: 0, left: false };
  private stick = { x: 0, y: 0, id: -1 };
  private touchHeld = new Set<Action>();
  private padHeld = new Set<number>();
  private pad = { mx: 0, mz: 0, ax: 0, az: 0 };
  private aim = -Math.PI / 2;
  device: 'mouse' | 'keys' | 'pad' | 'touch' = 'keys';
  onMenu: (key: MenuKey) => boolean = () => false;
  onGesture: () => void = () => {};

  constructor(canvas: HTMLCanvasElement) {
    addEventListener('keydown', (e) => this.keydown(e));
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.release());
    addEventListener('pointerdown', () => this.onGesture(), { capture: true });
    addEventListener('mousemove', (e) => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      this.device = 'mouse';
    });
    addEventListener('mouseup', (e) => e.button === 0 && (this.mouse.left = false));
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      this.device = 'mouse';
      if (e.button === 0) {
        this.mouse.left = true;
        this.pressed.add('attack');
      } else if (e.button === 2) this.pressed.add('discharge');
    });
    addEventListener('contextmenu', (e) => e.preventDefault());
    this.touch();
  }

  private keydown(e: KeyboardEvent) {
    this.onGesture();
    const inButton = (e.target as HTMLElement)?.tagName === 'BUTTON';
    const menu: MenuKey | null =
      e.code === 'Escape' || e.code === 'KeyP' ? 'pause'
        : e.code === 'KeyI' || e.code === 'Tab' ? 'journal'
          : /^(Digit|Numpad)[1-9]$/.test(e.code) ? `choice${Number(e.code.slice(-1))}`
            : e.code === 'ArrowUp' || e.code === 'KeyW' ? 'up'
              : e.code === 'ArrowDown' || e.code === 'KeyS' ? 'down'
                : !inButton && ['KeyE', 'Space', 'Enter', 'KeyF'].includes(e.code) ? 'confirm'
                  : null;
    if (menu && !e.repeat && this.onMenu(menu)) {
      e.preventDefault();
      return;
    }
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    this.keys.add(e.code);
    const a = KEYS[e.code];
    if (a && !e.repeat) {
      this.pressed.add(a);
      if (this.device === 'pad' || this.device === 'touch') this.device = 'keys';
    }
  }

  private touch() {
    const layer = document.getElementById('touch')!;
    const stick = document.getElementById('stick')!;
    const knob = stick.firstElementChild as HTMLElement;
    addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      this.device = 'touch';
      layer.dataset.seen = '1';
    }, { capture: true });
    const move = (e: PointerEvent) => {
      const r = stick.getBoundingClientRect();
      let x = (e.clientX - r.left - r.width / 2) / (r.width / 2);
      let y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
      const len = Math.hypot(x, y);
      if (len > 1) { x /= len; y /= len; }
      this.stick.x = x;
      this.stick.y = y;
      knob.style.transform = `translate(${x * 40}px, ${y * 40}px)`;
    };
    stick.addEventListener('pointerdown', (e) => {
      this.stick.id = e.pointerId;
      stick.setPointerCapture(e.pointerId);
      move(e);
    });
    stick.addEventListener('pointermove', (e) => e.pointerId === this.stick.id && move(e));
    const lift = (e: PointerEvent) => {
      if (e.pointerId !== this.stick.id) return;
      this.stick = { x: 0, y: 0, id: -1 };
      knob.style.transform = '';
    };
    stick.addEventListener('pointerup', lift);
    stick.addEventListener('pointercancel', lift);
    for (const b of layer.querySelectorAll<HTMLButtonElement>('button[data-act]')) {
      const act = b.dataset.act as Action;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.pressed.add(act);
        this.touchHeld.add(act);
      });
      for (const type of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(type, () => this.touchHeld.delete(act));
    }
  }

  /** Forget held buttons, so a key used to close a dialogue does not also act in the world. */
  release() {
    this.keys.clear();
    this.pressed.clear();
    this.touchHeld.clear();
    this.mouse.left = false;
  }

  pollPad() {
    let gp: Gamepad | null | undefined;
    try {
      gp = navigator.getGamepads?.().find((g) => g && g.connected);
    } catch {
      return; // some embedded frames forbid gamepad access
    }
    if (!gp) return;
    const dead = (v: number) => (Math.abs(v) < 0.22 ? 0 : v);
    this.pad = { mx: dead(gp.axes[0] ?? 0), mz: dead(gp.axes[1] ?? 0), ax: dead(gp.axes[2] ?? 0), az: dead(gp.axes[3] ?? 0) };
    if (this.pad.mx || this.pad.mz || this.pad.ax || this.pad.az) this.device = 'pad';
    gp.buttons.forEach((b, i) => {
      const was = this.padHeld.has(i);
      if (b.pressed && !was) {
        this.padHeld.add(i);
        this.device = 'pad';
        this.onGesture();
        const menu: MenuKey | null = i === 9 ? 'pause' : i === 8 ? 'journal' : i === 0 ? 'confirm' : i === 1 ? 'back' : i === 12 ? 'up' : i === 13 ? 'down' : null;
        if (menu && this.onMenu(menu)) return;
        const a = PAD[i];
        if (a) this.pressed.add(a);
      } else if (!b.pressed && was) this.padHeld.delete(i);
    });
  }

  frame(world: World, renderer: Renderer): InputFrame {
    const k = (...codes: string[]) => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
    let mx = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft') + this.pad.mx + this.stick.x;
    let mz = k('KeyS', 'ArrowDown') - k('KeyW', 'ArrowUp') + this.pad.mz + this.stick.y;
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }

    const p = world.player;
    let aimed = false;
    if (this.device === 'mouse') {
      const hit = renderer.pick((this.mouse.x / innerWidth) * 2 - 1, -(this.mouse.y / innerHeight) * 2 + 1);
      if (hit) { this.aim = Math.atan2(hit.z - p.z, hit.x - p.x); aimed = true; }
    } else if (this.device === 'pad' && Math.hypot(this.pad.ax, this.pad.az) > 0.35) {
      this.aim = Math.atan2(this.pad.az, this.pad.ax);
      aimed = true;
    }
    if (!aimed) {
      if (len > 0.2) this.aim = Math.atan2(mz, mx);
      // Without a pointer, lean the aim towards the nearest threat.
      let best: number | null = null, bd = 7;
      for (const e of world.enemies) {
        const d = Math.hypot(e.x - p.x, e.z - p.z) - e.r;
        const a = Math.atan2(e.z - p.z, e.x - p.x);
        if (d < bd && (d < 4 || Math.abs(angleDiff(a, this.aim)) < 1.4) && world.grid.lineOfSight(p.x, p.z, e.x, e.z)) { bd = d; best = a; }
      }
      if (best !== null) this.aim = best;
    }

    const input = idleInput(this.aim);
    input.mx = mx;
    input.mz = mz;
    input.attack = this.pressed.has('attack') || this.mouse.left || k('KeyJ') === 1 || this.touchHeld.has('attack') || this.padHeld.has(2);
    input.strike = this.pressed.has('attack');
    input.discharge = this.pressed.has('discharge');
    input.dodge = this.pressed.has('dodge');
    input.interact = this.pressed.has('interact');
    input.siphon = k('KeyE', 'KeyF') === 1 || this.touchHeld.has('interact') || this.padHeld.has(5);
    return input;
  }

  /** Call once the simulation has seen the presses. */
  consume() { this.pressed.clear(); }

  showTouch(on: boolean) {
    const layer = document.getElementById('touch')!;
    layer.hidden = !on || !(layer.dataset.seen || matchMedia('(pointer: coarse)').matches);
  }
}
