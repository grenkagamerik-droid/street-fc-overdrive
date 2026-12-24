// MatchSession — runs a full 3v3 match: builds rosters from the save profile,
// drives the 120 Hz engine, renders meshes, camera, VFX, HUD, sound and goal replays.
// createMatchSession(app) -> { start(cfg), stop(), update(dt, now), replaying, state }

import * as THREE from 'three';
import { createMatch, stepMatch, drainEvents, resetKickoff } from './core/matchEngine.js';
import { PITCH, GOAL, BALL, PLAYER, FIXED_DT } from './core/constants.js';
import { clamp, vdistXZ } from './core/math.js';
import { createFieldAI } from './ai/aiField.js';
import { HUMAN_TEAM_PROFILE, getBossProfile, applyBossProfile } from './ai/bossProfiles.js';
import { createPlayerMesh, createBallMesh } from './render/playerMesh.js';
import { createBallMarker } from './render/ballMarker.js';
import { createShotArc, previewArc } from './render/shotArc.js';
import { worldToScreen } from './render/cameraRig.js';
import { computeSquad } from './meta/chemistry.js';
import { getPlayerById, getRosterByRole, overallOf, ROSTER } from './meta/rosterData.js';
import { isUltReady, triggerUlt, ultForPlayer } from './core/overdrive.js';

const RARITY_ORDER = ['bronze', 'silver', 'gold', 'elite', 'icon'];
const REPLAY_HZ = 30, REPLAY_MAX = 3.8;

function entryOf(profile, id) {
  return (profile.owned || []).find((o) => o.playerId === id) || { playerId: id, level: 1, xp: 0, shards: 0 };
}

/** Home roster built from the active squad (GK, DF, FW) with chemistry + player levels. */
export function buildHomeRoster(profile) {
  const s = profile.squad || {};
  const ids = [s.gk, s.df, s.fw];
  const fallback = ROSTER.filter((p) => ['GK', 'DF', 'FW'].includes(p.role));
  for (let i = 0; i < 3; i++) if (!ids[i] || !getPlayerById(ids[i])) ids[i] = fallback.find((p) => p.role === ['GK', 'DF', 'FW'][i])?.id;
  const entries = ids.map((id) => {
    const o = entryOf(profile, id);
    return { playerId: id, level: o.level || 1, shards: o.shards || 0 };
  });
  const sq = computeSquad(entries);
  const roster = sq.adjusted.map((a, i) => {
    const src = getPlayerById(a.playerId) || {};
    return {
      name: a.name, role: a.role, style: a.style, district: a.district,
      stats: { ...a.stats, ovr: overallOf(a.stats) },
      look: src.look || {}, rarityIdx: Math.max(0, RARITY_ORDER.indexOf(a.rarity)),
      ult: a.ult ?? src.ult ?? null,
    };
  });
  return { roster, squad: sq, ids };
}

/** Away roster for a boss/division profile: three opponents scaled by the division. */
export function buildAwayRoster(profile) {
  const div = clamp(profile.division ?? 0, 0, 4);
  const pick = (role) => {
    const list = getRosterByRole(role).slice().sort((a, b) => overallOf(a.stats) - overallOf(b.stats));
    return list[clamp(Math.round((div + 1) * (list.length - 1) / 4) - (role === 'GK' ? 0 : 0), 0, list.length - 1)];
  };
  const base = [pick('GK'), pick('DF'), pick('FW')].filter(Boolean).map((p) => ({
    name: p.name, role: p.role, style: p.style, district: p.district,
    stats: { ...p.stats, ovr: overallOf(p.stats) }, look: p.look || {},
    rarityIdx: RARITY_ORDER.indexOf(p.rarity),
  }));
  return applyBossProfile(base, profile).map((p) => ({ ...p, rarityIdx: p.rarityIdx ?? 0 }));
}

