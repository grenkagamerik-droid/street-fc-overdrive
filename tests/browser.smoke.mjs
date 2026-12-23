// Headless browser smoke for STREET FC: OVERDRIVE.
// Usage: node tests/browser.smoke.mjs [url] [outDir]
// Needs puppeteer-core (resolved from a sibling project if not local) + local Chrome.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const CANDIDATES = [
  'puppeteer-core',
  path.resolve(here, '../node_modules/puppeteer-core'),
  '/root/projects/GrenkaGame/node_modules/puppeteer-core',
  '/root/projects/boss-arena-3d/node_modules/puppeteer-core',
  '/root/agtest/node_modules/puppeteer-core',
];
let puppeteer = null;
for (const c of CANDIDATES) { try { puppeteer = require(c); break; } catch (e) { /* next */ } }
if (!puppeteer) { console.error('puppeteer-core not found'); process.exit(2); }

const CHROME = process.env.CHROME_BIN || '/root/.cache/chrome/chrome/linux-159.0.8154.112/chrome-linux64/chrome';
const URL = process.argv[2] || 'http://127.0.0.1:8137/index.html';
const OUT = process.argv[3] || '/root/.hermes/cache/scratch/sfc-shots';
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader', '--enable-unsafe-swiftshader',
    '--window-size=430,860', '--mute-audio', '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 430, height: 860, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
});
const page = await browser.newPage();
const errors = [], logs = [];
page.on('pageerror', (e) => { const s = e.stack ? ' @ ' + e.stack.split('\n').slice(0, 3).join(' | ') : ''; const m = 'pageerror: ' + e.message + s; if (!errors.includes(m)) errors.push(m); });
page.on('console', (m) => { const t = m.text(); logs.push(m.type() + ': ' + t); if (m.type() === 'error') errors.push('console: ' + t); });
page.on('requestfailed', (r) => errors.push('reqfail: ' + r.url() + ' ' + (r.failure() && r.failure().errorText)));

const report = { url: URL, steps: [], errors };
async function shot(name) {
  const f = path.join(OUT, name + '.png');
  await page.screenshot({ path: f });
  report.steps.push({ name, file: f });
  return f;
}
try {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction("document.getElementById('boot') && document.getElementById('boot').classList.contains('hidden')", { timeout: 45000 }).catch(() => {});
  await sleep(1200);
  report.boot = await page.evaluate(() => {
    const b = document.getElementById('bootMsg');
    return { bootHidden: document.getElementById('boot').classList.contains('hidden'), bootMsg: b ? b.textContent : null, hasApp: !!window.__sfc, screen: window.__sfc ? window.__sfc.screenName : null };
  });
  await shot('01-home');
  // click through the main menu buttons via DOM text
  const clickText = async (text, sel = 'button') => page.evaluate((t, s) => {
    const els = [...document.querySelectorAll(s)].filter((e) => e.offsetParent !== null && e.textContent.toUpperCase().includes(t.toUpperCase()));
    if (els[0]) { els[0].click(); return els[0].textContent.trim(); }
    return null;
  }, text, sel);
  const steps = [['Состав', '02-squad'], ['Магазин', '03-shop'], ['Настройки', '04-settings'], ['Режимы', '05-modes'], ['Играть', '06-league']];
  for (const [t, s] of steps) {
    const hit = await clickText(t);
    await sleep(700);
    report.steps.push({ click: t, hit, screen: await page.evaluate(() => window.__sfc && window.__sfc.screenName) });
    await shot(s);
    await page.evaluate(() => window.__sfc && window.__sfc.back());
    await sleep(500);
  }
  // start a league match
  const started = await page.evaluate(() => {
    const app = window.__sfc; if (!app || !app.startMatch) return false;
    app.startMatch({ mode: 'league', arena: 0, division: 0, duration: 60, label: 'SMOKE' });
    return true;
  });
  await sleep(3500);
  await shot('07-match');
  report.match = await page.evaluate(() => {
    const s = window.__sfc && window.__sfc.session && window.__sfc.session.state;
    if (!s) return null;
    return { phase: s.phase, time: +s.time.toFixed(2), score: s.score, players: s.players.map((p) => [+p.pos.x.toFixed(2), +p.pos.z.toFixed(2)]), ball: [+s.ball.pos.x.toFixed(2), +s.ball.pos.y.toFixed(2), +s.ball.pos.z.toFixed(2)], overdrive: s.overdrive };
  });
  await sleep(4000);
  report.match2 = await page.evaluate(() => {
    const s = window.__sfc && window.__sfc.session && window.__sfc.session.state;
    return s ? { phase: s.phase, time: +s.time.toFixed(2), score: s.score } : null;
  });
  await shot('08-match2');
  report.fps = await page.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); function f() { n++; if (performance.now() - t0 > 2000) res(Math.round(n / 2)); else requestAnimationFrame(f); } requestAnimationFrame(f); }));
} catch (e) {
  errors.push('script: ' + (e && e.message ? e.message : String(e)));
}
report.errors = errors;
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await browser.close();
process.exit(errors.length ? 1 : 0);
