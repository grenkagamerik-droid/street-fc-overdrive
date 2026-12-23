// STREET FC: OVERDRIVE — Core constants (pure module, no three/window/DOM).

export const FIXED_DT = 1 / 120;
export const MAX_FRAME_DT = 0.05;

// ---- Pitch geometry. X = length axis (goals at x = +-HALF_X), Z = width, Y = up ----
export const PITCH = Object.freeze({
  halfX: 18,
  halfZ: 11,
  centerX: 0,
  centerZ: 0,
});

export const GOAL = Object.freeze({
  halfWidth: 2.5,
  height: 2.0,
  depth: 1.6,
  postRadius: 0.08,
  wallRestitution: 0.78,
});

export const BALL = Object.freeze({
  R: 0.22,
  mass: 0.43,
  kDrag: 0.0032,
  kMagnus: 0.0045,
  spinDecay: 0.55,
  maxSpeed: 40, // m/s hard cap
});

export const PHYS = Object.freeze({
  gravity: -19.6,
  // impact/rolling friction coefficient used in the tangential impulse model
  groundMu: 0.45,
  rollingFriction: 0.6,
  sleepVy: 0.65,
  sleepVySpeed: 0.9,
});

// ---- 5 arena surface presets. All are multiplicative modifiers of the base physics. ----
export const ARENAS = Object.freeze([
  {
    id: 'asphalt',
    name: 'Дворовая клетка',
    surface: 'Асфальт',
    friction: 0.92,
    bounce: 0.78,
    spin: 0.85,
    wallRest: 0.78,
    wallBoost: 1.0,
    magnus: 1.0,
    slideBoost: 1.0,
    wind: { x: 0, y: 0, z: 0, minY: 99 },
    palette: { ground: 0x3c3f46, wall: 0x1b1e24, accent: 0xffd24a, fog: 0x14171c },
  },
  {
    id: 'rooftop',
    name: 'Крыша парковки',
    surface: 'Бетон + ветер',
    friction: 0.94,
    bounce: 0.82,
    spin: 0.92,
    wallRest: 0.78,
    wallBoost: 1.0,
    magnus: 1.0,
    slideBoost: 1.0,
    wind: { x: 1.6, y: 0, z: -0.9, minY: 1.2 },
    palette: { ground: 0x4a4d55, wall: 0x23262d, accent: 0xff8a3d, fog: 0x1c2028 },
  },
  {
    id: 'port',
    name: 'Ночной порт',
    surface: 'Мокрый бетон',
    friction: 0.97,
    bounce: 0.7,
    spin: 0.9,
    wallRest: 0.78,
    wallBoost: 1.0,
    magnus: 1.0,
    slideBoost: 1.3,
    wind: { x: 0, y: 0, z: 0, minY: 99 },
    palette: { ground: 0x2b3138, wall: 0x171b21, accent: 0x49c8ff, fog: 0x0e1318 },
  },
  {
    id: 'neon',
    name: 'Неон-Сити',
    surface: 'Кибер-покрытие',
    friction: 0.9,
    bounce: 0.8,
    spin: 1.0,
    wallRest: 0.88,
    wallBoost: 1.1,
    magnus: 1.05,
    slideBoost: 1.0,
    wind: { x: 0, y: 0, z: 0, minY: 99 },
    palette: { ground: 0x181a2e, wall: 0x0d0f1e, accent: 0xc04bff, fog: 0x080a16 },
  },
  {
    id: 'champions',
    name: 'Стадион Чемпионов',
    surface: 'Газон',
    friction: 0.88,
    bounce: 0.68,
    spin: 1.0,
    wallRest: 0.78,
    wallBoost: 1.0,
    magnus: 1.15,
    slideBoost: 1.0,
    wind: { x: 0, y: 0, z: 0, minY: 99 },
    palette: { ground: 0x1f6b34, wall: 0x101418, accent: 0x4dff88, fog: 0x0c1611 },
  },
]);

