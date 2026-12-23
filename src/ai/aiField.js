// Field AI: chaser/carrier logic, weighted passing, shooting, tackling and off-ball movement.
// Pure module (no three.js, no DOM).

import { PITCH, GOAL, PLAYER } from '../core/constants.js';
import { clamp, vdistXZ, vlen } from '../core/math.js';
import { makeRng } from '../core/math.js';
import { createKeeperAI, updateKeeper, keeperControl } from './aiKeeper.js';
import { TACTICS, tacticOf, HUMAN_TEAM_PROFILE } from './bossProfiles.js';
import { laneOpenness } from '../core/matchPlay.js';
import { isUltReady, triggerUlt, ultForPlayer } from '../core/overdrive.js';

function keeperCfg(profile) {
  const p = profile || HUMAN_TEAM_PROFILE;
  const skill = clamp(p.skill ?? 0.5, 0, 1);
  return {
    reactionMin: (p.reactionMin ?? 0.13) + 0.05,
    reactionMax: (p.reactionMax ?? 0.18) + 0.07,
    reach: 1.25 + skill * 0.40,
    catchSpeed: 13 + skill * 5,
    speedMult: 1.05 + skill * 0.15,
  };
}

export function createFieldAI(opts = {}) {
  const profiles = opts.profiles || [HUMAN_TEAM_PROFILE, HUMAN_TEAM_PROFILE];
  const rng = makeRng(opts.seed ?? 1337);
  const keepers = [createKeeperAI(keeperCfg(profiles[0])), createKeeperAI(keeperCfg(profiles[1]))];
  const ctx = [
    { chaserId: -1, supportId: -1, carrierId: -1, weHave: false, tac: TACTICS.balanced, prof: HUMAN_TEAM_PROFILE, goalX: PITCH.halfX, ownX: -PITCH.halfX },
    { chaserId: -1, supportId: -1, carrierId: -1, weHave: false, tac: TACTICS.balanced, prof: HUMAN_TEAM_PROFILE, goalX: -PITCH.halfX, ownX: PITCH.halfX },
  ];
  const self = { profiles, keepers, ctx, rng, opts };

  self.reset = () => {
    keepers[0] = createKeeperAI(keeperCfg(profiles[0]));
    keepers[1] = createKeeperAI(keeperCfg(profiles[1]));
  };

  self.update = (state, dt) => {
    const ball = state.ball;
    for (let t = 0; t < 2; t++) {
      const prof = profiles[t] || HUMAN_TEAM_PROFILE;
      const tac = tacticOf(prof);
      const c = ctx[t];
      c.tac = tac; c.prof = prof;
      c.goalX = t === 0 ? PITCH.halfX : -PITCH.halfX;
      c.ownX = -c.goalX;

      const gk = state.players.find((p) => p.team === t && p.isGK);
      if (gk) { gk.gkSpeedMult = keepers[t].speedMult; updateKeeper(state, gk, keepers[t], dt); }

      const fields = state.players.filter((p) => p.team === t && !p.isGK);
      if (!fields.length) continue;
      for (const f of fields) if (f.aiTimer > 0) f.aiTimer = Math.max(0, f.aiTimer - dt);

      const pred = {
        x: clamp(ball.pos.x + ball.vel.x * 0.3, -PITCH.halfX + 0.6, PITCH.halfX - 0.6),
        z: clamp(ball.pos.z + ball.vel.z * 0.3, -PITCH.halfZ + 0.6, PITCH.halfZ - 0.6),
      };
      const last = ball.lastTouch;
      const ballSlow = Math.hypot(ball.vel.x, ball.vel.z) < 10;
      const weHave = !!(last && last.team === t && ballSlow);

      // a carrier must be CLOSE enough to actually dribble: with 2.7 m the AI thinks a player
      // 2.5 m away has the ball, runs off to the goal, loses it, comes back — a dead-ball loop
      let carrier = null, cbest = 1.7;
      for (const f of fields) {
        if (f.state === 'slide' || f.state === 'recover' || f.state === 'stun') continue;
        const d = vdistXZ(f.pos, ball.pos);
        if (d < cbest) { cbest = d; carrier = f; }
      }

      let chaser = carrier;
      if (!weHave || !carrier) {
        let bd = Infinity;
        for (const f of fields) {
          if (f.state === 'slide' || f.state === 'recover' || f.state === 'stun') continue;
          const d = vdistXZ(f.pos, pred);
          if (d < bd) { bd = d; chaser = f; }
        }
      }
      if (!chaser) chaser = fields[0];
      const support = fields.find((f) => f.id !== chaser.id) || fields[0];
      c.chaserId = chaser.id;
      c.supportId = support.id;
      c.weHave = !!weHave;
      c.carrierId = carrier ? carrier.id : -1;
      c.pred = pred;

      // boss AI fires its ultimate when the gauge is full and the moment is right
      if (t === 1 && isUltReady(state, t) && !(state.ult && state.ult.timeLeft > 0)) {
        const cand = weHave && carrier ? carrier : chaser;
        if (cand) {
          const type = ultForPlayer(cand);
          const distGoal = Math.abs(c.goalX - cand.pos.x);
          const near = nearestOpponent(state, cand, state.players).d;
          const good = (type === 'cannon' || type === 'finesse')
            ? (weHave && cand.id === carrier?.id && distGoal < 17)
            : type === 'phantom'
              ? (weHave && distGoal > 9)
              : (weHave && near < 4.5);
          if (good) triggerUlt(state, cand, type);
        }
      }
    }
    void dt;
  };

  self.control = (state, p) => {
    const c = ctx[p.team];
    if (p.isGK) return keeperControl(state, p, keepers[p.team]);
    if (p.id === c.chaserId) return chaserControl(self, state, p, c);
    return supportControl(self, state, p, c);
  };

  return self;
}

