// STREET FC: OVERDRIVE — menu screens: home, league, modes, settings, howto.
// Pure DOM module (no three); all listeners are delegated on the screen root.
import { getPlayerById, getPlayerOvr, getRosterByRole, overallOf } from '../meta/rosterData.js';
import { exportSave, importSave, resetProgress } from '../meta/saveManager.js';
import { encodeGhost, decodeGhost } from '../meta/ghostPvp.js';
import { BOSS_PROFILES, TACTICS, getBossProfile, difficultyProfile } from '../ai/bossProfiles.js';
import { ARENAS } from '../core/constants.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const RARITY_ORDER = ['bronze', 'silver', 'gold', 'elite', 'icon'];
const ROLES = ['GK', 'DF', 'FW'];
const SCREENS = new Set(['home', 'league', 'modes', 'settings', 'howto']);
const GFX = [['ultra', 'Ультра'], ['standard', 'Стандарт'], ['eco', 'Эко']];
const TOGGLES = [
  ['bloom', 'Bloom', 'Свечение, блики и шлейфы'], ['vibration', 'Вибрация', 'Отклик при ударах и голах'],
  ['leftHanded', 'Режим «Левша»', 'Зеркально меняет стик и кнопки'],
];
const CHALLENGES = [
  { key: 'nine', title: 'Девятка', arena: 0, duration: 45, desc: '5 мишеней в углах: бей точно в девятки, пока идёт время.' },
  { key: 'slalom', title: 'Слалом', arena: 1, duration: 30, desc: '2 защитника и вратарь: успей забить гол за 15 секунд.' },
  { key: 'bully', title: 'Буллит 1v1', arena: 4, duration: 60, desc: '5 выходов один на один против вратаря.' },
];
const HOWTO = [
  ['СТИК', 'Движение и направление удара/паса. Стик слева, в режиме «Левша» — справа. Отпусти стик — игрок затормозит.'], ['ПАС', 'Короткий тап — низовой пас в ноги. Зажатие — пас «в разрез» на ход, при защитнике на линии — с перекидкой.'],
  ['УДАР', 'Зажми — растёт шкала силы: зелёная зона 40–75% — идеальный удар. Свайп вверх/вниз по кнопке — подкрутка (на ПК Q/E).'], ['ОТБОР', 'Тап — выпад стоя и быстрый возврат. Зажатие — подкат: дальше, но риск фола сзади и долгое восстановление.'],
  ['РЫВОК', 'Зажатие — спринт (тратит стамину). Двойной тап — проброс мяча на 3 м и ускорение.'], ['ФИНТ', 'Резкий обманный шаг в сторону стика. На дистанции 1–2 м — панна: защитник в стане, +Овердрайв.'],
  ['СМЕНА', 'Переключить игрока. Серый маркер ▽ показывает, на кого переключишься.'], ['УЛЬТА', 'Только при 100% Овердрайва: «Сухой лист», «Пушка», «Фантом» или «Стена» — по стилю игрока.'],
  ['КАМЕРА', 'Кнопка КАМЕРА в HUD переключает ракурсы: ТВ ПРО, динамическая, с игры.'], ['ПАУЗА', 'Кнопка II в HUD — пауза, смена камеры и выход в меню.'],
];
const STYLE = `
.ms-ovr{font-size:44px;font-weight:900;line-height:.95;background:linear-gradient(180deg,#fff,var(--accent));-webkit-background-clip:text;background-clip:text;color:transparent} .ms-num{font-size:22px;font-weight:900;color:var(--accent)}
.scr-head{flex-wrap:wrap} .scr-head .scr-title{flex:1 1 140px;min-width:0}
button.menu-tile,button.list-item,button.tgl{appearance:none;font-family:inherit;color:var(--txt);cursor:pointer}
button.menu-tile{width:100%}
.menu-tile.full{grid-column:1 / -1;min-height:62px}
button.ms-pick{width:100%;text-align:left;min-height:64px;font-size:14px;gap:8px;align-items:flex-start}
.ms-pick .li-name,.list-item.locked .li-name{white-space:normal;overflow:visible;text-overflow:clip;line-height:1.25;font-size:14px}
.ms-pick .li-sub,.list-item.locked .li-sub{white-space:normal;line-height:1.35;font-size:11px}
.ms-pick .badge,.ms-pick .ms-lock{flex:0 0 auto;white-space:nowrap} .ms-pick .badge{margin-top:3px} .ms-pick .ms-ico{margin-top:2px} .list-item.locked .ms-ico{background:rgba(140,155,180,.12);border-color:var(--line);color:#9fb0c9}
button.ms-pick:active{transform:scale(.99);filter:brightness(1.12)}
.list-item.locked{opacity:.8;pointer-events:none}
.ms-ico{flex:0 0 34px;width:34px;height:34px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:rgba(110,231,255,.12);border:1px solid rgba(110,231,255,.3);color:var(--accent);font-weight:900;font-size:14px}
.ms-ico.ok{background:rgba(52,211,153,.14);border-color:rgba(52,211,153,.45);color:var(--green)} .ms-lock{font-size:10px;font-weight:900;letter-spacing:.08em;color:#9fb0c9}
.tgl{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-height:56px;padding:10px 14px;border-radius:14px;background:var(--panel);border:1px solid var(--line);text-align:left}
.tgl:active{transform:scale(.99)} .tgl .sw{position:relative;flex:0 0 48px;width:48px;height:28px;border-radius:999px;background:rgba(140,180,255,.2);transition:background .15s}
.tgl .sw::after{content:'';position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:#e9f1ff;transition:transform .15s}
.tgl.on .sw{background:linear-gradient(135deg,var(--accent),var(--accent2))}
.tgl.on .sw::after{transform:translateX(20px);background:#fff} .ms-ta{display:block;width:100%;min-height:92px;padding:11px;border-radius:13px;border:1px solid var(--line);background:rgba(7,10,17,.85);color:var(--txt);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:1.4;word-break:break-all;resize:none} .ms-gfx{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.ms-ta:focus{outline:none;border-color:rgba(110,231,255,.55);box-shadow:0 0 0 2px rgba(110,231,255,.18)} .ms-range{width:100%;height:44px;margin:4px 0 0;accent-color:var(--accent);background:transparent} .key{flex:0 0 78px;display:inline-flex;align-items:center;justify-content:center;min-height:40px;padding:5px 8px;border-radius:10px;background:rgba(110,231,255,.12);border:1px solid rgba(110,231,255,.32);color:var(--accent);font-size:11px;font-weight:900;letter-spacing:.05em;text-align:center}
.list-item.ht-item{align-items:flex-start} .list-item.ht-item .li-sub{color:var(--txt);opacity:.86;font-size:12px;line-height:1.45;margin-top:2px}
`;

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmt(n) {
  return String(Math.max(0, Math.floor(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** Roster entry in the same shape buildAwayRoster() returns (level adds a small stat boost). */
function ghostEntry(src, boost = 0) {
  if (!src) return null;
  const up = (v) => Math.min(99, (Number(v) || 0) + boost);
  const stats = { pac: up(src.stats.pac), sho: up(src.stats.sho), drb: up(src.stats.drb), def: up(src.stats.def) };
  return {
    name: src.name, role: src.role, style: src.style, district: src.district, stats: { ...stats, ovr: overallOf(stats) },
    look: src.look || {}, rarityIdx: Math.max(0, RARITY_ORDER.indexOf(src.rarity)), ult: src.ult || null,
  };
}
function buildGhostRoster(rows) {
  const pool = (Array.isArray(rows) ? rows : []).map((row) => {
    const src = getPlayerById(row && row.playerId);
    const lvl = Math.max(1, Math.min(20, Math.floor(Number(row && row.level) || 1)));
    return ghostEntry(src, Math.floor((lvl - 1) * 0.45));
  }).filter(Boolean);
  return ROLES.map((role) => pool.find((p) => p.role === role) || ghostEntry(getRosterByRole(role)[0])).filter(Boolean);
}

export function createMenuScreen(app, root) {
  let screen = 'home', selected = 0, mounted = false;
  const profile = () => (app.profile && typeof app.profile === 'object' ? app.profile : {});
  const sfx = (name) => { try { if (app.sfx && typeof app.sfx.play === 'function') app.sfx.play(name); } catch (e) { /* звук опционален */ } };
  const toast = (text) => { try { if (typeof app.toast === 'function') app.toast(text); } catch (e) { /* тост опционален */ } };
  const save = () => { try { const r = typeof app.save === 'function' ? app.save() : null; if (r && typeof r.catch === 'function') r.catch(() => {}); } catch (e) { /* копия в памяти */ } };

  function settingsOf() {
    const raw = app.settings;
    let s = typeof raw === 'function' ? raw() : raw;
    if (!s || typeof s !== 'object') { const p = profile(); s = p.settings || (p.settings = { graphics: 'standard', bloom: true, vibration: true, leftHanded: false, hudLayout: {}, stickSize: 1 }); }
    return s;
  }
  function divisionState() {
    const d = profile().division || {};
    return { idx: clamp(Number(d.index) | 0, 0, BOSS_PROFILES.length - 1), cleared: Array.isArray(d.cleared) ? d.cleared : [] };
  }
  function squadInfo() {
    const sq = profile().squad || {};
    const ovrs = [sq.gk, sq.df, sq.fw].filter((id) => id && getPlayerById(id)).map((id) => getPlayerOvr(id));
    return { ovr: ovrs.length ? Math.round(ovrs.reduce((a, b) => a + b, 0) / ovrs.length) : 0, count: ovrs.length };
  }
  async function copyText(text, ta) {
    try { if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') { await navigator.clipboard.writeText(text); return true; } } catch (e) { /* резервный способ */ }
    try { if (ta) { ta.focus(); ta.select(); return typeof document !== 'undefined' && !!document.execCommand && document.execCommand('copy'); } } catch (e) { /* буфер недоступен */ }
    return false;
  }
  function applyAndSave() { try { if (typeof app.applySettings === 'function') app.applySettings(); } catch (e) { /* */ } save(); }
  function applyProfile(p) {
    if (!p || typeof p !== 'object') return;
    if (typeof app.replaceProfile === 'function') app.replaceProfile(p); else app.profile = p;
    try { if (typeof app.applySettings === 'function') app.applySettings(); } catch (e) { /* */ }
  }

  // ------------------------------------------------------------------ screens
  function homeHtml() {
    const p = profile(), d = divisionState(), sq = squadInfo(), st = p.stats || {};
    const boss = getBossProfile(d.idx), arena = ARENAS[d.idx] || ARENAS[0];
    const cleared = d.cleared.filter((i) => i >= 0 && i < BOSS_PROFILES.length).length;
    const pct = Math.round((cleared / BOSS_PROFILES.length) * 100);
    const tac = TACTICS[boss.tactic] ? TACTICS[boss.tactic].name : boss.tactic;
    return `
    <div class="scr-wrap">
      <div class="topbar"><div class="logo">STREET FC <span>OVERDRIVE</span></div>
        <div class="row" style="gap:6px"><span class="pill coins">МОНЕТЫ ${fmt(p.coins)}</span><span class="pill crystals">КРИСТАЛЛЫ ${fmt(p.crystals)}</span></div></div>
      <div class="hero">
        <div class="row between"><span class="badge">СЕЗОН 1 · УЛИЧНАЯ ЛИГА</span><span class="pill">ДИВИЗИОН ${d.idx + 1}/${BOSS_PROFILES.length}</span></div>
        <h1 style="margin-top:10px">STREET FC<br><em>OVERDRIVE</em></h1>
        <p>3v3 уличный футбол: финты, подкрутки, Овердрайв и пять боссов города. Собери состав и забери Клетку.</p>
        <div class="row between mt10">
          <div class="col" style="gap:2px"><span class="ms-ovr">${sq.ovr || '—'}</span><span class="hint">OVR СОСТАВА · ${sq.count}/3</span></div>
          <div class="grow" style="min-width:130px">
            <div class="row between small"><span class="bold">${esc(arena.name)}</span><span class="muted">${cleared}/${BOSS_PROFILES.length}</span></div>
            <div class="bar mt6"><div class="bar-fill" style="width:${pct}%"></div></div>
            <div class="hint mt6">Босс: ${esc(boss.name)} · ${esc(tac)}</div>
          </div>
        </div>
      </div>
      <div class="menu-grid">
        <button type="button" class="menu-tile main" data-go="league"><span class="mt-ico">▶</span><span class="mt-title">ИГРАТЬ</span><span class="mt-sub">Уличная Лига · Дивизион ${d.idx + 1} · ${esc(boss.name)}</span></button>
        <button type="button" class="menu-tile" data-go="modes"><span class="mt-ico">◆</span><span class="mt-title">РЕЖИМЫ</span><span class="mt-sub">Блиц · Челленджи · Призраки</span></button>
        <button type="button" class="menu-tile" data-go="squad"><span class="mt-ico">★</span><span class="mt-title">СОСТАВ</span><span class="mt-sub">Карточки · химия · прокачка</span></button>
        <button type="button" class="menu-tile" data-go="shop"><span class="mt-ico">+</span><span class="mt-title">МАГАЗИН</span><span class="mt-sub">Боксы и 3D-выбор</span></button>
        <button type="button" class="menu-tile" data-go="settings"><span class="mt-ico">⚙</span><span class="mt-title">НАСТРОЙКИ</span><span class="mt-sub">Графика · звук · сейв</span></button>
        <button type="button" class="menu-tile full" data-go="howto"><span class="mt-ico">?</span><span class="mt-title">КАК ИГРАТЬ</span><span class="mt-sub">Управление и приёмы</span></button>
      </div>
      <div class="grid three">
        <div class="panel center"><div class="ms-num">${fmt(st.matchesPlayed)}</div><div class="hint">МАТЧЕЙ</div></div>
        <div class="panel center"><div class="ms-num">${fmt(st.wins)}</div><div class="hint">ПОБЕД</div></div>
        <div class="panel center"><div class="ms-num">${fmt(st.goals)}</div><div class="hint">ГОЛОВ</div></div>
      </div>
      <div class="hint center">Прогресс сохраняется автоматически</div>
    </div>`;
  }

  function leagueHtml() {
    const d = divisionState();
    selected = clamp(selected, 0, Math.min(d.idx, BOSS_PROFILES.length - 1));
    const boss = getBossProfile(selected), arena = ARENAS[selected] || ARENAS[0];
    const rows = BOSS_PROFILES.map((b, i) => {
      const ar = ARENAS[i] || ARENAS[0];
      if (i > d.idx) {
        const prev = BOSS_PROFILES[i - 1];
        return `<div class="list-item locked" aria-disabled="true"><span class="ms-ico">×</span><div class="li-main"><div class="li-name">Дивизион ${i + 1} · ${esc(ar.name)}</div><div class="li-sub">Откроется после победы над «${esc(prev ? prev.name : 'боссом')}»</div></div><span class="ms-lock">ЗАКРЫТО</span></div>`;
      }
      const done = d.cleared.includes(i);
      const tac = TACTICS[b.tactic] ? TACTICS[b.tactic].name : b.tactic;
      return `<button type="button" class="list-item ms-pick${i === selected ? ' sel' : ''}" data-act="sel" data-i="${i}">
        <span class="ms-ico${done ? ' ok' : ''}">${done ? '✓' : i + 1}</span>
        <div class="li-main"><div class="li-name">Дивизион ${i + 1} · ${esc(ar.name)}</div>
          <div class="li-sub">Босс: ${esc(b.name)} · ${esc(tac)} · вратарь ${b.keeperDef}</div>
          <div class="li-sub">${esc(ar.surface)} · мастерство ${Math.round(b.skill * 100)}% · напор ${Math.round(b.aggression * 100)}%</div></div>
        <span class="badge">${done ? 'ПРОЙДЕН' : 'ДОСТУПЕН'}</span></button>`;
    }).join('');
    const nextNote = selected + 1 < BOSS_PROFILES.length ? `открывает дивизион ${selected + 2}` : 'финал лиги';
    return `
    <div class="scr-wrap">
      <div class="scr-head">
        <button type="button" class="btn ghost" data-act="back">← Назад</button>
        <h2 class="scr-title">Уличная Лига</h2><span class="pill">${d.cleared.length}/${BOSS_PROFILES.length}</span>
      </div>
      <p class="scr-sub">5 дивизионов: победи босса — откроется следующая арена. Матч 3 на 3, 3 минуты.</p>
      <div class="col">${rows}</div>
      <div class="panel">
        <div class="row between"><span class="badge">ВЫБРАНО</span><span class="hint">Дивизион ${selected + 1} из ${BOSS_PROFILES.length}</span></div>
        <div class="li-name mt6">${esc(boss.name)} · ${esc(arena.name)}</div>
        <div class="hint">${esc(arena.surface)} · режим «Лига» · 180 секунд · победа ${nextNote}</div>
        <button type="button" class="btn primary wide mt10" data-act="play" data-i="${selected}">▶ МАТЧ · ДИВИЗИОН ${selected + 1}</button>
      </div>
    </div>`;
  }

  function modesHtml() {
    const d = divisionState();
    const boss = getBossProfile(d.idx), arena = ARENAS[d.idx] || ARENAS[0];
    const ch = CHALLENGES.map((c) => `
      <div class="panel">
        <div class="row between"><span class="badge">ЧЕЛЛЕНДЖ · ${c.duration} СЕК</span><span class="pill">АРЕНА ${c.arena + 1}</span></div>
        <div class="li-name mt6">${esc(c.title)}</div><div class="hint">${esc(c.desc)}</div>
        <button type="button" class="btn wide mt10" data-act="challenge" data-k="${c.key}">СТАРТ: ${esc(c.title.toUpperCase())}</button>
      </div>`).join('');
    return `
    <div class="scr-wrap">
      <div class="scr-head"><button type="button" class="btn ghost" data-act="back">← Назад</button><h2 class="scr-title">Режимы</h2><span class="pill">5 арен</span></div>
      <div class="panel">
        <div class="row between"><span class="badge">БЛИЦ</span><span class="pill">60 СЕК</span></div>
        <div class="li-name mt6">БЛИЦ-МАТЧ</div>
        <div class="hint">60 секунд или до 2 голов. Быстрый замес на арене «${esc(arena.name)}» против босса «${esc(boss.name)}».</div>
        <button type="button" class="btn primary wide mt10" data-act="blitz">ИГРАТЬ В БЛИЦ</button>
      </div>
      <div class="hint bold">СКИЛЛ-ЧЕЛЛЕНДЖИ</div>
      <div class="col">${ch}</div>
      <div class="panel">
        <div class="row between"><span class="badge">АРЕНА ПРИЗРАКОВ</span><span class="pill">PvP</span></div>
        <div class="li-name mt6">ПРИЗРАКИ · Асинхронный PvP</div>
        <div class="hint">Вставь код состава соперника (SFC-…) и сыграй против его команды. Свой код отправь другу — он сыграет против тебя.</div>
        <textarea class="ms-ta mt10" data-ghost-code rows="3" placeholder="SFC-…" autocapitalize="off" autocomplete="off" spellcheck="false" aria-label="Код состава призрака"></textarea>
        <div class="row mt10" style="gap:8px">
          <button type="button" class="btn ghost grow" data-act="ghostMine">МОЙ КОД</button>
          <button type="button" class="btn primary grow" data-act="ghostImport">ИМПОРТ ▶</button>
        </div>
        <div class="hint mt6">«Мой код» берёт текущий состав (GK, DF, FW и запасных), кладёт SFC-строку в поле и в буфер обмена.</div>
      </div>
    </div>`;
  }

  function settingsHtml() {
    const s = settingsOf();
    const gfx = GFX.map(([id, name]) => `<button type="button" class="btn ${s.graphics === id ? 'primary' : 'ghost'}" data-act="gfx" data-v="${id}" aria-pressed="${s.graphics === id}">${esc(name)}</button>`).join('');
    const toggles = TOGGLES.map(([key, name, desc]) => `<button type="button" class="tgl${s[key] ? ' on' : ''}" data-act="toggle" data-k="${key}" role="switch" aria-checked="${!!s[key]}"><span class="col" style="gap:2px"><span class="bold">${esc(name)}</span><span class="hint">${esc(desc)}</span></span><span class="sw"></span></button>`).join('');
    const hs = clamp(Number(s.stickSize) || 1, 0.8, 1.3);
    return `
    <div class="scr-wrap">
      <div class="scr-head"><button type="button" class="btn ghost" data-act="back">← Назад</button><h2 class="scr-title">Настройки</h2><span class="pill">SFC</span></div>
      <div class="panel">
        <div class="row between"><span class="bold">Графика</span><span class="badge">ПРЕСЕТ</span></div>
        <div class="hint">«Ультра» — максимум эффектов, «Эко» — плавность на слабых телефонах.</div>
        <div class="ms-gfx mt10">${gfx}</div>
      </div>
      <div class="col">${toggles}</div>
      <div class="panel">
        <div class="row between"><span class="bold">Размер стика</span><span class="pill" data-stick-val>${hs.toFixed(2)}×</span></div>
        <input type="range" class="ms-range" data-stick min="0.8" max="1.3" step="0.05" value="${hs}" aria-label="Размер стика">
        <div class="row between hint"><span>0.8 · компактный</span><span>1.3 · крупный</span></div>
      </div>
      <div class="panel">
        <div class="row between"><span class="bold">Сейв и перенос</span><span class="badge">SFC-SAVE1</span></div>
        <div class="hint">Экспортируй код и сохрани его. По нему восстанавливается весь прогресс на другом устройстве.</div>
        <textarea class="ms-ta mt10" data-savebox rows="3" placeholder="SFC-SAVE1.…" autocapitalize="off" autocomplete="off" spellcheck="false" aria-label="Код сохранения"></textarea>
        <div class="row mt10" style="gap:8px">
          <button type="button" class="btn ghost grow" data-act="export">↑ ЭКСПОРТ</button>
          <button type="button" class="btn primary grow" data-act="import">↓ ИМПОРТ</button>
        </div>
        <button type="button" class="btn danger wide mt10" data-act="reset">СБРОСИТЬ ПРОГРЕСС</button>
      </div>
      <div class="hint center">STREET FC: OVERDRIVE · настройки применяются сразу</div>
    </div>`;
  }

  function howtoHtml() {
    const rows = HOWTO.map(([k, txt]) => `<div class="list-item ht-item"><span class="key">${esc(k)}</span><div class="li-main"><div class="li-sub">${esc(txt)}</div></div></div>`).join('');
    return `
    <div class="scr-wrap">
      <div class="scr-head"><button type="button" class="btn ghost" data-act="back">← Назад</button><h2 class="scr-title">Как играть</h2><span class="pill">3v3</span></div>
      <p class="scr-sub">Один палец на стике, второй — на кнопках. Стик и кнопки работают одновременно.</p>
      <div class="col">${rows}</div>
      <div class="panel">
        <div class="badge">СОВЕТЫ</div>
        <div class="hint mt6">• Зелёная зона шкалы удара (40–75%) — точнее и сильнее.</div>
        <div class="hint">• Пас, зажатый дольше 200 мс, — передача в разрез на ход.</div>
        <div class="hint">• Подкат сзади на скорости — фол. Спереди или сбоку — чистый мяч.</div>
        <div class="hint">• Ульта — на 100% Овердрайва: набивай её финтами, пасами в разрез и отборами.</div>
      </div>
    </div>`;
  }

  function render(keepScroll = true) {
    const y = keepScroll ? root.scrollTop || 0 : 0;
    let html;
    if (screen === 'league') html = leagueHtml();
    else if (screen === 'modes') html = modesHtml();
    else if (screen === 'settings') html = settingsHtml();
    else if (screen === 'howto') html = howtoHtml();
    else html = homeHtml();
    root.innerHTML = `<style id="menuScreenStyle">${STYLE}</style>${html}`;
    root.scrollTop = y;
  }

  // ------------------------------------------------------------------ actions
  function startLeague(i) {
    const d = divisionState();
    const idx = clamp(Number(i) | 0, 0, BOSS_PROFILES.length - 1);
    if (idx > d.idx) { toast('Дивизион закрыт'); return; }
    const boss = getBossProfile(idx);
    sfx('whistle');
    app.startMatch({ mode: 'league', arena: idx, division: idx, bossProfile: boss, duration: 180, label: `Дивизион ${idx + 1} — ${boss.name}` });
  }
  function startBlitz() {
    const d = divisionState();
    sfx('whistle');
    app.startMatch({ mode: 'blitz', arena: d.idx, division: d.idx, bossProfile: getBossProfile(d.idx), duration: 60, label: 'Блиц · 60 секунд' });
  }
  function startChallenge(key) {
    const c = CHALLENGES.find((x) => x.key === key) || CHALLENGES[0];
    const d = divisionState();
    sfx('whistle');
    app.startMatch({ mode: 'challenge', arena: c.arena, division: d.idx, bossProfile: difficultyProfile(0.4), duration: c.duration, label: `Челлендж: ${c.title}` });
  }
  function ghostMine() {
    const ta = root.querySelector('[data-ghost-code]');
    const p = profile(), sq = p.squad || {};
    const owned = Array.isArray(p.owned) ? p.owned : [];
    const ids = Array.from(new Set([sq.gk, sq.df, sq.fw, ...(Array.isArray(sq.bench) ? sq.bench : [])].filter(Boolean)));
    if (!ids.length) { toast('Состав пуст — собери команду'); return; }
    const squad = ids.map((id) => {
      const o = owned.find((x) => x.playerId === id) || {};
      return { playerId: id, level: Math.max(1, Math.floor(Number(o.level) || 1)), shards: Math.max(0, Math.floor(Number(o.shards) || 0)) };
    });
    const code = encodeGhost({ squad, tactic: 'balanced', name: 'Мой состав' });
    if (ta) { ta.value = code; ta.focus(); }
    sfx('uiClick');
    copyText(code, ta).then((ok) => toast(ok ? 'Код состава скопирован' : 'Код в поле — скопируйте вручную'));
  }
  function ghostImport() {
    const ta = root.querySelector('[data-ghost-code]');
    const raw = ta ? ta.value.trim() : '';
    if (!raw) { toast('Вставьте код состава SFC-…'); return; }
    if (raw.indexOf('SFC-SAVE') === 0) { toast('Это код сейва — вставьте его в Настройках'); return; }
    const res = decodeGhost(raw);
    if (!res || !res.ok) { sfx('uiBack'); toast(`Код не принят: ${(res && res.error) || 'ошибка'}`); return; }
    const data = res.data, roster = buildGhostRoster(data.squad), d = divisionState();
    sfx('whistle');
    app.startMatch({
      mode: 'ghost', arena: d.idx, division: d.idx, bossProfile: difficultyProfile(0.55, data.tactic),
      duration: 180, label: `Призрак: ${data.name}`, awayRoster: roster,
    });
  }
  function setGraphics(v) {
    const g = GFX.find(([id]) => id === v);
    if (!g) return;
    settingsOf().graphics = g[0];
    applyAndSave(); sfx('uiClick'); toast(`Графика: ${g[1]}`); render(true);
  }
  function toggleSetting(key) {
    const t = TOGGLES.find(([k]) => k === key);
    if (!t) return;
    const s = settingsOf();
    s[key] = !s[key];
    applyAndSave(); sfx('uiClick'); toast(`${t[1]}: ${s[key] ? 'вкл' : 'выкл'}`); render(true);
  }
  function exportAction() {
    const box = root.querySelector('[data-savebox]');
    const code = exportSave(profile());
    if (box) { box.value = code; box.focus(); }
    sfx('coin');
    copyText(code, box).then((ok) => toast(ok ? 'Сейв скопирован в буфер' : 'Сейв в поле — скопируйте вручную'));
  }
  async function importAction() {
    const box = root.querySelector('[data-savebox]');
    const raw = box ? box.value.trim() : '';
    if (!raw) { toast('Вставьте код сейва SFC-SAVE1.…'); return; }
    const res = importSave(raw);
    if (!res || !res.ok) { sfx('uiBack'); toast(`Сейв не принят: ${(res && res.error) || 'ошибка'}`); return; }
    applyProfile(res.profile);
    try { if (typeof app.save === 'function') await app.save(); } catch (e) { /* копия в памяти */ }
    sfx('uiClick'); toast('Сейв загружен'); render(true);
  }
  async function resetAction() {
    let ok = false;
    try {
      ok = typeof window !== 'undefined' && typeof window.confirm === 'function'
        ? window.confirm('Сбросить весь прогресс? Монеты, карточки, дивизионы и настройки вернутся к старту.') : false;
    } catch (e) { ok = false; }
    if (!ok) return;
    try {
      const fresh = await resetProgress();
      applyProfile(fresh);
      try { if (typeof app.save === 'function') await app.save(); } catch (e) { /* копия в памяти */ }
      selected = 0; toast('Прогресс сброшен'); render(false);
    } catch (e) { toast('Не удалось сбросить прогресс'); }
  }

  // ------------------------------------------------------------------ events (delegated on root)
  function onClick(e) {
    const t = e.target && typeof e.target.closest === 'function' ? e.target : null;
    if (!t || !root.contains(t)) return;
    const nav = t.closest('[data-go]');
    if (nav) { sfx('uiClick'); if (typeof app.go === 'function') app.go(nav.dataset.go); return; }
    const el = t.closest('[data-act]');
    if (!el) return;
    switch (el.dataset.act) {
      case 'back': sfx('uiBack'); if (typeof app.back === 'function') app.back(); break;
      case 'sel': {
        const i = Number(el.dataset.i) || 0;
        if (i > divisionState().idx) return;
        selected = clamp(i, 0, BOSS_PROFILES.length - 1);
        sfx('uiClick'); render(true);
        break;
      }
      case 'play': startLeague(Number(el.dataset.i) || 0); break;
      case 'blitz': startBlitz(); break;
      case 'challenge': startChallenge(el.dataset.k); break;
      case 'ghostMine': ghostMine(); break;
      case 'ghostImport': ghostImport(); break;
      case 'gfx': setGraphics(el.dataset.v); break;
      case 'toggle': toggleSetting(el.dataset.k); break;
      case 'export': exportAction(); break;
      case 'import': importAction(); break;
      case 'reset': resetAction(); break;
      default: break;
    }
  }
  function onInput(e) {
    const el = e.target && typeof e.target.closest === 'function' ? e.target.closest('[data-stick]') : null;
    if (!el) return;
    const s = settingsOf();
    s.stickSize = Math.round(clamp(Number(el.value) || 1, 0.8, 1.3) * 100) / 100;
    const label = root.querySelector('[data-stick-val]');
    if (label) label.textContent = `${s.stickSize.toFixed(2)}×`;
  }
  function onChange(e) {
    const el = e.target && typeof e.target.closest === 'function' ? e.target.closest('[data-stick]') : null;
    if (!el) return;
    const s = settingsOf();
    s.stickSize = Math.round(clamp(Number(el.value) || 1, 0.8, 1.3) * 100) / 100;
    applyAndSave(); toast(`Размер стика: ${s.stickSize.toFixed(2)}×`);
  }

  function mount(params) {
    if (!root) return;
    const raw = typeof params === 'string' ? params : params && params.screen;
    const name = raw === 'menu' || !raw ? 'home' : raw;
    screen = SCREENS.has(name) ? name : 'home';
    selected = divisionState().idx;
    mounted = true;
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    root.addEventListener('change', onChange);
    render(false);
  }
  function unmount() {
    if (mounted) {
      root.removeEventListener('click', onClick);
      root.removeEventListener('input', onInput);
      root.removeEventListener('change', onChange);
      mounted = false;
    }
    root.innerHTML = '';
  }

  return { mount, unmount };
}
