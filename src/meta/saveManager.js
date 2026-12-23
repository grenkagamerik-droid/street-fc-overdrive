// STREET FC: OVERDRIVE — Save manager: IndexedDB -> localStorage -> memory.
// Uses only typeof guards so the module can be imported in Node without DOM.
import { createQuests } from './progression.js';
import { defaultGachaState } from './gachaBoxes.js';
import {
  base64UrlEncode,
  base64UrlDecode,
  utf8Encode,
  utf8Decode,
  checksumBytes,
} from './ghostPvp.js';

const DB_NAME = 'sfc-overdrive';
const DB_VERSION = 1;
const STORE = 'save';
const RECORD_KEY = 'profile';
const LS_KEY = 'sfc-overdrive:profile';
const EXPORT_PREFIX = 'SFC-SAVE1.';

let memorySave = null;

function clone(value) {
  if (value === null || value === undefined) return null;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch (e) {
    return null;
  }
}

function hasIDB() {
  return typeof indexedDB !== 'undefined' && indexedDB !== null && typeof indexedDB.open === 'function';
}

function hasLS() {
  try {
    return typeof window !== 'undefined' && typeof localStorage !== 'undefined' && localStorage !== null;
  } catch (e) {
    return false;
  }
}

function idbOpen() {
  return new Promise((resolve, reject) => {
    let req;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (e) {
      reject(e);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

async function idbGet() {
  const db = await idbOpen();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(RECORD_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB get failed'));
    });
  } finally {
    db.close();
  }
}

async function idbSet(value) {
  const db = await idbOpen();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB put failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB put aborted'));
    });
  } finally {
    db.close();
  }
}

async function idbDelete() {
  const db = await idbOpen();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB delete failed'));
    });
  } finally {
    db.close();
  }
}

async function storageGet() {
  if (hasIDB()) {
    try {
      const val = await idbGet();
      if (val !== undefined && val !== null) return clone(val);
    } catch (e) { /* fall through to localStorage / memory */ }
  }
  if (hasLS()) {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (e) { /* fall through to memory */ }
  }
  return memorySave ? clone(memorySave) : null;
}

async function storageSet(profile) {
  const copy = clone(profile);
  memorySave = copy;
  if (hasIDB()) {
    try {
      await idbSet(clone(profile));
    } catch (e) { /* keep memory/localStorage copy */ }
  }
  if (hasLS()) {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(profile));
    } catch (e) { /* quota / private mode: memory still holds it */ }
  }
}

async function storageDelete() {
  memorySave = null;
  if (hasIDB()) {
    try {
      await idbDelete();
    } catch (e) { /* ignore */ }
  }
  if (hasLS()) {
    try {
      localStorage.removeItem(LS_KEY);
    } catch (e) { /* ignore */ }
  }
}

export function createSaveProfile() {
  return {
    version: 1,
    createdAt: Date.now(),
    coins: 5000,
    crystals: 100,
    owned: [
      { playerId: 'b1', level: 1, xp: 0, shards: 0, count: 1 },
      { playerId: 'b2', level: 1, xp: 0, shards: 0, count: 1 },
      { playerId: 'b4', level: 1, xp: 0, shards: 0, count: 1 },
    ],
    squad: { gk: 'b1', df: 'b2', fw: 'b4', bench: [] },
    gachaState: defaultGachaState(),
    quests: createQuests(),
    division: {
      index: 0,
      matchesPlayed: 0,
      wins: 0,
      bossDefeated: false,
      cleared: [],
    },
    stats: { matchesPlayed: 0, wins: 0, goals: 0, boxesOpened: 0 },
    settings: {
      graphics: 'ultra',
      bloom: true,
      vibration: true,
      leftHanded: false,
      hudLayout: {},
      stickSize: 1,
    },
    glbWorkshop: {},
  };
}

/** Load saved profile, or null if nothing is stored. */
export async function loadSave() {
  const data = await storageGet();
  if (!data || typeof data !== 'object') return null;
  return data;
}

/** Persist profile to IndexedDB (with localStorage / memory fallback). Resolves true on success. */
export async function saveProfile(profile) {
  if (!profile || typeof profile !== 'object') return false;
  await storageSet(profile);
  return true;
}

/** Serialize a profile into a portable string. */
export function exportSave(profile) {
  const src = profile && typeof profile === 'object' ? profile : createSaveProfile();
  const payload = JSON.stringify({ v: 1, profile: src });
  const bytes = utf8Encode(payload);
  const b64 = base64UrlEncode(bytes);
  const sum = checksumBytes(bytes).toString(36);
  return `${EXPORT_PREFIX}${b64}.${sum}`;
}

/** Parse an exported save string. Never throws. */
export function importSave(str) {
  if (typeof str !== 'string') return { ok: false, profile: null, error: 'Сейв должен быть строкой' };
  const trimmed = str.trim();
  if (!trimmed.startsWith(EXPORT_PREFIX)) return { ok: false, profile: null, error: 'Неверный формат сейва' };
  const body = trimmed.slice(EXPORT_PREFIX.length);
  const dot = body.lastIndexOf('.');
  if (dot <= 0 || dot >= body.length - 1) return { ok: false, profile: null, error: 'Отсутствует контрольная сумма' };
  const b64 = body.slice(0, dot);
  const sumStr = body.slice(dot + 1);
  if (!/^[0-9a-z]+$/.test(sumStr)) return { ok: false, profile: null, error: 'Контрольная сумма повреждена' };
  const expected = parseInt(sumStr, 36);
  if (!Number.isFinite(expected)) return { ok: false, profile: null, error: 'Контрольная сумма повреждена' };

  const bytes = base64UrlDecode(b64);
  if (!bytes) return { ok: false, profile: null, error: 'Некорректный base64url' };
  if (checksumBytes(bytes) !== expected) return { ok: false, profile: null, error: 'Контрольная сумма не совпадает' };

  let parsed;
  try {
    parsed = JSON.parse(utf8Decode(bytes));
  } catch (e) {
    return { ok: false, profile: null, error: 'Повреждённые данные сейва' };
  }
  if (!parsed || typeof parsed !== 'object' || !parsed.profile || typeof parsed.profile !== 'object') {
    return { ok: false, profile: null, error: 'В сейве нет профиля' };
  }
  return { ok: true, profile: parsed.profile, error: null };
}

/** Wipe saved progress and return a fresh default profile. */
export async function resetProgress() {
  const fresh = createSaveProfile();
  await storageDelete();
  await storageSet(fresh);
  return clone(fresh);
}
