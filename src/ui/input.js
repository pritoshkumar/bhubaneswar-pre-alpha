// Keyboard, mouse and gamepad -> the `input` object of docs/CONTRACT.md section 7, once per fixed step.
//
// createInput() is pure state and runs in Node. attachInput() is the thin part that listens to a browser window.
// The rule about running in temple precincts is not here: this module only reports what the player asks for.

const STEP = 1 / 60; // contract: fixed step, seconds
const PER_PIXEL = 0.0022; // radians of look per mouse pixel at speed 1
const SPIKE = 400; // pixels in one event; browsers now and then report such jumps while the mouse is captured
const KEY_LOOK = [1.9, 1.2]; // radians per second with the look keys: sideways, up and down
const PAD_LOOK = [2.7, 1.7];
const LOOK_EASE = 0.09; // seconds in which key look reaches its speed, so a short tap is a small turn
const DEAD = 0.16; // gamepad stick travel that counts as rest
const RUN_FORGET = 0.6; // seconds of standing after which a toggled run is forgotten

/** id, group in the controls menu, original keys (KeyboardEvent.code, so they stay in place on every layout). */
export const ACTIONS = Object.freeze([
  { id: 'forward', group: 'move', keys: ['KeyW', 'ArrowUp'] },
  { id: 'back', group: 'move', keys: ['KeyS', 'ArrowDown'] },
  { id: 'left', group: 'move', keys: ['KeyA', 'ArrowLeft'] },
  { id: 'right', group: 'move', keys: ['KeyD', 'ArrowRight'] },
  { id: 'run', group: 'move', keys: ['ShiftLeft', 'ShiftRight'] },
  { id: 'keepGoing', group: 'move', keys: ['KeyR'] },
  { id: 'lookLeft', group: 'look', keys: ['KeyJ'] },
  { id: 'lookRight', group: 'look', keys: ['KeyL'] },
  { id: 'lookUp', group: 'look', keys: ['KeyI'] },
  { id: 'lookDown', group: 'look', keys: ['KeyK'] },
  { id: 'use', group: 'act', keys: ['KeyE'] },
  { id: 'leave', group: 'act', keys: ['KeyF'] },
  { id: 'brake', group: 'act', keys: ['Space'] },
  { id: 'map', group: 'show', keys: ['KeyM'] },
  { id: 'guide', group: 'show', keys: ['Tab'] },
  { id: 'pause', group: 'show', keys: ['KeyP'] },
  { id: 'perf', group: 'show', keys: ['F3'] },
]);

const COMMANDS = new Set(['map', 'guide', 'pause', 'perf']);
const SLOTS = 2; // keys per action
const RESERVED = /^(Escape|F5|F11|F12|Meta.*|Alt.*|Control.*|ContextMenu|PrintScreen|Unidentified|)$/;

