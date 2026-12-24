// InputTouch — floating analog stick, contextual action buttons (tap vs hold),
// swipes for finesse, keyboard fallback, and a draggable HUD editor layout.
// createInputTouch({ root, onUlt, onSwitch, onPause, onCamera }) -> { ctrl, update(dt, ctx), setEdit, saveLayout, resetLayout, destroy }

import { clamp } from '../core/math.js';

const STICK_RADIUS = 54;      // px, knob travel
const HOLD_MS = 200;          // pass-through / slide / knock-on threshold
const CHARGE_MS = 750;        // full shot power
const LAYOUT_KEY = 'sfc.hud.layout.v2';

// Landscape / tablet: same idea — the action cluster hugs the bottom-right corner,
// leaving the pitch, the goal and the ball free above 60% of the height.
const DEFAULT_LAYOUT = {
  stick: { x: 0.14, y: 0.74, scale: 1, lefty: false },
  shoot: { x: 0.8, y: 0.7 }, pass: { x: 0.84, y: 0.9 },
  sprint: { x: 0.93, y: 0.9 }, tackle: { x: 0.93, y: 0.7 },
  finta: { x: 0.66, y: 0.7 }, ult: { x: 0.88, y: 0.24 }, sw: { x: 0.72, y: 0.9 },
};

// Portrait phones are narrow: the whole action cluster is folded into the bottom-right
// corner (y >= 0.64) so the ball, the duel and the goal stay in the clean upper 2/3.
const PORTRAIT_LAYOUT = {
  stick: { x: 0.16, y: 0.8, scale: 1, lefty: false },
  shoot: { x: 0.85, y: 0.78 }, pass: { x: 0.68, y: 0.88 },
  sprint: { x: 0.9, y: 0.9 }, tackle: { x: 0.9, y: 0.64 },
  finta: { x: 0.67, y: 0.72 }, ult: { x: 0.88, y: 0.3 }, sw: { x: 0.5, y: 0.93 },
};

function defaultLayout() {
  return JSON.parse(JSON.stringify(
    typeof window !== 'undefined' && window.innerHeight > window.innerWidth ? PORTRAIT_LAYOUT : DEFAULT_LAYOUT));
}

function loadLayout() {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    if (!raw) return defaultLayout();
    const l = JSON.parse(raw);
    const out = defaultLayout();
    for (const k of Object.keys(out)) if (l[k]) Object.assign(out[k], l[k]);
    return out;
  } catch (err) { return defaultLayout(); }
}