export function createMatchSession(app) {
  const { sm, rig, vfx, sfx, hud, touch } = app;
  const scene = sm.scene;
  const arc = createShotArc(scene);
  const ballMeshObj = createBallMesh();
  scene.add(ballMeshObj.mesh);
  const ballMarker = createBallMarker(scene);
  const ultTypeOf = (p) => (p && p.ult && p.ult.active) || null;
  let meshes = [];
  let state = null;
  let running = false, paused = false, finished = false;
  let cfgRef = null;
  let time = 0, acc = 0;
  let lastReplay = null, replay = null, lastShotInfo = null;
  let samples = [];
  let trailColor = 0x39f2ff, manualAt = -10, lastPoss = -1, ultAnnounced = [false, false];
  const tmpArc = [];
  const tmpDir = new THREE.Vector3();

  function clearMeshes() {
    for (const m of meshes) { scene.remove(m.group); if (m.dispose) m.dispose(); }
    meshes = [];
  }

  function start(cfg) {
    cfgRef = cfg;
    clearMeshes();
    vfx.clear();
    const boss = cfg.bossProfile || getBossProfile(cfg.division ?? 0);
    const home = cfg.homeRoster ? { roster: cfg.homeRoster } : buildHomeRoster(app.profile);
    const away = cfg.awayRoster || buildAwayRoster(boss);
    const ai = createFieldAI({ profiles: [HUMAN_TEAM_PROFILE, boss], seed: (Date.now() & 0xffff) + 7 });
    state = createMatch({
      arena: cfg.arena ?? 0, home: home.roster, away,
      duration: cfg.duration ?? 180, mode: cfg.mode || 'league', ai,
    });
    if (cfg.kickoffTeam != null) resetKickoff(state, cfg.kickoffTeam);
    state.activeIdx[0] = 2;
    for (const p of state.players) {
      const m = createPlayerMesh({ id: p.id, team: p.team, role: p.role, isGK: p.role === 'GK', look: p.look || {}, rarity: p.team === 0 ? (home.roster[meshes.length % 3]?.rarityIdx ?? 0) : 0 });
      scene.add(m.group);
      meshes.push(m);
    }
    const bm = ballMeshObj.mesh;
    bm.position.set(0, BALL.R, 0);
    samples = []; replay = null; running = true; paused = false; finished = false;
    acc = 0; time = 0; lastReplay = null; lastPoss = -1; ultAnnounced = [false, false];
    hud.setVisible(true);
    hud.showReplay(false);
    rig.setReplay(false);
    rig.setPreset(app.cameraPreset || 'tv');
    sfx.startCrowd && sfx.startCrowd();
    return state;
  }

  function stop() {
    running = false; paused = false;
    clearMeshes();
    hud.setVisible(false);
    hud.showReplay(false);
    rig.setReplay(false);
    arc.hide();
    vfx.clear();
    sfx.stopCrowd && sfx.stopCrowd();
    state = null;
  }

  function setPaused(v) {
    paused = !!v;
    if (paused && sfx.suspend) sfx.suspend(); else if (!paused) sfx.resume && sfx.resume();
  }

  // ---------- replay ----------
  function recordSample() {
    if (!state) return;
    const s = {
      t: state.time, bx: state.ball.pos.x, by: state.ball.pos.y, bz: state.ball.pos.z,
      p: state.players.map((p) => [p.pos.x, p.pos.z, p.facingAngle, p.state, p.vel.x, p.vel.z]),
    };
    samples.push(s);
    while (samples.length > REPLAY_MAX * REPLAY_HZ) samples.shift();
  }

  function startReplay(ev) {
    if (samples.length < 10) return;
    const dur = Math.min(1.7, samples.length / REPLAY_HZ);
    const from = Math.max(0, samples.length - Math.round(dur * REPLAY_HZ));
    lastReplay = samples.slice(from, samples.length);
    replay = { t: 0, dur, side: ev.team === 0 ? 1 : -1, idx: 0, kmh: Math.round((ev.speed || 0) * 3.6) };
    rig.setReplay(true, { goalSide: replay.side, target: { x: state.ball.pos.x, y: 0.4, z: state.ball.pos.z } });
    hud.showReplay(true, `${replay.kmh} км/ч`);
    rig.setPreset(app.cameraPreset || 'tv');
  }

  function endReplay() {
    if (!replay) return;
    replay = null; lastReplay = null;
    rig.setReplay(false);
    hud.showReplay(false);
    if (state && state.phase === 'goal') state.phaseTimer = Math.min(state.phaseTimer, 0.35);
  }

  function applyReplay(dt) {
    replay.t += dt * 0.62;
    if (replay.t >= replay.dur) { endReplay(); return; }
    const f = replay.t * REPLAY_HZ;
    const i0 = clamp(Math.floor(f), 0, lastReplay.length - 1);
    const i1 = clamp(i0 + 1, 0, lastReplay.length - 1);
    const k = clamp(f - i0, 0, 1);
    const a = lastReplay[i0], b = lastReplay[i1];
    ballMeshObj.mesh.position.set(a.bx + (b.bx - a.bx) * k, a.by + (b.by - a.by) * k, a.bz + (b.bz - a.bz) * k);
    for (let i = 0; i < state.players.length; i++) {
      const p = state.players[i];
      const pa = a.p[i], pb = b.p[i];
      p.pos.x = pa[0] + (pb[0] - pa[0]) * k;
      p.pos.z = pa[1] + (pb[1] - pa[1]) * k;
      p.facingAngle = pa[2];
      p.state = pa[3];
      p.vel.x = pa[4]; p.vel.z = pa[5];
    }
    const dx = b.bx - a.bx, dz = b.bz - a.bz;
    ballMeshObj.mesh.rotation.x -= Math.hypot(dx, dz) * 3;
    vfx.spawn('trail', ballMeshObj.mesh.position, { color: 0x8ff0ff, count: 1 });
  }

  // ---------- engine events ----------
  function onEvents() {
    const evs = drainEvents ? drainEvents(state) : state.events.splice(0, state.events.length);
    if (!evs || !evs.length) return;
    for (const e of evs) {
      const pos = { x: e.x || state.ball.pos.x, y: e.y || 0.12, z: e.z || state.ball.pos.z };
      switch (e.type) {
        case 'shot': {
          const power = clamp((e.power ?? e.charge ?? 0.6), 0, 1);
          lastShotInfo = { t: state.time, team: e.team, kmh: e.kmh || 0, ult: e.ult || null, x: e.x || 0, z: e.z || 0 };
          sfx.play('shot', { speed: power, volume: 0.75 + power * 0.25 });
          sm.addShake(0.25 + power * 0.5); hud.impact(power, e.team === 0 ? '255,170,80' : '255,96,96');
          if (e.team === 0) navigator.vibrate && app.settings().vibration && navigator.vibrate(15);
          vfx.spawn('dust', { x: e.x, y: 0.06, z: e.z }, { count: 6 });
          vfx.shockwave('', pos, { r0: 0.22, r1: 1.9 + 1.8 * power, life: 0.3, color: 0xff7a1a, over: true }); // orange shock front over bodies
          vfx.shockwave('', pos, { r0: 0.12, r1: 1.2 + 1.2 * power, life: 0.2, color: 0xfff0c8, over: true }); // white-hot core
          vfx.spawn('sparks', pos, { count: Math.round(10 + power * 12), speed: 6 + power * 6, up: 3.4 + power * 2.2, size: 0.3, life: 0.32, color: 0xffc23a });
          break;
        }
        case 'pass': sfx.play('pass', { speed: 0.5, volume: 0.7 }); break;
        case 'touch': sfx.play('touch', { speed: 0.8, volume: 0.5 }); break;
        case 'firsttouch': vfx.spawn('dust', { x: state.ball.pos.x, y: 0.05, z: state.ball.pos.z }, { count: 3 }); break;
        case 'knockon': sfx.play('pass', { speed: 0.9, volume: 0.6 }); break;
        case 'bounce': sfx.play('touch', { speed: clamp((e.speed || 0) / 18, 0.1, 1), volume: 0.6 }); break;
        case 'wall':
          sfx.play('wall', { speed: clamp((e.speed || 6) / 16, 0.2, 1) }); vfx.spawn('sparks', pos, { count: 5 });
          if (app.arenaCtl && app.arenaCtl.kickWall) app.arenaCtl.kickWall(e.side, e.speed || 6);
          break;
        case 'post':
          sfx.play('post', {}); sm.addShake(0.8); vfx.spawn('sparks', pos, { count: 16, speed: 7 }); hud.banner('ШТАНГА!', '', 900); break;
        case 'net':
          sfx.play('net', {}); if (app.arenaCtl && app.arenaCtl.kickNet) app.arenaCtl.kickNet(e.side, e.speed || 10); break;
        case 'goal':
          sfx.play('goal', {});
          hud.banner('ГОЛ!', e.bonus ? 'РИКОШЕТ x1.5' : (e.team === 0 ? 'ТВОЯ КОМАНДА' : 'СОПЕРНИК'), 2000, e.team === 0 ? 'good' : 'bad');
          vfx.spawn('confetti', { x: e.x || 0, y: 1.2, z: e.z || 0 }, { count: 70 });
          vfx.shockwave('goal', pos);
          sm.addShake(0.9);
          if (app.settings().vibration) navigator.vibrate && navigator.vibrate([25, 30, 50]);
          arc.hide();
          // only replay goals worth watching: long strikes, ults, wall-pass finishes (a tap-in replay is dead time)
          {
            const ls = lastShotInfo, fresh = !!ls && ls.team === e.team && state.time - ls.t < 3.5;
            const dist = fresh ? Math.hypot(PITCH.halfX - Math.abs(ls.x), ls.z) : 0;
            if (e.bonus > 1 || (fresh && (ls.ult || ls.kmh >= 95 || dist >= 11))) startReplay(e);
            else state.phaseTimer = Math.min(state.phaseTimer, 1.0);
          }
          break;
        case 'panna': sfx.play('kick', { speed: 0.7, volume: 0.8 }); vfx.shockwave('panna', state.ball.pos); hud.banner('ПАННА!', '+28% OVERDRIVE', 1100, 'good'); sm.addShake(0.35); break;
        case 'foul':
          sfx.play('whistle', {}); hud.banner('ФОЛ!', e.penalty ? 'ПЕНАЛЬТИ' : 'ШТРАФНОЙ', 1400, 'bad');
          vfx.spawn('dust', state.ball.pos, { count: 8 }); break;
        case 'setpiece': hud.banner(e.penalty ? 'ПЕНАЛЬТИ' : 'ШТРАФНОЙ', 'СВОБОДНЫЙ УДАР', 1200); break;
        case 'tackleStart': case 'slide': sfx.play('tackle', {}); break;
        case 'ult':
          sfx.play('ult', {}); vfx.shockwave('ult', state.players[e.playerId]?.pos || state.ball.pos);
          sm.addShake(0.7);
          hud.banner('ОВЕРДРАЙВ!', e.team === 0 ? 'ТВОЯ УЛЬТА' : 'УЛЬТА СОПЕРНИКА', 1500, e.team === 0 ? 'good' : 'bad');
          ultAnnounced[e.team] = false;
          break;
        case 'ultready':
          sfx.play('levelUp', {}); if (e.team === 0) hud.banner('УЛЬТА ГОТОВА', 'ЖМИ УЛЬТА', 1100, 'good');
          break;
        case 'wallpass': sfx.play('pass', { speed: 1.2, volume: 0.6 }); break;
        case 'finta': sfx.play('touch', { speed: 1.1, volume: 0.55 }); break;
        case 'fulltime': sfx.play('whistle', {}); if (e.winner === 0) sfx.play('goal', {}); finish(); break;
        default: break;
      }
    }
  }

  function finish() {
    if (finished) return;
    finished = true;
    const res = {
      score: state.score.slice(), winner: state.winner, mode: state.mode,
      shots: state.shots.slice(), onTarget: state.onTarget.slice(), fouls: state.statsFouls.slice(),
      arena: state.arena.id, duration: state.duration,
    };
    stop();
    if (app.onMatchEnd) app.onMatchEnd(res);
  }

  // ---------- per-frame ----------
  function updateCtx() {
    const act = state.players[state.activeIdx[0]];
    const mate = state.players.find((p) => p.team === 0 && p.id !== act.id && p.role !== 'GK');
    return { ball: state.ball, activePlayer: act, partner: mate ? { x: mate.pos.x, y: 1, z: mate.pos.z } : null, attackSide: 1 };
  }

  function autoSwitch() {
    const b = state.ball;
    const lt = b.lastTouch;
    const cand = [1, 2].map((i) => state.players[i]).filter((p) => p.role !== 'GK');
    let best = cand[0], bd = 1e9;
    for (const p of cand) {
      const bonus = lt && lt.playerId === p.id ? 2.0 : 0;
      const d = vdistXZ(p.pos, b.pos) - bonus;
      if (d < bd) { bd = d; best = p; }
    }
    if (best) state.activeIdx[0] = best.id;
  }

  function nearestToBallIdx() {
    const b = state.ball;
    let id = -1, bd = 1e9;
    for (const p of state.players) {
      if (p.team !== 0 || p.role === 'GK') continue;
      const d = vdistXZ(p.pos, b.pos);
      if (d < bd) { bd = d; id = p.id; }
    }
    return id;
  }

  function update(dt, now) {
    if (!running || !state) return;
    time = now ? now / 1000 : time + dt;
    if (replay) { applyReplay(dt); stepVisuals(dt, true); return; }
    if (paused) { stepVisuals(0, true); return; }

    const active = state.players[state.activeIdx[0]];
    const lt = state.ball.lastTouch;
    const hasBall = state.possession === 0 && !!active && !!lt && lt.playerId === state.activeIdx[0] && vdistXZ(active.pos, state.ball.pos) < 1.7;
    const ultReady = isUltReady(state, 0);
    const closeDef = !!active && !hasBall && vdistXZ(active.pos, state.ball.pos) < 3.2;
    // Camera-relative input basis (screen right / screen up in world XZ).
    const fwdTmp = app.sm.camera.getWorldDirection(tmpDir);
    let bfx = fwdTmp.x, bfz = fwdTmp.z;
    const bfl = Math.hypot(bfx, bfz) || 1;
    bfx /= bfl; bfz /= bfl;
    const basis = { fx: bfx, fz: bfz, rx: -bfz, rz: bfx };
    touch.update(dt, { hasBall, ultReady, closeDef, basis, charging: hasBall && touch.ctrl.charge > 0.05 });
    const stick = touch.ctrl.dir && (touch.ctrl.dir.x || touch.ctrl.dir.z) ? touch.ctrl.dir : null;
    state.inputDir[0] = stick;

    // auto-switch to the teammate who received the ball (never during a chase)
    if (state.possession === 0 && lt && lt.playerId !== state.activeIdx[0] && state.phase === 'play') {
      const c = state.players[lt.playerId];
      if (c && c.team === 0 && c.role !== 'GK' && vdistXZ(c.pos, state.ball.pos) < 2.0) state.activeIdx[0] = c.id;
    }
    // the opponent won the ball: snap control to the nearest defender unless the user just picked someone
    if (state.phase === 'play' && state.possession === 1 && active && active.role === 'FW'
        && vdistXZ(active.pos, state.ball.pos) > 5.5 && time - manualAt > 2.5) {
      const near = state.players[nearestToBallIdx()];
      if (near && near.id !== active.id) state.activeIdx[0] = near.id;
    }

    // human ult trigger (fires before the tick so cannon/finesse boost the same shot)
    if (ultReady && touch.ctrl.ult && active) {
      const type = ultForPlayer(active);
      if (triggerUlt(state, active, type)) {
        onEvents();
        if (type === 'cannon' || type === 'finesse') {
          touch.ctrl.intent = 'shoot';
          touch.ctrl.charge = 0.9;
          touch.ctrl.finesse = 0;
        } else {
          touch.ctrl.intent = null;
          touch.ctrl.ult = false;
        }
      } else touch.ctrl.ult = false;
    }

    stepMatch(state, dt, [touch.ctrl, null]);
    onEvents();
    touch.ctrl.ult = false;
    if (!running || finished) return;
    if (state.possession !== lastPoss) { // possession flip: ring in the new owner's colour (blue = won, red = lost)
      if (lastPoss >= 0 && state.possession >= 0) vfx.shockwave('', state.ball.pos, { r0: 0.25, r1: 2.1, life: 0.34, color: state.possession === 0 ? 0x35d6ff : 0xff4d5e, over: true });
      lastPoss = state.possession;
    }
    // shot arc preview while charging
    const act2 = state.players[state.activeIdx[0]];
    const lt2 = state.ball.lastTouch;
    const charging = act2 && lt2 && lt2.playerId === act2.id && touch.ctrl.charge > 0.05 && state.phase === 'play' && state.possession === 0;
    if (charging) {
      const dx = act2.facing.x, dz = act2.facing.z;
      const len = Math.hypot(dx, dz) || 1;
      const sp = 16 + touch.ctrl.charge * 16;
      const pvLoft = clamp((touch.ctrl.loft || 0) + 0.16 + touch.ctrl.charge * 0.34, 0, 1);
      const tGoalX = PITCH.halfX;
      const distGoal = Math.max(4, Math.hypot(tGoalX - state.ball.pos.x, state.ball.pos.z));
      previewArc({ x: state.ball.pos.x, y: Math.max(BALL.R, state.ball.pos.y), z: state.ball.pos.z }, { x: dx / len, z: dz / len }, sp, pvLoft, touch.ctrl.finesse || 0, tmpArc, distGoal);
      arc.show(tmpArc);
    } else arc.hide();

    // ball trail during ults
    const ult = state.ult;
    if (ult && ult.timeLeft > 0) {
      trailColor = ult.type === 'cannon' ? 0xff8a2a : ult.type === 'phantom' ? 0xb07bff : ult.type === 'wall' ? 0xffe066 : 0x39f2ff;
      vfx.setBallTrail(true, trailColor);
    } else vfx.setBallTrail(false);

    stepVisuals(dt, false);
  }
  const visBall = { pos: { x: 0, y: 0, z: 0 } };
  const visP = { pos: { x: 0, y: 0, z: 0 }, vel: null, state: 0, sprinting: false, facingAngle: 0, ult: null }; // render proxy
  function stepVisuals(dt, still) {
    if (!state) return;
    const ball = state.ball, pv = state.prev, a = pv ? clamp(state.acc / FIXED_DT, 0, 1) : 1; // alpha between 120 Hz ticks
    for (const k of ['x', 'y', 'z']) visBall.pos[k] = pv ? pv.ball[k] + (ball.pos[k] - pv.ball[k]) * a : ball.pos[k];
    ballMeshObj.mesh.position.set(visBall.pos.x, visBall.pos.y, visBall.pos.z);
    const sp = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
    ballMarker.update(visBall, sp, time, state);
    if (sp > 0.4) {
      const w = ball.omega, r = ballMeshObj.mesh.rotation;
      r.x -= (ball.vel.z * dt) / BALL.R * 0.5 + (w.x || 0) * dt * 0.2;
      r.z += (ball.vel.x * dt) / BALL.R * 0.5;
    }
    for (let i = 0; i < state.players.length; i++) {
      const p = state.players[i], m = meshes[i];
      if (!m) continue;
      const pvp = pv && pv.players[i];
      visP.pos.x = pvp ? pvp.x + (p.pos.x - pvp.x) * a : p.pos.x;
      visP.pos.z = pvp ? pvp.z + (p.pos.z - pvp.z) * a : p.pos.z;
      Object.assign(visP, { vel: p.vel, state: p.state, sprinting: p.sprinting, facingAngle: p.facingAngle, ult: p.ult });
      m.update(dt, visP, time);
      m.setActive && m.setActive(p.team === 0 && p.id === state.activeIdx[0]);
      m.setUlt && m.setUlt(!!(p.ult && p.ult.timeLeft > 0));
    }
    // candidate marker (dim ▽) for the next defender to switch to
    const cand = state.players[nearestToBallIdx()];
    meshes.forEach((m, i) => { const p = state.players[i]; if (m && m.setCandidate) m.setCandidate(p === cand && p.id !== state.activeIdx[0]); });
    if (dt > 0) {
      acc += dt;
      while (acc >= 1 / REPLAY_HZ) { acc -= 1 / REPLAY_HZ; recordSample(); }
      vfx.updateBall(visBall.pos, sp, dt);
      vfx.update(dt);
    }
    if (app.arenaCtl && app.arenaCtl.update) app.arenaCtl.update(dt, time);
    rig.update(dt > 0 ? dt : 1 / 240, updateCtx()); if (app.arenaCtl && app.arenaCtl.cutGoals) app.arenaCtl.cutGoals(sm.camera.position.x);
    const W = sm.state.width, H = sm.state.height;
    hud.update(dt, { state, camera: { w: W, h: H }, project: (v) => worldToScreen(sm.camera, v, W, H) });
    hud.setUltReady(isUltReady(state, 0));
    if (sfx.setCrowd) {
      const speed = clamp((sp - 6) / 22, 0, 1);
      const near = clamp(1 - Math.abs(ball.pos.x) / PITCH.halfX, 0, 1);
      sfx.setCrowd(clamp(0.3 + speed * 0.3 + near * 0.25, 0, 1));
    }
  }

  return {
    start, stop, update, setPaused, endReplay, get debugMeshes() { return meshes; },
    get state() { return state; },
    get replaying() { return !!replay; },
    get paused() { return paused; },
    get activePlayer() { return state ? state.players[state.activeIdx[0]] : null; },
    nextPlayer() {
      if (!state) return;
      const order = [1, 2];
      const cur = order.indexOf(state.activeIdx[0]);
      const act = state.players[order[(cur + 1) % order.length]];
      state.activeIdx[0] = act.id;
      manualAt = time;
      sfx.play('uiClick', { volume: 0.5 });
    },
    dispose() {
      stop(); arc.dispose(); ballMarker.dispose();
      scene.remove(ballMeshObj.mesh);
    },
  };
}