export function getArena(idOrIndex) {
  if (typeof idOrIndex === 'number') return ARENAS[clampIdx(idOrIndex)];
  const found = ARENAS.find((a) => a.id === idOrIndex);
  return found || ARENAS[0];
}
function clampIdx(i) {
  return Math.max(0, Math.min(ARENAS.length - 1, i | 0));
}

// ---- Player defaults ----
export const PLAYER = Object.freeze({
  radius: 0.46,
  kickRadius: 0.95,
  leadDistWalk: 0.65,
  leadDistSprint: 1.25,
  touchPredictTime: 0.18,
  strideLength: 1.35,
  baseSpeed: 6.2,
  sprintMult: 1.34,
  accel: 18,
  decel: 26,
  cutAngle: (105 * Math.PI) / 180,
  cutSpeedFrac: 0.65,
  cutBrakeTime: 0.16,
  staminaMax: 100,
  staminaSprintDrain: 9,
  staminaRegen: 6,
  knockOnDist: 3.0,
  knockOnBoost: 0.18,
  knockOnTime: 0.65,
  knockOnStamina: 22,
  jockeySpeedMult: 1.02,
  jockeyDist: 1.55,
  jockeyLungeRadius: 1.1,
  standingTackleRange: 1.3,
  standingTackleCooldown: 0.28,
  slideRange: 3.1,
  slideRecovery: 0.68,
  foulAngle: (110 * Math.PI) / 180,
  holdThresholdMs: 200,
  fakeShotWindowMs: 180,
  inputBufferMs: 220,
});

export const MATCH = Object.freeze({
  durationSeconds: 180, // 3 min street match (league default)
  blitzSeconds: 60,
  blitzGoals: 2,
  kickoffFreeze: 1.2,
  goalCelebration: 2.6,
  playersPerTeam: 3,
  formation: [
    // [role, depth fraction from own goal along X, lateral offset]
    { role: 'GK', x: -0.93, z: 0.0 },
    { role: 'DF', x: -0.42, z: 0.0 },
    { role: 'FW', x: 0.12, z: 0.0 },
  ],
});

export const OVERDRIVE = Object.freeze({
  max: 100,
  perFinesse: 8,
  perThroughPass: 10,
  perTackle: 12,
  perWallPass: 12,
  perShotOnTarget: 6,
  perFoul: 10,
  perPanna: 28,
  ultDurations: { phantom: 2.2, wall: 4.0, finesse: 1.5, cannon: 1.5 },
  ultMagnusMult: 2.6,
  ultCannonSpeed: 35.5, // m/s ~ 128 km/h
  ultPhantomSpeedMult: 1.32,
  ultWallRadiusMult: 1.35,
});

export const ULTS = Object.freeze({
  finesse: { id: 'finesse', name: 'Сухой лист', style: 'tech' },
  cannon: { id: 'cannon', name: 'Пушка', style: 'power' },
  phantom: { id: 'phantom', name: 'Фантом', style: 'speed' },
  wall: { id: 'wall', name: 'Стена', style: 'defense' },
});

export const STYLES = Object.freeze(['tech', 'power', 'speed']);
export const DISTRICTS = Object.freeze(['port', 'center', 'industrial', 'neon']);

export const WALL_PASS = Object.freeze({
  windowSeconds: 1.6,
  goalBonus: 1.5,
});

export const PANNA = Object.freeze({
  minDist: 1.0,
  maxDist: 2.1,
  slowmoTime: 0.22,
  slowmoScale: 0.35,
  stun: 0.65,
});

export const REPLAY = Object.freeze({
  seconds: 3.8,
  hz: 30,
  slowmoScale: 0.45,
});

export const STATS = Object.freeze({
  PAC: 'pac', // speed
  SHO: 'sho', // shooting
  DRB: 'drb', // dribbling / first touch
  DEF: 'def', // defending / keeper
  OVR: 'ovr',
});

export function statToSpeed(stats) {
  // 60 pace -> ~6.2 m/s, 99 pace -> ~8.1 m/s
  return PLAYER.baseSpeed * (0.82 + (stats.pac / 100) * 0.5);
}

export function statToShotSpeed(stats) {
  // 60 sho -> 22 m/s, 99 sho -> 31 m/s
  return 13 + stats.sho * 0.18;
}