export function createInputTouch(opts = {}) {
  const root = opts.root || document.body;
  const layout = loadLayout();
  let editMode = false;

  const stickZone = root.querySelector('#stickZone');
  const knob = root.querySelector('#stickKnob');
  const stickBase = root.querySelector('#stickBase');
  const btn = (id) => root.querySelector(`[data-btn="${id}"]`);
  const buttons = {
    pass: btn('pass'), shoot: btn('shoot'), sprint: btn('sprint'),
    tackle: btn('tackle'), finta: btn('finta'), ult: btn('ult'), sw: btn('sw'),
  };
  const chargeBar = root.querySelector('#chargeBar');
  const chargeFill = root.querySelector('#chargeFill');
  const chargeWrap = root.querySelector('#chargeWrap');

  // ---- control state read by the game loop
  const ctrl = {
    dir: { x: 0, z: 0 },
    sprint: false, jockey: false,
    intent: null, charge: 0, finesse: 0, loft: 0, bufferAt: 0, ult: false,
  };

  const stick = { active: false, pointerId: -1, ox: 0, oy: 0, x: 0, y: 0 };
  const held = {}; // id -> { downAt, pointerId, startY, moved, fired }
  const keys = new Set();
  let pending = null; // { intent, charge, finesse, loft, ult }
  let hasBall = true;
  let ultReady = false;

  // ---- layout application
  function applyLayout() {
    const scale = layout.stick.scale || 1;
    const sx = layout.stick.lefty ? 1 - layout.stick.x : layout.stick.x;
    stickZone.style.left = `${(sx - 0.13) * 100}%`;
    stickZone.style.top = `${(layout.stick.y - 0.16) * 100}%`;
    stickBase.style.width = `${124 * scale}px`;
    stickBase.style.height = `${124 * scale}px`;
    for (const id of Object.keys(buttons)) {
      const b = buttons[id];
      if (!b) continue;
      const p = layout[id];
      if (!p) continue;
      b.style.left = `${(p.x) * 100}%`;
      b.style.top = `${(p.y) * 100}%`;
    }
  }
  applyLayout();

  function saveLayout() {
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)); } catch (err) { /* storage disabled */ }
  }
  function resetLayout() {
    Object.assign(layout, defaultLayout());
    applyLayout(); saveLayout();
  }

  // ---- stick
  function onStickDown(e) {
    if (editMode) return;
    if (stick.active) return;
    stick.active = true;
    stick.pointerId = e.pointerId;
    const r = stickBase.getBoundingClientRect();
    stick.ox = r.left + r.width / 2;
    stick.oy = r.top + r.height / 2;
    stick.x = 0; stick.y = 0;
    stickZone.setPointerCapture && stickZone.setPointerCapture(e.pointerId);
    moveKnob(0, 0);
    e.preventDefault();
  }
  function onStickMove(e) {
    if (!stick.active || e.pointerId !== stick.pointerId) return;
    moveKnob(e.clientX - stick.ox, e.clientY - stick.oy);
    e.preventDefault();
  }
  function onStickUp(e) {
    if (!stick.active || e.pointerId !== stick.pointerId) return;
    stick.active = false; stick.x = 0; stick.y = 0;
    moveKnob(0, 0);
  }
  function moveKnob(dx, dy) {
    const len = Math.hypot(dx, dy);
    const max = STICK_RADIUS * (layout.stick.scale || 1);
    const k = len > max ? max / len : 1;
    dx *= k; dy *= k;
    stick.x = dx / max; stick.y = dy / max;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  // ---- buttons
  function fire(id, charge = 0.5, finesse = 0, ult = false) {
    if (id === 'ult') { pending = { intent: 'ult', charge: 1, finesse: 0, ult: true }; return; }
    if (id === 'finta') { pending = { intent: 'finta', charge: 0.5, finesse: 0, ult: false }; return; }
    if (id === 'sw' || id === 'sprint') return;
    if (id === 'shoot') { pending = { intent: 'shoot', charge, finesse, ult }; return; }
    if (id === 'pass') { pending = { intent: charge >= 1 ? 'passThrough' : 'pass', charge: 0.5, finesse: 0, ult: false }; return; }
    if (id === 'tackle') { pending = { intent: charge >= 1 ? 'slide' : 'tackle', charge: 0.5, finesse: 0, ult: false }; return; }
  }

  function onBtnDown(id, e) {
    if (editMode) return;
    const el = buttons[id];
    if (!el) return;
    if (held[id]) return;
    held[id] = { pointerId: e.pointerId, downAt: performance.now(), startY: e.clientY, charge: 0, finesse: 0, firedTap: false };
    el.classList.add('pressed');
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* not supported */ }
    if (id === 'shoot' && chargeWrap) { chargeWrap.classList.add('show'); chargeFill.style.width = '0%'; }
    if (id === 'pass' && held.shoot) cancelShoot();
    e.preventDefault();
  }

  function onBtnMove(id, e) {
    const h = held[id];
    if (!h || h.pointerId !== e.pointerId) return;
    if (id === 'shoot') {
      const dy = e.clientY - h.startY;
      h.finesse = clamp(-dy / 55, -1, 1); // swipe up → +spinY (dips/curls), down → -spinY
    }
    if (editMode) return;
  }

  function cancelShoot() {
    // Fake shot: PASS pressed during the wind-up.
    if (held.shoot) {
      held.shoot.firedTap = true;
      delete held.shoot;
      const el = buttons.shoot;
      if (el) el.classList.remove('pressed');
      if (chargeWrap) chargeWrap.classList.remove('show');
      pending = { intent: 'finta', charge: 0.5, finesse: 0, ult: false };
    }
  }

  function onBtnUp(id, e) {
    const h = held[id];
    if (!h || h.pointerId !== e.pointerId) return;
    const dt = performance.now() - h.downAt;
    delete held[id];
    const el = buttons[id];
    if (el) el.classList.remove('pressed');
    if (id === 'shoot' && chargeWrap) chargeWrap.classList.remove('show');
    if (id === 'sw') { if (opts.onSwitch) opts.onSwitch(); return; }
    if (id === 'ult') { if (opts.onUlt) opts.onUlt(); return; }
    if (id === 'sprint') return; // double-tap knock-on is handled on pointerdown
    if (id === 'shoot') {
      if (h.firedTap) return;
      const charge = clamp(dt / CHARGE_MS, 0.08, 1);
      fire('shoot', charge, h.finesse, ultReady && h.charge >= 1);
      return;
    }
    if (id === 'pass') { fire('pass', dt >= HOLD_MS ? 1 : 0, 0); return; }
    if (id === 'tackle') { fire('tackle', dt >= HOLD_MS ? 1 : 0, 0); return; }
    if (id === 'finta') { fire('finta'); return; }
  }

  // ---- edit-mode dragging
  let drag = null;
  function onEditDown(e) {
    if (!editMode) return;
    const el = e.currentTarget;
    const id = el.dataset.btn;
    const parent = el.offsetParent || root;
    const pr = parent.getBoundingClientRect();
    drag = { id, el, pr, ox: e.clientX, oy: e.clientY };
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    e.preventDefault();
  }
  function onEditMove(e) {
    if (!drag) return;
    const p = layout[drag.id];
    if (!p) return;
    const dx = (e.clientX - drag.ox) / drag.pr.width;
    const dy = (e.clientY - drag.oy) / drag.pr.height;
    p.x = clamp(p.x + dx, 0.05, 0.95);
    p.y = clamp(p.y + dy, 0.08, 0.95);
    drag.ox = e.clientX; drag.oy = e.clientY;
    applyLayout();
  }
  function onEditUp() { if (drag) { drag = null; saveLayout(); } }

  // ---- listeners
  const opt = { passive: false };
  stickZone.addEventListener('pointerdown', onStickDown, opt);
  stickZone.addEventListener('pointermove', onStickMove, opt);
  stickZone.addEventListener('pointerup', onStickUp, opt);
  stickZone.addEventListener('pointercancel', onStickUp, opt);

  for (const id of Object.keys(buttons)) {
    const el = buttons[id];
    if (!el) continue;
    el.addEventListener('pointerdown', (e) => { onBtnDown(id, e); }, opt);
    el.addEventListener('pointermove', (e) => onBtnMove(id, e), opt);
    el.addEventListener('pointerup', (e) => onBtnUp(id, e), opt);
    el.addEventListener('pointercancel', (e) => onBtnUp(id, e), opt);
    el.addEventListener('pointerdown', onEditDown);
    el.addEventListener('pointermove', onEditMove);
    el.addEventListener('pointerup', onEditUp);
  }

  // ---- keyboard fallback
  function onKey(e, down) {
    const k = e.key.toLowerCase();
    if (down) keys.add(k); else keys.delete(k);
    if (!down) {
      if (k === ' ') {
        const heldMs = performance.now() - (held.keyShootAt || 0);
        const charge = clamp(heldMs / CHARGE_MS, 0.08, 1);
        fire('shoot', charge, held.keyFinesse || 0, ultReady && charge >= 1);
      }
      if (k === 'x') { fire('pass', performance.now() - (held.keyPassAt || 0) >= HOLD_MS ? 1 : 0, 0); }
      if (k === 'c') { fire('tackle', performance.now() - (held.keyTackleAt || 0) >= HOLD_MS ? 1 : 0, 0); }
      if (k === 'v') fire('finta');
      if (k === 'f') { if (opts.onUlt) opts.onUlt(); }
      if (k === 'tab') { e.preventDefault(); if (opts.onSwitch) opts.onSwitch(); }
      if (k === 'p') { if (opts.onPause) opts.onPause(); }
      if (k === 'r') { if (opts.onCamera) opts.onCamera(); }
    } else {
      if (k === ' ') held.keyShootAt = performance.now();
      if (k === 'x') held.keyPassAt = performance.now();
      if (k === 'c') held.keyTackleAt = performance.now();
      if (k === 'q') held.keyFinesse = clamp((held.keyFinesse || 0) + 0.35, -1, 1);
      if (k === 'e') held.keyFinesse = clamp((held.keyFinesse || 0) - 0.35, -1, 1);
    }
  }
  const kd = (e) => {
    if (e.target && /input|textarea/i.test(e.target.tagName)) return;
    if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'tab'].includes(e.key.toLowerCase())) e.preventDefault();
    onKey(e, true);
  };
  const ku = (e) => onKey(e, false);
  window.addEventListener('keydown', kd);
  window.addEventListener('keyup', ku);

  // ---- per-frame update
  function update(dt, ctx = {}) {
    if (typeof ctx.hasBall === 'boolean') hasBall = ctx.hasBall;
    if (typeof ctx.ultReady === 'boolean') ultReady = ctx.ultReady;

    // stick → world direction, camera-relative so "up" always means "away from the camera"
    // (broadcast portrait/landscape cameras and the portrait "up the pitch" camera all match).
    let sx0 = 0, sy0 = 0;
    if (stick.active) {
      const dz0 = 0.16;
      const len = Math.hypot(stick.x, stick.y);
      if (len > dz0) {
        const k = Math.min(1, (len - dz0) / (1 - dz0)) / len;
        sx0 = stick.x * k; sy0 = stick.y * k;
      }
    }
    // keyboard merge (screen space: arrows/WASD are screen-relative too)
    let kx = 0, ky = 0;
    if (keys.has('arrowleft') || keys.has('a')) kx -= 1;
    if (keys.has('arrowright') || keys.has('d')) kx += 1;
    if (keys.has('arrowup') || keys.has('w')) ky -= 1;
    if (keys.has('arrowdown') || keys.has('s')) ky += 1;
    const kl = Math.hypot(kx, ky);
    if (kl > 0) { sx0 = kx / kl; sy0 = ky / kl; }
    const bas = ctx.basis;
    if (bas) {
      // screen up (sy0 < 0) = camera forward; screen right = camera right
      ctrl.dir.x = bas.rx * sx0 - bas.fx * sy0;
      ctrl.dir.z = bas.rz * sx0 - bas.fz * sy0;
    } else {
      ctrl.dir.x = sx0; ctrl.dir.z = sy0;
    }

    const sprintHeld = !!held.sprint || keys.has('shift');
    const userHolding = !!held.shoot || keys.has(' ');
    if (userHolding && held.shoot) { held.shoot.charge = clamp((performance.now() - held.shoot.downAt) / CHARGE_MS, 0, 1); }
    // While defending close to the carrier, SPRINT becomes a low-gravity JOCKEY contain; away from the ball it sprints.
    const closeDef = !!ctx.closeDef;
    ctrl.jockey = sprintHeld && !hasBall && closeDef;
    ctrl.sprint = sprintHeld && (hasBall || !closeDef);

    // Shot charge visual
    if (chargeWrap) {
      const h = held.shoot;
      if (h) {
        const c = clamp((performance.now() - h.downAt) / CHARGE_MS, 0, 1);
        chargeFill.style.width = `${Math.round(c * 100)}%`;
        chargeFill.className = c > 0.9 ? 'red' : c >= 0.4 ? 'green' : 'low';
        chargeWrap.classList.add('show');
      }
    }
    // 0 while nothing is charging: the session uses charge > 0.05 to show the shot arc
    ctrl.charge = held.shoot ? clamp((performance.now() - held.shoot.downAt) / CHARGE_MS, 0.08, 1) : 0;
    ctrl.finesse = held.shoot ? held.shoot.finesse : (held.keyFinesse || 0);

    if (pending) {
      ctrl.intent = pending.intent === 'ult' ? 'shoot' : pending.intent;
      ctrl.charge = pending.charge;
      ctrl.finesse = pending.finesse;
      ctrl.ult = !!pending.ult;
      ctrl.bufferAt = performance.now();
      pending = null;
    }
    const ultBtn = buttons.ult;
    if (ultBtn) ultBtn.classList.toggle('ready', ultReady);
    void dt; void opt;
  }

  function setEdit(on) {
    editMode = !!on;
    root.classList.toggle('editing', editMode);
    if (opts.onEditChange) opts.onEditChange(editMode);
  }

  function destroy() {
    window.removeEventListener('keydown', kd);
    window.removeEventListener('keyup', ku);
  }

  // SPRINT double tap bookkeeping is handled on pointerdown: remember taps
  const sprintEl = buttons.sprint;
  if (sprintEl) {
    sprintEl.addEventListener('pointerdown', () => {
      const now = performance.now();
      if (lastSprintTap && now - lastSprintTap < 300) {
        pending = { intent: 'knockon', charge: 0.5, finesse: 0, ult: false };
        lastSprintTap = 0;
      } else lastSprintTap = now;
    });
  }
  let lastSprintTap = 0;

  return { ctrl, update, setEdit, saveLayout, resetLayout, applyLayout, destroy, layout, get editMode() { return editMode; } };
}