const NAMES = Object.freeze({
  ArrowUp: 'Up arrow', ArrowDown: 'Down arrow', ArrowLeft: 'Left arrow', ArrowRight: 'Right arrow', Space: 'Space', Escape: 'Esc',
  ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Left Alt', AltRight: 'Right Alt',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Backquote: '`', Backslash: '\\', Comma: ',', Period: '.', Slash: '/',
  PageUp: 'Page Up', PageDown: 'Page Down', CapsLock: 'Caps Lock',
});

/** What to print for a key. layout = navigator.keyboard.getLayoutMap() result, if the browser has one. */
export function keyLabel(code, layout = null) {
  if (NAMES[code]) return NAMES[code];
  const printed = layout?.get?.(code);
  if (printed) return printed.toUpperCase();
  if (/^(Key|Digit)/.test(code)) return code.replace(/^(Key|Digit)/, '');
  return code.replace(/^Numpad/, 'Num ');
}

const original = () => Object.fromEntries(ACTIONS.map((a) => [a.id, [...a.keys]]));
const clamp1 = (v) => Math.max(-1, Math.min(1, v));

/** Stick vector with a round dead zone; `curve` above 1 makes small movements finer. */
function stick(x = 0, y = 0, curve = 1) {
  const r = Math.hypot(x, y);
  if (!(r > DEAD)) return [0, 0];
  const k = Math.min(1, (r - DEAD) / (1 - DEAD)) ** curve / r;
  return [x * k, y * k];
}

/** onCommand(id) hears map, guide, pause and perf, and also use and leave, which go to the simulation as well. */
export function createInput({ onCommand = () => {} } = {}) {
  let bindings = original();
  let byCode = new Map();
  let options = { mouseSpeed: 1, invertY: false, sprint: 'hold' };
  let active = false;
  let riding = false;
  const held = new Set(); // key codes that are down
  const edges = new Set(); // 'use' and 'leave' presses not yet handed out
  let mouse = [0, 0];
  let pad = null;
  let running = false; // toggled run
  let going = false; // keep walking
  let still = 0;
  let ease = [0, 0];
  let target = null; // a passenger's destination, handed out once

  const index = () => {
    byCode = new Map(Object.entries(bindings).flatMap(([id, codes]) => codes.map((c) => [c, id])));
  };
  index();

  const down = (id) => bindings[id].some((c) => held.has(c));

  function begin(id) {
    if (COMMANDS.has(id)) onCommand(id);
    else if (id === 'use' || id === 'leave') {
      edges.add(id);
      onCommand(id);
    }
    else if (id === 'run' && options.sprint === 'toggle') running = !running;
    else if (id === 'keepGoing') going = !going;
    else if (id === 'forward' || id === 'back' || id === 'brake') going = false;
  }

  /** Everything is let go: focus lost, menu opened, tab hidden. */
  function release() {
    held.clear();
    edges.clear();
    mouse = [0, 0];
    ease = [0, 0];
    running = false;
    going = false;
    still = 0;
  }

  return {
    /** A key went down. Returns true when the key means something here, so the browser should not act on it. */
    press(code, repeat = false) {
      if (!active) return false;
      if (code === 'Escape') {
        if (!repeat) onCommand('pause');
        return true;
      }
      if (/^Meta/.test(code)) {
        release(); // some systems never report the release of other keys while this one is down
        return false;
      }
      const id = byCode.get(code);
      if (!id) return false;
      held.add(code);
      if (!repeat) begin(id);
      return true;
    },

    lift(code) {
      held.delete(code);
    },

    look(dx, dy) {
      if (!active || Math.abs(dx) > SPIKE || Math.abs(dy) > SPIKE) return;
      mouse[0] += dx;
      mouse[1] += dy;
    },

    /** Standard gamepad snapshot { axes: [lx, ly, rx, ry], buttons: [0..1] } or null, once per frame. */
    pad(now) {
      if (active && now && pad) {
        const pressed = (i) => now.buttons[i] > 0.5 && !(pad.buttons[i] > 0.5);
        for (const [i, id] of [[0, 'use'], [1, 'leave'], [3, 'guide'], [8, 'map'], [9, 'pause']]) if (pressed(i)) begin(id);
        if ((pressed(5) || pressed(10)) && options.sprint === 'toggle') running = !running;
      }
      pad = now;
    },

    release,

    /** Inactive while a menu or the map is open: next() is neutral and nothing pressed there carries over. */
    setActive(on) {
      if (on === active) return;
      active = on;
      release();
    },
    get active() {
      return active;
    },

    /** Getting on or off ends "keep walking", so a vehicle never starts by itself. */
    setRiding(on) {
      if (on !== riding) going = false;
      riding = on;
    },

    /** Tells the driver where to go: [x, z]. Survives the closing of the map, on which it was chosen. */
    sendTo(point) {
      target = [point[0], point[1]];
    },

    configure(changes) {
      options = { ...options, ...changes };
      if (options.sprint !== 'toggle') running = false;
    },

    /** The contract's input for one fixed step. Mouse travel and presses since the last call are handed out once. */
    next() {
      const out = { forward: 0, strafe: 0, run: false, lookX: 0, lookY: 0, use: false, leave: false, brake: 0 };
      if (!active) return out;
      const [px, py] = stick(pad?.axes[0], pad?.axes[1]);
      const trigger = (i) => (pad?.buttons[i] > 0.06 ? pad.buttons[i] : 0);
      out.forward = clamp1((down('forward') || going) - down('back') - py + (riding ? trigger(7) : 0));
      out.strafe = clamp1(down('right') - down('left') + px);
      out.brake = Math.max(down('brake') ? 1 : 0, trigger(6));

      const moving = Math.hypot(out.forward, out.strafe) > 0;
      still = moving ? 0 : still + STEP;
      if (still > RUN_FORGET) running = false;
      const padRun = trigger(5) > 0.5 || trigger(10) > 0.5;
      out.run = options.sprint === 'toggle' ? running : down('run') || padRun;

      const [rx, ry] = stick(pad?.axes[2], pad?.axes[3], 1.7);
      const want = [down('lookRight') - down('lookLeft'), down('lookUp') - down('lookDown')];
      const up = options.invertY ? -1 : 1;
      const k = Math.min(1, STEP / LOOK_EASE);
      ease = ease.map((v, i) => (want[i] === 0 ? 0 : v + (want[i] - v) * k));
      // Contract: positive lookX turns clockwise (right), positive lookY looks up. Mouse and stick y grow downwards.
      out.lookX = mouse[0] * PER_PIXEL * options.mouseSpeed + (ease[0] * KEY_LOOK[0] + rx * PAD_LOOK[0]) * STEP;
      out.lookY = up * (-mouse[1] * PER_PIXEL * options.mouseSpeed - ry * PAD_LOOK[1] * STEP) + ease[1] * KEY_LOOK[1] * STEP;
      mouse = [0, 0];

      out.use = edges.has('use');
      out.leave = edges.has('leave');
      edges.clear();
      if (target) out.destination = target;
      target = null;
      return out;
    },

    /** Key codes per action, a copy. */
    get bindings() {
      return structuredClone(bindings);
    },

    /** Gives a key to an action. A key used elsewhere moves: { ok, moved: action id | null } or { ok: false }. */
    rebind(id, slot, code) {
      if (!bindings[id] || slot < 0 || slot >= SLOTS || RESERVED.test(code)) return { ok: false };
      const moved = byCode.get(code) ?? null;
      if (moved) bindings[moved] = bindings[moved].filter((c) => c !== code);
      const keys = bindings[id];
      if (slot < keys.length) keys[slot] = code;
      else keys.push(code);
      index();
      release();
      return { ok: true, moved: moved === id ? null : moved };
    },

    /** Restores bindings saved earlier. Unknown actions, reserved and repeated keys are dropped. */
    setBindings(saved) {
      const next = original();
      const used = new Set();
      if (saved && typeof saved === 'object') {
        for (const { id } of ACTIONS) {
          if (!Array.isArray(saved[id])) continue;
          next[id] = saved[id].filter((c) => typeof c === 'string' && !RESERVED.test(c)).slice(0, SLOTS);
        }
      }
      for (const { id } of ACTIONS) next[id] = next[id].filter((c) => !used.has(c) && used.add(c));
      bindings = next;
      index();
      release();
    },
  };
}

/**
 * Connects an input to a browser window.
 *   surface       element that captures the mouse
 *   onKey(event)  gets every key press first; returning true keeps it from the game
 *   onAway()      focus was lost or the tab hidden
 *   onFreed()     the player left the captured mouse (Esc)
 */
export function attachInput({ input, surface, win, onKey, onAway, onFreed }) {
  const doc = win.document;
  let asked = false; // we gave the mouse back ourselves
  let dragging = false;
  let settle = 0; // events to skip after the capture starts; the first one can carry a jump
  const off = [];
  const on = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    off.push(() => target.removeEventListener(type, fn, opts));
  };
  const captured = () => doc.pointerLockElement === surface;

  on(win, 'keydown', (e) => {
    if (onKey(e)) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return; // leave browser shortcuts alone
    if (input.press(e.code, e.repeat)) e.preventDefault();
  });
  on(win, 'keyup', (e) => input.lift(e.code));
  on(win, 'blur', () => {
    input.release();
    onAway();
  });
  on(doc, 'visibilitychange', () => {
    if (doc.visibilityState !== 'hidden') return;
    input.release();
    onAway();
  });
  on(surface, 'mousedown', (e) => {
    if (e.button !== 0 || !input.active) return;
    dragging = true;
    capture();
  });
  on(win, 'mouseup', () => {
    dragging = false;
  });
  on(doc, 'mousemove', (e) => {
    if (!captured() && !dragging) return;
    if (settle > 0) settle--;
    else input.look(e.movementX, e.movementY);
  });
  on(doc, 'pointerlockchange', () => {
    if (captured()) {
      settle = 1;
      if (!input.active) free(); // granted late, when a menu is open already
      return;
    }
    input.release();
    if (!asked) onFreed();
    asked = false;
  });

  on(doc, 'contextmenu', (e) => {
    if (input.active) e.preventDefault();
  });

  /** Asks for the mouse. A refusal is normal (too soon after Esc, embedded page); dragging still turns the view. */
  function capture() {
    if (captured() || !surface.requestPointerLock) return;
    asked = false;
    const refused = () => {};
    try {
      surface.requestPointerLock({ unadjustedMovement: true })?.catch?.((e) => {
        if (e?.name === 'NotSupportedError') surface.requestPointerLock()?.catch?.(refused);
      });
    } catch {
      refused();
    }
  }

  function free() {
    dragging = false;
    if (!captured()) return;
    asked = true;
    doc.exitPointerLock();
  }

  return {
    capture,
    free,
    captured,
    /** Reads the first standard gamepad; call once per frame. */
    poll() {
      const list = win.navigator?.getGamepads?.() ?? [];
      const g = [...list].find((p) => p?.connected && p.mapping === 'standard');
      const snap = g ? { axes: [...g.axes], buttons: g.buttons.map((b) => b.value) } : null;
      input.pad(snap);
      return snap;
    },
    dispose() {
      for (const f of off) f();
    },
  };
}