function dirTo(from, to) {
  const dx = to.x - from.x, dz = to.z - from.z;
  const l = Math.hypot(dx, dz);
  return l > 1e-6 ? { x: dx / l, z: dz / l } : { x: 0, z: 0 };
}

function nearestOpponent(state, p, list) {
  let best = null, bd = Infinity;
  for (const o of list || state.players) {
    if (o.team === p.team || o.isGK) continue;
    const d = vdistXZ(o.pos, p.pos);
    if (d < bd) { bd = d; best = o; }
  }
  return best ? { opp: best, d: bd } : { opp: null, d: Infinity };
}

function oppKeeper(state, team) {
  return state.players.find((p) => p.team !== team && p.isGK);
}

function pressureCount(state, p, radius) {
  let n = 0;
  for (const o of state.players) {
    if (o.team === p.team || o.isGK) continue;
    if (vdistXZ(o.pos, p.pos) < radius) n++;
  }
  return n;
}

function chaserControl(self, state, p, c) {
  const ball = state.ball;
  const tac = c.tac, prof = c.prof;
  const skill = clamp(prof.skill ?? 0.5, 0, 1);
  const rng = self.rng;
  const hasBall = c.weHave && c.carrierId === p.id;
  const dirGoal = Math.sign(c.goalX);

  if (hasBall) {
    const gk = oppKeeper(state, p.team);
    const farSide = gk && gk.pos.z > 0 ? -1 : 1;
    // curl shots bend ~0.3 m: aim inside the corner and spin the ball TOWARD it.
    // The Magnus bend depends on the travel direction, so the spin sign must follow dirGoal
    // (otherwise one team always curled its shots onto the post).
    const curl = p.style === 'tech' ? 0.55 : 0;
    const aimZ = farSide * (GOAL.halfWidth - 0.55 - (curl ? 0.5 : 0));
    const distGoal = Math.abs(c.goalX - p.pos.x);
    const base = { dir: { x: 0, z: 0 }, sprint: p.stamina > 26 && distGoal > 9, jockey: false, speedScale: 1 };
    const near = nearestOpponent(state, p, state.players);
    const pressed = near.d < 2.3;
    if (vdistXZ(p.pos, ball.pos) > 1.25) {
      // carrying means the ball is at our feet: go and collect it first
      return { ...base, dir: dirTo(p.pos, ball.pos), sprint: p.stamina > 15 && distGoal > 4 };
    }
    const mate = state.players.find((m) => m.id === c.supportId);
    const open = mate ? laneOpenness(state, p, mate) : 0;

    if (p.aiTimer <= 0 && Math.abs(p.pos.x - c.goalX) < 34) {
      // 1) shoot when in range and at a sensible angle
      const angleOk = Math.abs(p.pos.z) < 7.5 + skill * 1.5;
      if (distGoal < tac.shotDist + skill * 2.2 && angleOk && p.cooldown <= 0) {
        p.aiTimer = 1.6 - skill * 0.4;
        const charge = clamp(0.42 + distGoal / 46, 0.45, 0.82);
        const finesse = curl ? -curl * farSide * dirGoal : 0;
        return {
          ...base,
          dir: dirTo(p.pos, { x: c.goalX, z: aimZ }),
          intent: 'shoot', charge, finesse,
          kickDir: dirTo(p.pos, { x: c.goalX, z: aimZ }),
        };
      }
      // 2) knock-on to break away
      if (p.stamina > 45 && distGoal > 14 && !pressed && rng() < 0.22 * tac.sprintBias) {
        p.aiTimer = 1.4;
        return { ...base, dir: dirTo(p.pos, { x: c.goalX, z: aimZ }), intent: 'knockon', kickDir: dirTo(p.pos, { x: c.goalX, z: aimZ }) };
      }
      // 3) pass out of pressure or into a better spot
      if (mate && open > 0.5 && (pressed || (mate.pos.x - p.pos.x) * dirGoal > 3.5 || distGoal > 22)) {
        if (rng() < tac.passBias + skill * 0.2) {
          p.aiTimer = 0.7 + rng() * 0.4;
          const through = open > 0.72 && (mate.pos.x - p.pos.x) * dirGoal > 4 && rng() < 0.35 + skill * 0.35;
          return {
            ...base,
            dir: dirTo(p.pos, mate.pos),
            intent: through ? 'passThrough' : 'pass',
            kickDir: dirTo(p.pos, mate.pos),
          };
        }
      }
      // 4) finta when a defender stands in the way
      if (near.opp && near.d > 1.0 && near.d < 2.1 && p.stats.drb > 62 && rng() < 0.35 + skill * 0.4) {
        p.aiTimer = 1.6;
        return { ...base, dir: dirTo(p.pos, { x: c.goalX, z: aimZ }), intent: 'finta' };
      }
    }
    return { ...base, dir: dirTo(p.pos, { x: c.goalX - dirGoal * 2.0, z: aimZ * 0.55 }) };
  }

  // defending / chasing a loose ball
  const pred = c.pred || { x: ball.pos.x, z: ball.pos.z };
  const dPred = vdistXZ(p.pos, pred);
  const near = nearestOpponent(state, p, state.players);
  const out = {
    dir: dirTo(p.pos, pred),
    sprint: p.stamina > 18 && dPred > 3.2,
    jockey: false,
    speedScale: 1,
  };
  const dBall = vdistXZ(p.pos, ball.pos);

  // standing tackle when the ball is within reach (throttled by the AI timer)
  if (dBall < 1.32 && p.aiTimer <= 0 && p.tackleCooldown <= 0 && p.cooldown <= 0 && ball.lastTouch && ball.lastTouch.team !== p.team) {
    p.aiTimer = 0.5;
    out.intent = 'tackle';
    out.kickDir = dirTo(p.pos, ball.pos);
    out.jockey = false;
    return out;
  }
  // slide tackle: only from the front/side (never from behind => no cheap fouls)
  if (near.opp && dBall < 3.0 && dBall > 1.35 && p.aiTimer <= 0 && p.tackleCooldown <= 0 && (p.state === 'idle' || p.state === 'run') && p.state !== 'slide') {
    const opp = near.opp;
    const oppToP = dirTo(opp.pos, p.pos);
    const facing = opp.facing || { x: 1, z: 0 };
    const inFront = oppToP.x * facing.x + oppToP.z * facing.z;
    const want = tac.slideBias * (0.35 + (prof.aggression ?? 0.5) * 0.8);
    if (inFront > 0.15 && rng() < want * 0.05) {
      p.aiTimer = 1.1;
      out.intent = 'slide';
      out.kickDir = dirTo(p.pos, ball.pos);
      return out;
    }
    // jockey between the ball and our goal
    const goalSideOk = (p.pos.x - c.ownX) * Math.sign(c.ownX) < 0;
    const danger = (ball.pos.x - c.ownX) * Math.sign(c.ownX) > 0;
    if (danger && goalSideOk && dBall < 6) {
      out.jockey = true;
      out.dir = dirTo(p.pos, { x: (ball.pos.x + c.ownX) / 2, z: ball.pos.z * 0.5 });
      out.sprint = false;
      return out;
    }
  }
  // hold the defensive line if the ball is far away and we are not the closest
  const lineX = c.ownX + Math.sign(c.goalX) * PITCH.halfX * 2 * tac.lineHeight * 0.45;
  if (vdistXZ(p.pos, ball.pos) > 12 && c.carrierId < 0) {
    out.dir = dirTo(p.pos, { x: lineX, z: clamp(ball.pos.z * 0.6, -PITCH.halfZ + 2, PITCH.halfZ - 2) });
    out.sprint = false;
  }
  return out;
}

