// STREET FC: OVERDRIVE — Ghost PvP squad codec (pure JS, no Buffer/btoa).
// Format: SFC-<base64url(utf8(json))>.<base36 checksum>

export const GHOST_PREFIX = 'SFC-';
export const GHOST_VERSION = 1;
const TACTICS = ['press', 'balanced', 'counter'];
const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Encode a JS string to UTF-8 bytes. Handles surrogate pairs. */
export function utf8Encode(str) {
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i++;
      }
    }
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return bytes;
}

export function utf8Decode(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i++];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if ((b0 & 0xe0) === 0xc0) {
      const b1 = bytes[i++];
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
    } else if ((b0 & 0xf0) === 0xe0) {
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
    } else if ((b0 & 0xf8) === 0xf0) {
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      let cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      cp -= 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    } else {
      out += '\uFFFD';
    }
  }
  return out;
}

export function base64UrlEncode(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += B64_ALPHABET[(triple >> 18) & 63];
    out += B64_ALPHABET[(triple >> 12) & 63];
    if (i + 1 < bytes.length) out += B64_ALPHABET[(triple >> 6) & 63];
    if (i + 2 < bytes.length) out += B64_ALPHABET[triple & 63];
  }
  return out;
}

export function base64UrlDecode(str) {
  if (typeof str !== 'string') return null;
  const clean = str.replace(/=+$/g, '');
  if (!/^[A-Za-z0-9_-]*$/.test(clean)) return null;
  if (clean.length % 4 === 1) return null;
  const bytes = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < clean.length; i++) {
    const idx = B64_ALPHABET.indexOf(clean[i]);
    if (idx < 0) return null;
    buffer = (buffer << 6) | idx;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return bytes;
}

export function checksumBytes(bytes) {
  let sum = 0;
  for (let i = 0; i < bytes.length; i++) {
    sum = (sum + bytes[i] * (i + 1)) % 65521;
  }
  return sum;
}

function normalizeSquad(squad) {
  if (!Array.isArray(squad)) return [];
  return squad
    .filter((e) => e && typeof e === 'object' && typeof e.playerId === 'string')
    .map((e) => ({
      playerId: e.playerId,
      level: Math.max(1, Math.floor(Number(e.level) || 1)),
      shards: Math.max(0, Math.floor(Number(e.shards) || 0)),
    }));
}

/**
 * Encode squad + tactic + name into a short 'SFC-...' string.
 * @param {{squad:Array, tactic:string, name:string}} data
 * @returns {string}
 */
export function encodeGhost(data) {
  const src = data && typeof data === 'object' ? data : {};
  const tactic = TACTICS.includes(src.tactic) ? src.tactic : 'balanced';
  const name = typeof src.name === 'string' && src.name.length > 0 ? src.name.slice(0, 40) : 'Безымянный';
  const squad = normalizeSquad(src.squad).slice(0, 5);

  const payload = {
    v: GHOST_VERSION,
    n: name,
    t: tactic,
    s: squad.map((e) => [e.playerId, e.level, e.shards]),
  };
  const bytes = utf8Encode(JSON.stringify(payload));
  const b64 = base64UrlEncode(bytes);
  const sum = checksumBytes(bytes).toString(36);
  return `${GHOST_PREFIX}${b64}.${sum}`;
}

function fail(error) {
  return { ok: false, data: null, error };
}

/**
 * Decode 'SFC-...' string. Never throws.
 * @param {string} str
 * @returns {{ok:boolean, data:object|null, error:string|null}}
 */
export function decodeGhost(str) {
  if (typeof str !== 'string') return fail('Код должен быть строкой');
  const trimmed = str.trim();
  if (!trimmed.startsWith(GHOST_PREFIX)) return fail('Неверный префикс кода');
  const body = trimmed.slice(GHOST_PREFIX.length);
  const dot = body.lastIndexOf('.');
  if (dot <= 0 || dot >= body.length - 1) return fail('Отсутствует контрольная сумма');
  const b64 = body.slice(0, dot);
  const sumStr = body.slice(dot + 1);
  if (!/^[0-9a-z]+$/.test(sumStr)) return fail('Контрольная сумма повреждена');
  const expected = parseInt(sumStr, 36);
  if (!Number.isFinite(expected)) return fail('Контрольная сумма повреждена');

  const bytes = base64UrlDecode(b64);
  if (!bytes) return fail('Некорректный base64url');
  if (checksumBytes(bytes) !== expected) return fail('Контрольная сумма не совпадает');

  let payload;
  try {
    const json = utf8Decode(bytes);
    payload = JSON.parse(json);
  } catch (e) {
    return fail('Повреждённые данные состава');
  }
  if (!payload || typeof payload !== 'object') return fail('Повреждённые данные состава');
  if (payload.v !== GHOST_VERSION) return fail('Неподдерживаемая версия кода');
  if (!Array.isArray(payload.s)) return fail('В коде нет состава');

  const squad = [];
  for (const row of payload.s) {
    if (!Array.isArray(row) || typeof row[0] !== 'string') return fail('Некорректная запись состава');
    squad.push({
      playerId: row[0],
      level: Math.max(1, Math.floor(Number(row[1]) || 1)),
      shards: Math.max(0, Math.floor(Number(row[2]) || 0)),
    });
  }
  const tactic = TACTICS.includes(payload.t) ? payload.t : 'balanced';
  const name = typeof payload.n === 'string' ? payload.n : 'Безымянный';

  return {
    ok: true,
    data: { version: payload.v, name, tactic, squad },
    error: null,
  };
}
