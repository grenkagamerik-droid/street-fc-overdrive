// Match state machine: timer, kickoff, goals, fouls/penalties, ult tick, orchestration.
// Pure module (no three.js, no DOM).

import { PITCH, GOAL, PLAYER, MATCH, FIXED_DT, MAX_FRAME_DT, WALL_PASS, OVERDRIVE } from './constants.js';
import { vdistXZ } from './math.js';
import { createBall, resetBall, stepBall, ballSpeed } from './physics.js';
import { createPlayer, stepPlayer, startStandingTackle, startSlide, stunPlayer, detectFoul, resolveBodies, clampToPitch, PSTATE } from './playerPhysics.js';
import { getArena } from './constants.js';
import { markWallHit } from './dribble.js';
import { addOverdrive, triggerUlt, tickUlt } from './overdrive.js';
import { handleBallContacts, handleActions, doPass, doShot, doFinta, findPassTarget, laneOpenness } from './matchPlay.js';

export function createMatch(opts = {}) {
  const arena = getArena(opts.arena ?? 0);
  const home = opts.home || defaultRoster();
  const away = opts.away || defaultRoster();
  const players = [];
  const formation = MATCH.formation;
  for (let t = 0; t < 2; t++) {
    const squad = t === 0 ? home : away;
    for (let i = 0; i < 3; i++) {
      const f = formation[i];
      const entry = squad[i] || {};
      players.push(createPlayer({
        id: t * 3 + i,
        team: t,
        role: f.role,
        name: entry.name || `${f.role}${i}`,
        style: entry.style || 'tech',
        district: entry.district || 'center',
        look: entry.look || null,
        rarityIdx: entry.rarityIdx ?? 0,
        stats: entry.stats || { pac: 64, sho: 64, drb: 64, def: 64, ovr: 65 },
        x: t === 0 ? f.x * PITCH.halfX : -f.x * PITCH.halfX,
        z: f.z * PITCH.halfZ * (t === 0 ? 1 : -1),
      }));
    }
  }
  const state = {
    arena,
    players,
    ball: createBall(0, 0),
    time: 0,
    duration: opts.duration ?? MATCH.durationSeconds,
    mode: opts.mode || 'league',
    score: [0, 0],
    shots: [0, 0],
    onTarget: [0, 0],
    possession: -1,
    overdrive: [0, 0],
    ult: { team: -1, type: null, timeLeft: 0, playerId: -1 },
    phase: 'kickoff',
    phaseTimer: MATCH.kickoffFreeze,
    kickoffTeam: opts.kickoffTeam ?? 0,
    acc: 0,
    events: [],
    timeScale: 1,
    slowmoTimer: 0,
    hitstop: 0,
    ai: opts.ai || null,
    activeIdx: [2, 2],
    ended: false,
    winner: -1,
    pendingKick: null,
    pendingShot: null,
    goalBy: -1,
    foul: null,
    statsFouls: [0, 0],
    params: opts.params || null,
  };
  state.lastWallHitPass = null;
  state.wallPassGoalPending = null;
  state.inputDir = [null, null];
  resetKickoff(state, 0);
  return state;
}

function defaultRoster() {
  return [
    { name: 'GK', role: 'GK', stats: { pac: 58, sho: 40, drb: 40, def: 70, ovr: 65 } },
    { name: 'DF', role: 'DF', stats: { pac: 64, sho: 58, drb: 60, def: 70, ovr: 65 } },
    { name: 'FW', role: 'FW', stats: { pac: 68, sho: 70, drb: 70, def: 45, ovr: 66 } },
  ].map((e) => ({ ...e, style: 'tech', district: 'center' }));
}

export function resetKickoff(state, kickoffTeam) {
  const { players, ball } = state;
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    const f = MATCH.formation[i % 3];
    const t = p.team;
    p.pos.x = t === 0 ? f.x * PITCH.halfX : -f.x * PITCH.halfX;
    p.pos.z = f.z * PITCH.halfZ * (t === 0 ? 1 : -1);
    p.vel.x = 0; p.vel.z = 0;
    p.state = PSTATE.IDLE;
    p.stateTimer = 0;
    p.cooldown = 0; p.tackleCooldown = 0;
    p.facingAngle = t === 0 ? 0 : Math.PI;
    p.facing.x = Math.cos(p.facingAngle); p.facing.z = Math.sin(p.facingAngle);
    p.sprinting = false;
    p.ult.timeLeft = 0; p.ult.active = null;
  }
  const fw = players[kickoffTeam * 3 + 2];
  fw.pos.x = kickoffTeam === 0 ? -0.8 : 0.8;
  fw.pos.z = 0;
  resetBall(ball, 0, 0);
  ball.lastWallHit = null;
  state.kickoffTeam = kickoffTeam;
  state.phase = 'kickoff';
  state.phaseTimer = MATCH.kickoffFreeze;
  state.pendingKick = null;
  state.pendingShot = null;
  state.wallPassGoalPending = null;
  state.lastWallHitPass = null;
  state.slowmoTimer = 0;
  state.hitstop = 0;
  if (state.ai && typeof state.ai.reset === 'function') state.ai.reset();
}

