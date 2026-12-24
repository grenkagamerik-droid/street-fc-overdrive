// Soak: full AI-vs-AI matches must never freeze (dead ball at somebody's feet used to
// stall the whole match because a standing player never takes a step).
import assert from 'node:assert/strict';
import { test } from './harness.mjs';
import { createMatch, stepMatch, drainEvents } from '../src/core/matchEngine.js';
import { createFieldAI } from '../src/ai/aiField.js';
import { HUMAN_TEAM_PROFILE, getBossProfile } from '../src/ai/bossProfiles.js';

const dt = 1 / 60;

test('AI vs AI matches never stall on a dead ball', () => {
  for (let k = 0; k < 2; k++) {
    const boss = getBossProfile(k);
    const m = createMatch({
      duration: 150,
      arena: 'asphalt',
      ai: createFieldAI({ profiles: [HUMAN_TEAM_PROFILE, boss], seed: 100 + k }),
    });
    let still = 0, maxStill = 0, goals = 0;
    for (let i = 0; i < 150 * 60 + 900 && !m.ended; i++) {
      stepMatch(m, dt, {});
      for (const e of drainEvents(m)) if (e.type === 'goal') goals++;
      if (m.phase === 'play' && Math.hypot(m.ball.vel.x, m.ball.vel.z) < 0.2) {
        still += dt;
        if (still > maxStill) maxStill = still;
      } else still = 0;
    }
    assert.ok(maxStill < 4, `match ${k} froze: ball still for ${maxStill.toFixed(1)}s`);
    assert.ok(goals >= 2, `match ${k} produced only ${goals} goals`);
  }
});
