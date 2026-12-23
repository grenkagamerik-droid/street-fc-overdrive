// Input buffer (220 ms) + fake-shot detection. Pure module (no DOM).

import { PLAYER } from './constants.js';

export const ACTION = Object.freeze({
  PASS: 'pass',
  SHOOT: 'shoot',
  TACKLE: 'tackle',
  SPRINT: 'sprint',
  FINTA: 'finta',
  ULT: 'ult',
  SWITCH: 'switch',
});

export function createInputState() {
  return {
    presses: {}, // action -> { t, consumed, releasedAt, holdStart }
    held: {},
    stick: { x: 0, z: 0 },
    stickAngleChange: 0,
    lastStickAngle: 0,
    shootChargeStart: -1,
    fakeShotUntil: -1,
    doubleTapSprintAt: -99,
    lastSprintTapAt: -99,
  };
}

export function press(st, action, tMs) {
  const prev = st.presses[action];
  st.presses[action] = {
    t: tMs,
    consumed: false,
    releasedAt: -1,
    holdStart: tMs,
    prevTapAt: prev ? prev.t : -99,
  };
  st.held[action] = true;
  if (action === ACTION.SHOOT) st.shootChargeStart = tMs;
  if (action === ACTION.SPRINT) {
    if (tMs - st.lastSprintTapAt < 280) st.doubleTapSprintAt = tMs;
    st.lastSprintTapAt = tMs;
  }
  return st.presses[action];
}

export function release(st, action, tMs) {
  const p = st.presses[action];
  st.held[action] = false;
  if (p) p.releasedAt = tMs;
  if (action === ACTION.SHOOT) {
    const hold = p ? tMs - p.t : 0;
    st.shootChargeStart = -1;
    if (hold < PLAYER.fakeShotWindowMs && st.stickAngleChange > (120 * Math.PI) / 180) {
      st.fakeShotUntil = tMs + 250;
    }
  }
  return p;
}

export function isHeld(st, action) {
  return !!st.held[action];
}

/** How long the action has been held (0 if not held). */
export function holdMs(st, action, tMs) {
  const p = st.presses[action];
  if (!p) return 0;
  if (st.held[action]) return tMs - p.t;
  return p.releasedAt >= 0 ? p.releasedAt - p.t : 0;
}

/**
 * Returns and consumes a buffered press if it is still inside the window
 * (0..windowMs old) or the action is currently held inside its press window.
 */
export function consumeBuffered(st, action, tMs, windowMs = PLAYER.inputBufferMs) {
  const p = st.presses[action];
  if (!p || p.consumed) return false;
  const age = tMs - p.t;
  if (age < -1) return false;
  if (age <= windowMs) {
    p.consumed = true;
    return true;
  }
  p.consumed = true; // expired
  return false;
}

/** Same as consumeBuffered but for a set of actions; returns the first hit or null. */
export function consumeAny(st, actions, tMs, windowMs = PLAYER.inputBufferMs) {
  for (const a of actions) {
    if (consumeBuffered(st, a, tMs, windowMs)) return a;
  }
  return null;
}

/** Peek without consuming: is there a pending buffered press for this action? */
export function peekBuffered(st, action, tMs, windowMs = PLAYER.inputBufferMs) {
  const p = st.presses[action];
  if (!p || p.consumed) return false;
  const age = tMs - p.t;
  return age >= 0 && age <= windowMs;
}

export function setStick(st, x, z, tMs) {
  st.stick.x = x;
  st.stick.z = z;
  const len = Math.hypot(x, z);
  if (len > 0.15) {
    const ang = Math.atan2(z, x);
    if (st.lastStickAngle !== 0) {
      let d = Math.abs(ang - st.lastStickAngle) % (Math.PI * 2);
      if (d > Math.PI) d = Math.PI * 2 - d;
      st.stickAngleChange = d;
    }
    st.lastStickAngle = ang;
  } else {
    st.stickAngleChange = 0;
  }
  st.stickT = tMs;
  return st;
}

/** Fake shot: SHOOT charge started, then PASS pressed inside the window. */
export function fakeShotFromPass(st, tMs) {
  if (st.held[ACTION.SHOOT] && tMs - st.shootChargeStart <= 750) {
    st.fakeShotUntil = tMs;
    st.presses[ACTION.SHOOT].consumed = true;
    st.held[ACTION.SHOOT] = false;
    return true;
  }
  return false;
}

/** Fake shot: shoot released before 180 ms while stick flicked > 120 degrees. */
export function consumeFakeShot(st, tMs) {
  if (st.fakeShotUntil >= tMs) {
    st.fakeShotUntil = -1;
    return true;
  }
  return false;
}

/** Shot charge 0..1 with a 750 ms full-charge window. */
export function shotCharge(st, tMs) {
  if (st.shootChargeStart < 0) return 0;
  return Math.max(0, Math.min(1, (tMs - st.shootChargeStart) / 750));
}

/** Was the shot released and it was a tap (short hold)? */
export function wasTap(st, action) {
  const p = st.presses[action];
  if (!p) return false;
  const dur = (p.releasedAt >= 0 ? p.releasedAt : p.t) - p.t;
  return dur < PLAYER.holdThresholdMs;
}

export function clearInput(st) {
  st.presses = {};
  st.held = {};
  st.stick.x = 0; st.stick.z = 0;
  st.stickAngleChange = 0;
  st.shootChargeStart = -1;
  st.fakeShotUntil = -1;
  return st;
}
