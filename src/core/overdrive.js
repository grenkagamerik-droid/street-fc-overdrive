// Overdrive gauge and ultimate abilities. Pure module.

import { OVERDRIVE } from './constants.js';
import { clamp } from './math.js';

export function addOverdrive(state, team, amount) {
  const before = state.overdrive[team];
  state.overdrive[team] = clamp(before + amount, 0, OVERDRIVE.max);
  if (before < OVERDRIVE.max && state.overdrive[team] >= OVERDRIVE.max) state.events.push({ type: 'ultready', team });
}

export function isUltReady(state, team) {
  return state.overdrive[team] >= OVERDRIVE.max;
}

/** Start an ult for a player (called by UI / AI when the gauge is full). */
export function triggerUlt(state, player, type) {
  if (state.overdrive[player.team] < OVERDRIVE.max) return false;
  if (!OVERDRIVE.ultDurations[type]) return false;
  if (state.ult && state.ult.timeLeft > 0) return false;
  state.overdrive[player.team] = 0;
  const dur = OVERDRIVE.ultDurations[type] || 1.2;
  state.ult = { team: player.team, type, timeLeft: dur, playerId: player.id };
  player.ult.active = type;
  player.ult.timeLeft = dur;
  if (type === 'wall') player.ult.shieldTime = dur;
  if (type === 'phantom') player.stamina = 100;
  state.events.push({ type: 'ult', team: player.team, playerId: player.id, ult: type });
  return true;
}

export function tickUlt(state, dt) {
  if (state.ult.timeLeft <= 0) return;
  state.ult.timeLeft -= dt;
  const p = state.players[state.ult.playerId];
  if (p) {
    p.ult.timeLeft = Math.max(0, state.ult.timeLeft);
    if (state.ult.timeLeft <= 0) p.ult.active = null;
  }
  if (state.ult.timeLeft <= 0) state.ult = { team: -1, type: null, timeLeft: 0, playerId: -1 };
}

/** Pick the ult type for a player from his style (used by AI / auto button). */
export function ultForPlayer(p) {
  if (p.isGK || p.role === 'DF') return 'wall';
  if (p.style === 'power') return 'cannon';
  if (p.style === 'speed') return 'phantom';
  return 'finesse';
}
