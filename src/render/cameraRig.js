// CameraRig — critically-damped "TV PRO" broadcast camera with dynamic framing,
// portrait aspect compensation, 3 presets and a goal-replay mode.
// createCameraRig(camera) -> { update(dt, ctx), setPreset(name), nextPreset(), preset,
//                              replayPose(ballPos, goalSide), setReplay(on, opts), dispose() }

import * as THREE from 'three';
import { clamp, lerp, smoothDampVec, smoothDamp } from '../core/math.js';
import { PITCH, GOAL } from '../core/constants.js';

const PRESETS = {
  tv: { name: 'tv', label: 'ТВ ПРО', height: 0.44, distMul: 1.0, fov: 50, lead: 0.9, minDist: 16, maxDist: 27 },
  dynamic: { name: 'dynamic', label: 'ДИНАМИКА', height: 0.3, distMul: 0.82, fov: 46, lead: 1.25, minDist: 13, maxDist: 23 },
  tactical: { name: 'tactical', label: 'ТАКТИКА', height: 0.95, distMul: 1.06, fov: 56, lead: 0.5, minDist: 18, maxDist: 30 },
};
const ORDER = ['tv', 'dynamic', 'tactical'];

export function createCameraRig(camera) {
  let preset = PRESETS.tv;
  let replay = false;
  let replayBlend = 0;
  let replayGoalSide = 1;
  let replayTarget = { x: 0, y: 0.3, z: 0 };

  const posSpring = { value: { x: camera.position.x, y: camera.position.y, z: camera.position.z }, vel: { x: 0, y: 0, z: 0 } };
  const lookSpring = { value: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
  const distSpring = { value: 22, vel: 0 };
  const portraitDist = { value: 15, vel: 0 };
  const attackMulSpring = { value: 0, vel: 0 }; // smooth ownership flip (0.85 s)
  const fovSpring = { value: preset.fov, vel: 0 };
  const desiredPos = { x: 0, y: 0, z: 0 };
  const desiredLook = { x: 0, y: 0, z: 0 };
  const focus = { x: 0, y: 0, z: 0 };

  function setPreset(name) {
    if (PRESETS[name]) preset = PRESETS[name];
    camera.fov = preset.fov;
    camera.updateProjectionMatrix();
  }
  function nextPreset() {
    const i = ORDER.indexOf(preset.name);
    setPreset(ORDER[(i + 1) % ORDER.length]);
    return preset;
  }

  function setReplay(on, opts = {}) {
    replay = !!on;
    if (replay) {
      replayGoalSide = opts.goalSide ?? 1;
      replayTarget = opts.target || replayTarget;
    }
  }

  /** Compute a low cinematic camera pose near the goal for replays (does not touch camera). */
  function replayPose(ballPos, goalSide = replayGoalSide) {
    const gx = goalSide * PITCH.halfX;
    const bx = clamp(ballPos.x, -PITCH.halfX, PITCH.halfX);
    const bz = clamp(ballPos.z, -PITCH.halfZ, PITCH.halfZ);
    const lateral = clamp(bz * 0.55, -4.5, 4.5);
    return {
      pos: {
        x: gx - goalSide * clamp(Math.abs(bx - gx) * 0.28, 2.2, 7.5) + goalSide * 0.6,
        y: 1.55 + clamp(ballPos.y * 0.25, 0, 1.2),
        z: lateral - (bz >= 0 ? 1.4 : -1.4),
      },
      look: { x: (gx + bx * 0.55) / 1.55, y: 0.55 + ballPos.y * 0.4, z: bz * 0.7 },
    };
  }

  const aspectFovCache = { aspect: 1 };

  function update(dt, ctx) {
    const d = clamp(dt, 0.0001, 0.05);
    const ball = ctx.ball, act = ctx.activePlayer;
    const ballPos = ball ? ball.pos : { x: 0, y: 0.22, z: 0 };
    const actPos = act ? act.pos : ballPos;

    // ---- Ownership-relative attack direction (which way the human attacks).
    const attackTeam = ctx.attackSide ?? 1; // +1: attacks +x goal
    smoothDamp(attackMulSpring, attackTeam, 0.85, d);
    const dir = clamp(attackMulSpring.value, -1, 1) >= 0 ? 1 : -1;

    // ---- Weighted focus + attack target 4.5 m toward the attacked goal.
    // The ball drives the frame; the controlled player only pulls it when he is
    // actually near the play (otherwise the ball slides out of the portrait frame).
    const mate = ctx.partner || actPos;
    const dAct = Math.hypot(actPos.x - ballPos.x, actPos.z - ballPos.z);
    const wAct = 0.28 * clamp(1 - (dAct - 7) / 8, 0.25, 1);
    const wBall = 0.52, wAtk = 0.2;
    const atx = clamp(ballPos.x + dir * 4.5, -PITCH.halfX + 2.5, PITCH.halfX - 2.5);
    const atz = ballPos.z * 0.55;
    focus.x += (wBall * ballPos.x + wAct * actPos.x + wAtk * atx - focus.x) * Math.min(1, d * 14);
    focus.z += (wBall * ballPos.z + wAct * actPos.z + wAtk * atz - focus.z) * Math.min(1, d * 14);
    focus.y = 0.4 + ballPos.y * 0.5;

    // ---- Framing: bounding span of the key triangle around focus.
    let span = 0;
    for (const p of [ballPos, actPos, mate]) {
      if (!p) continue;
      const dx = (p.x - focus.x), dz = (p.z - focus.z);
      span = Math.max(span, Math.hypot(dx, dz * 1.25));
    }
    // Always keep a slice of the attacked goal area in view.
    const goalX = dir * PITCH.halfX;
    span = Math.max(span, Math.abs(goalX - focus.x) * 0.42);

    const aspect = camera.aspect || 1;
    const vfov = (preset.fov * Math.PI) / 180;
    const aspectComp = clamp(1.34 / aspect, 1.0, 1.56); // portrait phones pull back
    const halfTan = Math.tan(vfov / 2) * Math.min(aspect, 1.6);
    let wantDist = span / (0.72 * Math.max(0.08, halfTan)) * aspectComp * preset.distMul;
    wantDist = clamp(wantDist, preset.minDist, preset.maxDist);
    const dist = smoothDamp(distSpring, wantDist, 0.7, d);

    // Portrait phones: broadcast framing squeezes the long pitch axis into the narrow
    // screen width, so play is tiny with a dead band at the top. Look "up the pitch"
    // instead — the attacked goal is at the top of the screen and players stay big.
    const portrait = aspect < 0.95;
    const elev = Math.atan(preset.height);
    if (portrait) {
      // "Up the pitch": camera sits behind the play and tilts so the attacked goal
      // crossbar lands ~22% from the top of the frame and the ball sits ~70% down,
      // clear of the thumb controls. Derived: with the camera `back` metres behind
      // and 0.62*back high, a centre ray pitched (atan(0.62) - 10 deg) puts the
      // crossbar at 22% and the focus at 70% for any `back` (25 deg half-FOV).
      const backWant = clamp(8.2 + Math.min(span, 6) * 0.32, 8.2, 10.2) * (preset.distMul + 0.06);
      const back = smoothDamp(portraitDist, backWant, 0.7, d);
      const camH = back * 0.62;
      const pitch = Math.atan(0.62) - 0.175;
      desiredPos.x = clamp(focus.x - dir * back, -PITCH.halfX - 8, PITCH.halfX + 8);
      desiredPos.y = camH;
      desiredPos.z = focus.z;
      const L = 13;
      desiredLook.x = desiredPos.x + dir * Math.cos(pitch) * L;
      desiredLook.y = camH - Math.sin(pitch) * L;
      desiredLook.z = focus.z;
    } else {
      const horiz = Math.cos(elev) * dist;
      const vert = Math.sin(elev) * dist;
      desiredPos.x = focus.x + dir * preset.lead * 0.35;
      desiredPos.y = Math.max(2.4, vert + 1.6);
      desiredPos.z = focus.z + horiz;

      // Look slightly ahead of the ball toward the attacked goal so the goal stays framed.
      desiredLook.x = focus.x + dir * preset.lead * (0.4 + span * 0.04);
      desiredLook.y = focus.y + 0.35;
      desiredLook.z = focus.z - 0.6;
    }

    // ---- Replay blend: low camera near the goal.
    if (replay) {
      const rp = replayPose(ballPos, replayGoalSide);
      desiredPos.x = rp.pos.x; desiredPos.y = rp.pos.y; desiredPos.z = rp.pos.z;
      desiredLook.x = rp.look.x; desiredLook.y = rp.look.y; desiredLook.z = rp.look.z;
    }
    replayBlend = smoothDamp({ value: replayBlend, vel: 0 }, replay ? 1 : 0, 0.18, d);

    // ---- Critically damped springs
    smoothDampVec(posSpring, desiredPos, replay ? 0.5 : 0.24, d);
    smoothDampVec(lookSpring, desiredLook, replay ? 0.42 : 0.16, d);

    const p = posSpring.value;
    camera.position.set(p.x, p.y, p.z);
    camera.lookAt(lookSpring.value.x, lookSpring.value.y, lookSpring.value.z);

    const wantFov = preset.fov;
    fovSpring.value = smoothDamp({ value: fovSpring.value, vel: 0 }, wantFov, 0.25, d);
    if (Math.abs(camera.fov - fovSpring.value) > 0.05) {
      camera.fov = fovSpring.value;
      camera.updateProjectionMatrix();
    }
    aspectFovCache.aspect = aspect;
  }

  function dispose() { /* nothing owned */ }

  return {
    update, setPreset, nextPreset, replayPose, setReplay, dispose,
    get preset() { return preset; },
    get replayActive() { return replay; },
    focus,
  };
}

/** Project a world point to screen pixels; returns null when behind the camera. */
export function worldToScreen(camera, v, w, h) {
  const tmp = new THREE.Vector3(v.x, v.y || 0, v.z);
  tmp.project(camera);
  if (tmp.z > 1 || tmp.z < -1) return null;
  return { x: (tmp.x * 0.5 + 0.5) * w, y: (-tmp.y * 0.5 + 0.5) * h, on: Math.abs(tmp.x) <= 0.95 && Math.abs(tmp.y) <= 0.9 };
}

export { PRESETS as CAMERA_PRESETS, GOAL };
