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
  let replayGoalSide = 1;
  let replayTarget = { x: 0, y: 0.3, z: 0 };

  const posSpring = { value: { x: camera.position.x, y: camera.position.y, z: camera.position.z }, vel: { x: 0, y: 0, z: 0 } };
  const lookSpring = { value: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
  const distSpring = { value: 22, vel: 0 };
  const portraitDist = { value: 9.6, vel: 0 };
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
    const dir = (ctx.attackSide ?? 1) >= 0 ? 1 : -1;

    // ---- Focus: the ball drives the frame; the controlled player only pulls it
    // when he is near the play. No filter here — the position spring below is the
    // single smoothing stage (two cascaded lags made the camera trail the ball).
    const mate = ctx.partner || actPos;
    const dAct = Math.hypot(actPos.x - ballPos.x, actPos.z - ballPos.z);
    const wAct = 0.28 * clamp(1 - (dAct - 7) / 8, 0.25, 1);
    const wBall = 0.52, wAtk = 0.2;
    const atx = clamp(ballPos.x + dir * 4.5, -PITCH.halfX + 2.5, PITCH.halfX - 2.5);
    focus.x = wBall * ballPos.x + wAct * actPos.x + wAtk * atx;
    focus.z = wBall * ballPos.z + wAct * actPos.z + wAtk * ballPos.z * 0.55;
    focus.y = 0.4 + ballPos.y * 0.5;

    // ---- Framing: bounding span of the key triangle around focus.
    let span = 0;
    for (const p of [ballPos, actPos, mate]) {
      if (!p) continue;
      span = Math.max(span, Math.hypot(p.x - focus.x, (p.z - focus.z) * 1.25));
    }

    const aspect = camera.aspect || 1;
    const portrait = aspect < 0.95;
    const elev = Math.atan(preset.height);
    let dist = 0;

    // ---- 1) Desired camera position
    if (portrait) {
      // "Up the pitch": rigid rig behind the play. With the camera `back` metres
      // behind and 0.62*back high, a centre ray pitched atan(0.62) - 10 deg puts
      // the attacked crossbar ~22% from the top and the ball ~70% down (25 deg
      // half-FOV). The LED boards are 1.15 m tall, so backing outside the goal
      // line at 5-6 m altitude stays clear of them.
      // Anchor the rig to the BALL, not to focus: focus carries the 0.9 m lead,
      // which put the ball ~6% lower in the frame than designed.
      const backWant = clamp(8.2 + Math.min(span, 6) * 0.32, 8.2, 10.2) * (preset.distMul + 0.06);
      const back = smoothDamp(portraitDist, backWant, 0.55, d);
      // Lead the rig by the carrier's velocity: the position spring trails a 7 m/s run by
      // ~1.4 m, which let the ball slide away from the frame centre.
      const bvx = ball && ball.vel ? ball.vel.x : 0;
      const avx = act && act.vel ? act.vel.x : 0;
      const leadX = Math.abs(avx) > Math.abs(bvx) ? avx : bvx;
      desiredPos.x = clamp(ballPos.x + leadX * 0.16 - dir * back, -PITCH.halfX - 11, PITCH.halfX + 11);
      desiredPos.y = back * 0.62;
      // The rig looks along the attack axis, so the ball's SCREEN x is driven by z:
      // anchoring z to the ball (with a 30% pull toward the controlled player so he
      // does not leave the frame) keeps it centred instead of at 27-41% of the width.
      desiredPos.z = ballPos.z + (focus.z - ballPos.z) * 0.3;
    } else {
      const vfov = (preset.fov * Math.PI) / 180;
      const aspectComp = clamp(1.34 / aspect, 1.0, 1.56); // portrait phones pull back
      const halfTan = Math.tan(vfov / 2) * Math.min(aspect, 1.6);
      const goalSpan = Math.max(span, Math.abs(dir * PITCH.halfX - focus.x) * 0.42);
      const wantDist = span / (0.72 * Math.max(0.08, halfTan)) * aspectComp * preset.distMul;
      dist = smoothDamp(distSpring, clamp(wantDist + (goalSpan - span) * 0.5, preset.minDist, preset.maxDist), 0.6, d);
      const horiz = Math.cos(elev) * dist;
      const vert = Math.sin(elev) * dist;
      desiredPos.x = focus.x + dir * preset.lead * 0.35;
      desiredPos.y = Math.max(2.4, vert + 1.6);
      desiredPos.z = focus.z + horiz;
    }
    if (replay) {
      const rp = replayPose(ballPos, replayGoalSide);
      desiredPos.x = rp.pos.x; desiredPos.y = rp.pos.y; desiredPos.z = rp.pos.z;
    }
    // Short spring: steady-state lag is 2*tau*v, so tau 0.1 trails a sprinting
    // player by ~0.7 m and a 25 m/s shot by ~2.3 m instead of 6 m.
    smoothDampVec(posSpring, desiredPos, replay ? 0.5 : 0.1, d);

    // ---- 2) Look target derived from the ACTUAL camera position, so the framing
    // (ball at ~70%, crossbar at ~22%) does not bob while the camera catches up.
    const p = posSpring.value;
    if (replay) {
      const rp = replayPose(ballPos, replayGoalSide);
      desiredLook.x = rp.look.x; desiredLook.y = rp.look.y; desiredLook.z = rp.look.z;
    } else if (portrait) {
      // Pitch (atan(0.62) - 5 deg below the ball angle) puts the ball at ~58% of the
      // height, just above the button cluster, crossbar still ~15-20% from the top.
      const pitch = Math.atan(0.62) - 0.085;
      const L = 13;
      desiredLook.x = p.x + dir * Math.cos(pitch) * L;
      desiredLook.y = p.y - Math.sin(pitch) * L;
      desiredLook.z = p.z;
    } else {
      const horiz = Math.cos(elev) * dist;
      const vert = Math.sin(elev) * dist;
      desiredLook.x = p.x + dir * preset.lead * (0.05 + span * 0.04);
      desiredLook.y = p.y - (vert + 0.85);
      desiredLook.z = p.z - (horiz + 0.6);
    }
    smoothDampVec(lookSpring, desiredLook, replay ? 0.42 : 0.08, d);

    camera.position.set(p.x, p.y, p.z);
    camera.lookAt(lookSpring.value.x, lookSpring.value.y, lookSpring.value.z);

    smoothDamp(fovSpring, preset.fov, 0.25, d);
    if (Math.abs(camera.fov - fovSpring.value) > 0.02) {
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