function supportControl(self, state, p, c) {
  const ball = state.ball;
  const tac = c.tac;
  const dirGoal = Math.sign(c.goalX);
  const out = { dir: { x: 0, z: 0 }, sprint: false, jockey: false, speedScale: 1 };

  if (c.weHave || vdistXZ(p.pos, ball.pos) < 14) {
    // attacking run: opposite flank, ahead of the ball, never into the goal mouth
    const side = p.pos.z > 0.2 ? -1 : 1;
    const tx = clamp(ball.pos.x + dirGoal * (4.5 + tac.supportZ * 0.8), -PITCH.halfX + 2.5, PITCH.halfX - 2.5);
    const tz = side * clamp(tac.supportZ + Math.abs(ball.pos.z) * 0.35, 2.0, PITCH.halfZ - 2.0);
    const target = { x: tx, z: tz };
    const d = vdistXZ(p.pos, target);
    out.dir = dirTo(p.pos, target);
    out.sprint = p.stamina > 30 && d > 4.5;
    return out;
  }

  // defensive shape: mark the most dangerous opponent (not the carrier), goal-side
  const opps = state.players.filter((o) => o.team !== p.team && !o.isGK);
  let mark = null, worst = -Infinity;
  for (const o of opps) {
    const threat = (o.pos.x - c.ownX) * dirGoal * -1 + (o.pos.z * dirGoal * 0.2);
    if (threat > worst) { worst = threat; mark = o; }
  }
  const lineX = c.ownX + dirGoal * PITCH.halfX * 2 * tac.lineHeight * 0.42;
  if (mark) {
    const target = {
      x: clamp(mark.pos.x - dirGoal * 1.7, -PITCH.halfX + 2, PITCH.halfX - 2),
      z: clamp(mark.pos.z * 0.85 + (ball.pos.z - mark.pos.z) * 0.15, -PITCH.halfZ + 1.5, PITCH.halfZ - 1.5),
    };
    // do not drop deeper than the line
    if ((target.x - c.ownX) * dirGoal < Math.abs(lineX - c.ownX) * 0.6 && Math.abs(ball.pos.x - c.ownX) > PITCH.halfX) {
      target.x = lineX;
    }
    const d = vdistXZ(p.pos, target);
    out.dir = dirTo(p.pos, target);
    out.sprint = p.stamina > 25 && d > 5.5;
    if (vdistXZ(p.pos, mark.pos) < 1.7) out.jockey = true;
    return out;
  }
  out.dir = dirTo(p.pos, { x: lineX, z: ball.pos.z * 0.5 });
  return out;
}

export { PLAYER, vlen };