function snapshotPrev(state) {
  if (!state.prev) state.prev = { ball: { x: 0, y: 0, z: 0 }, players: [] };
  const pb = state.prev.ball;
  pb.x = state.ball.pos.x; pb.y = state.ball.pos.y; pb.z = state.ball.pos.z;
  for (let i = 0; i < state.players.length; i++) {
    const pv = state.prev.players[i] || (state.prev.players[i] = { x: 0, z: 0 });
    pv.x = state.players[i].pos.x; pv.z = state.players[i].pos.z;
  }
}

export function stepMatch(state, frameDt, inputs = {}) {
  if (state.ended) return state.events;
  const dt = Math.min(Math.max(frameDt, 0), MAX_FRAME_DT);
  const scale = state.slowmoTimer > 0 ? state.timeScale : 1;
  state.acc += dt * scale;
  let guard = 0;
  while (state.acc >= FIXED_DT && guard++ < 10) {
    state.acc -= FIXED_DT;
    // prev = state one tick before the latest one, so the renderer can blend
    // prev -> cur by acc/FIXED_DT and advance every display frame.
    snapshotPrev(state);
    tick(state, FIXED_DT, inputs);
  }
  return state.events;
}

function tick(state, dt, inputs) {
  if (state.slowmoTimer > 0) state.slowmoTimer -= dt;
  if (state.hitstop > 0) state.hitstop -= dt;

  if (state.phase === 'goal') {
    state.phaseTimer -= dt;
    if (state.phaseTimer <= 0) resetKickoff(state, state.goalBy === 0 ? 1 : 0);
    updateBallPhysics(state, dt);
    return;
  }
  if (state.phase === 'kickoff') {
    state.phaseTimer -= dt;
    if (state.phaseTimer <= 0) state.phase = 'play';
    updateIdle(state, dt);
    return;
  }
  if (state.phase === 'foul') {
    state.phaseTimer -= dt;
    updateIdle(state, dt);
    if (state.phaseTimer <= 0) beginSetPiece(state);
    return;
  }
  if (state.phase === 'ended') return;

  state.time += dt;
  if (state.time >= state.duration) {
    state.time = state.duration;
    state.phase = 'ended';
    state.ended = true;
    state.winner = state.score[0] > state.score[1] ? 0 : state.score[1] > state.score[0] ? 1 : -1;
    state.events.push({ type: 'fulltime', score: state.score.slice(), winner: state.winner });
    return;
  }

  if (state.ai && typeof state.ai.update === 'function') state.ai.update(state, dt);

  for (let t = 0; t < 2; t++) {
    const ctrl = inputs[t] || null;
    for (let i = 0; i < 3; i++) {
      const p = state.players[t * 3 + i];
      let c;
      if (ctrl && i === state.activeIdx[t]) c = ctrl;
      else if (state.ai && state.ai.control) c = state.ai.control(state, p);
      else c = { dir: { x: 0, z: 0 } };
      const evs = [];
      stepPlayer(p, dt, c, evs);
      for (const e of evs) if (e.type === 'cut') state.events.push(e);
      if (ctrl && i === state.activeIdx[t]) handleActions(state, p, c, evs);
      else if (c && c.intent) handleActions(state, p, c, evs);
    }
  }
  resolveBodies(state.players);
  for (const p of state.players) clampToPitch(p, PITCH.halfX, PITCH.halfZ, PLAYER.radius + 0.05);

  handleBallContacts(state, dt);
  updateBallPhysics(state, dt);
  if (state.ult.timeLeft > 0) tickUlt(state, dt);
  updatePendingShot(state);

  // fouls from sliding challenges
  for (const p of state.players) {
    if (p.state !== PSTATE.SLIDE) continue;
    for (const o of state.players) {
      if (o.team === p.team) continue;
      const f = detectFoul(p, o, state.ball);
      if (f) { callFoul(state, p, o, f); break; }
    }
  }
}

function updateIdle(state, dt) {
  for (let t = 0; t < 2; t++) {
    if (state.ai && state.ai.control) {
      for (let i = 0; i < 3; i++) {
        const p = state.players[t * 3 + i];
        stepPlayer(p, dt, state.ai.control(state, p), []);
      }
    }
  }
  resolveBodies(state.players);
  for (const p of state.players) clampToPitch(p, PITCH.halfX, PITCH.halfZ, PLAYER.radius + 0.05);
  updateBallPhysics(state, dt);
}

function updateBallPhysics(state, dt) {
  const ballEvents = [];
  stepBall(state.ball, dt, state.arena, ballEvents);
  const ball = state.ball;
  for (const e of ballEvents) {
    if (e.type === 'goal') { onGoal(state, e); continue; }
    if (e.type === 'wall') {
      markWallHit(ball, state.time, ball.lastTouch ? ball.lastTouch.team : -1);
      if (ball.lastTouch) state.lastWallHitPass = { at: state.time, team: ball.lastTouch.team };
      state.events.push({ type: 'wall', side: e.side, x: e.x, z: e.z, speed: e.speed });
      continue;
    }
    if (e.type === 'post' || e.type === 'crossbar') {
      state.events.push({ type: 'post', part: e.type, x: e.x, y: e.y, z: e.z, speed: e.speed });
      state.hitstop = 0.04;
      continue;
    }
    if (e.type === 'net') {
      state.events.push({ type: 'net', x: e.x, y: e.y, z: e.z, speed: e.speed });
      continue;
    }
    if (e.type === 'bounce') state.events.push({ type: 'bounce', x: e.x, z: e.z, speed: e.speed });
  }
}

function updatePendingShot(state) {
  const ps = state.pendingShot;
  if (!ps) return;
  if (state.time - ps.at > 2.5) { state.pendingShot = null; return; }
  for (let i = state.events.length - 1; i >= 0; i--) {
    const e = state.events[i];
    if (e.type === 'keeper' && (e.mode === 'catch' || e.mode === 'parry') && e.team !== ps.team) {
      state.onTarget[ps.team] = (state.onTarget[ps.team] || 0) + 1;
      addOverdrive(state, ps.team, OVERDRIVE.perShotOnTarget);
      state.pendingShot = null;
      return;
    }
  }
}

function callFoul(state, tackler, victim, info) {
  const against = victim.team;
  const spot = { x: clampX(victim.pos.x), z: victim.pos.z };
  const penalty = Math.abs(spot.x) > PITCH.halfX - 6.5;
  state.foul = { against, tacklerId: tackler.id, spot, penalty, angle: info.angleDeg };
  state.statsFouls[tackler.team]++;
  state.phase = 'foul';
  state.phaseTimer = 2.0;
  addOverdrive(state, against, OVERDRIVE.perFoul);
  tackler.state = PSTATE.STUN;
  tackler.stateTimer = 1.4;
  state.events.push({ type: 'foul', against, tacklerId: tackler.id, victimId: victim.id, penalty });
}

function clampX(x) {
  return Math.max(-PITCH.halfX + 1, Math.min(PITCH.halfX - 1, x));
}

function beginSetPiece(state) {
  const f = state.foul;
  if (!f) { state.phase = 'play'; return; }
  const ball = state.ball;
  resetBall(ball, f.spot.x, f.spot.z);
  const taker = state.players[f.against * 3 + 2];
  const dirToGoal = f.against === 0 ? 1 : -1;
  if (f.penalty) {
    const penX = dirToGoal * (PITCH.halfX - 8.5);
    resetBall(ball, penX, 0);
    taker.pos.x = penX - dirToGoal * 1.1;
    taker.pos.z = 0;
  } else {
    taker.pos.x = f.spot.x - dirToGoal * 1.0;
    taker.pos.z = f.spot.z;
  }
  taker.facingAngle = dirToGoal > 0 ? 0 : Math.PI;
  taker.facing.x = Math.cos(taker.facingAngle); taker.facing.z = 0;
  state.ball.lastTouch = { team: f.against, playerId: taker.id, at: state.time };
  state.possession = f.against;
  state.pendingKick = null;
  state.pendingShot = null;
  // the set piece is always taken by the forward: hand him to the human controller
  state.activeIdx[f.against] = 2;
  state.events.push({ type: 'setpiece', against: f.against, penalty: f.penalty, spot: f.spot });
  state.phase = 'play';
  state.foul = null;
}

function onGoal(state, e) {
  const scoringTeam = e.team;
  state.score[scoringTeam]++;
  state.goalBy = scoringTeam;
  state.phase = 'goal';
  state.phaseTimer = MATCH.goalCelebration;
  state.hitstop = 0.04;
  state.onTarget[scoringTeam]++;
  state.pendingShot = null;
  const bonus = state.wallPassGoalPending === scoringTeam ? WALL_PASS.goalBonus : 1;
  state.wallPassGoalPending = null;
  addOverdrive(state, scoringTeam, 6);
  state.events.push({ type: 'goal', team: scoringTeam, score: state.score.slice(), bonus, time: state.time, speed: e.speed });
  if (state.mode === 'blitz' && state.score[scoringTeam] >= MATCH.blitzGoals) {
    state.phase = 'ended';
    state.ended = true;
    state.winner = scoringTeam;
    state.events.push({ type: 'fulltime', score: state.score.slice(), winner: scoringTeam });
  }
}

export function drainEvents(state) {
  const out = state.events;
  state.events = [];
  return out;
}

export { addOverdrive, triggerUlt, handleActions, doPass, doShot, doFinta, findPassTarget, laneOpenness, handleBallContacts };
export { PITCH, GOAL, ballSpeed, vdistXZ };
