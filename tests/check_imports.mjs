#!/usr/bin/env node
// STREET FC: OVERDRIVE — dependency-free import/syntax checker (Node 18+, ESM).
// Checks: syntax (node --check), relative import targets & named exports,
// purity of src/core + src/meta (no three, no window/document), 450-line limit.

import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCAN_DIRS = ['src', 'tests'];
const MAX_LINES = 450;
const IGNORED_DIRS = new Set(['node_modules', '.git']);

const errors = [];
const warnings = [];

function rel(file) {
  return path.relative(ROOT, file).split(path.sep).join('/');
}

function collectFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      collectFiles(path.join(dir, entry.name), out);
    } else if (entry.isFile() && /\.(?:js|mjs)$/.test(entry.name)) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

// Could a '/' at this position start a regex literal (vs. division)?
function regexAllowed(out) {
  let j = out.length - 1;
  while (j >= 0 && /\s/.test(out[j])) j--;
  if (j < 0) return true;
  const prev = out[j];
  if ('([{=,:;!&|?+-*%^~<>'.includes(prev)) return true;
  const tail = out.slice(Math.max(0, j - 10), j + 1);
  return /(?:^|[^\w$])(?:return|case|typeof|instanceof|in|of|delete|void|throw|new|else|do|yield|await)$/.test(tail);
}

// Remove // and /* */ comments while keeping strings/regex content intact.
function stripComments(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  let state = 'code';
  let quote = '';
  while (i < n) {
    const ch = src[i];
    const nx = src[i + 1];
    if (state === 'code') {
      if (ch === '/' && nx === '/') { state = 'line'; out += '  '; i += 2; continue; }
      if (ch === '/' && nx === '*') { state = 'block'; out += '  '; i += 2; continue; }
      if (ch === '/' && regexAllowed(out)) {
        // Regex literal: copy verbatim, honoring escapes and character classes.
        out += ch; i++;
        let inClass = false;
        while (i < n) {
          const c = src[i];
          out += c;
          if (c === '\\') { if (i + 1 < n) { out += src[i + 1]; i += 2; continue; } }
          else if (c === '[') inClass = true;
          else if (c === ']') inClass = false;
          else if (c === '/' && !inClass) { i++; break; }
          else if (c === '\n') { i++; break; }
          i++;
        }
        while (i < n && /[a-z]/i.test(src[i])) { out += src[i]; i++; }
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') { state = 'str'; quote = ch; out += ch; i++; continue; }
      out += ch; i++;
    } else if (state === 'line') {
      if (ch === '\n') { state = 'code'; out += '\n'; } else out += ' ';
      i++;
    } else if (state === 'block') {
      if (ch === '*' && nx === '/') { state = 'code'; out += '  '; i += 2; }
      else { out += ch === '\n' ? '\n' : ' '; i++; }
    } else {
      out += ch;
      if (ch === '\\') { if (i + 1 < n) out += src[i + 1]; i += 2; continue; }
      if (ch === quote) { state = 'code'; }
      i++;
    }
  }
  return out;
}

// Blank out comments AND string/template contents (for identifier scans).
function stripCommentsAndStrings(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  let state = 'code';
  let quote = '';
  while (i < n) {
    const ch = src[i];
    const nx = src[i + 1];
    if (state === 'code') {
      if (ch === '/' && nx === '/') { state = 'line'; out += '  '; i += 2; continue; }
      if (ch === '/' && nx === '*') { state = 'block'; out += '  '; i += 2; continue; }
      if (ch === "'" || ch === '"' || ch === '`') { state = 'str'; quote = ch; out += ' '; i++; continue; }
      out += ch; i++;
    } else if (state === 'line') {
      if (ch === '\n') { state = 'code'; out += '\n'; } else out += ' ';
      i++;
    } else if (state === 'block') {
      if (ch === '*' && nx === '/') { state = 'code'; out += '  '; i += 2; }
      else { out += ch === '\n' ? '\n' : ' '; i++; }
    } else {
      if (ch === '\\') { out += '  '; i += 2; continue; }
      if (ch === quote) { state = 'code'; out += ' '; i++; continue; }
      out += ch === '\n' ? '\n' : ' ';
      i++;
    }
  }
  return out;
}

const exportsCache = new Map();

function extractExports(file) {
  if (exportsCache.has(file)) return exportsCache.get(file);
  const result = { names: new Set(), hasStar: false, hasDefault: false };
  exportsCache.set(file, result);
  if (!existsSync(file)) return result;

  const src = readFileSync(file, 'utf8');
  const code = stripComments(src);

  const fnRe = /\bexport\s+(?:async\s+)?(?:function\s*\*?|class)\s+([A-Za-z_$][\w$]*)/g;
  for (const m of code.matchAll(fnRe)) result.names.add(m[1]);

  const varRe = /\bexport\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g;
  for (const m of code.matchAll(varRe)) result.names.add(m[1]);

  const listRe = /\bexport\s*\{([^}]*)\}(?:\s*from\s*['"][^'"]+['"])?/g;
  for (const m of code.matchAll(listRe)) {
    for (const raw of m[1].split(',')) {
      const part = raw.trim();
      if (!part) continue;
      const asMatch = part.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
      if (asMatch) {
        result.names.add(asMatch[2]);
        if (asMatch[1] === 'default') result.hasDefault = true;
      } else if (/^[A-Za-z_$][\w$]*$/.test(part)) {
        result.names.add(part);
        if (part === 'default') result.hasDefault = true;
      }
    }
  }

  if (/\bexport\s+default\b/.test(code)) {
    result.hasDefault = true;
    result.names.add('default');
  }

  if (/\bexport\s*\*\s*(?:as\s+[A-Za-z_$][\w$]*\s*)?from\s*['"]/.test(code)) {
    result.hasStar = true;
  }

  return result;
}

function lineOf(src, index) {
  let line = 1;
  for (let i = 0; i < index && i < src.length; i++) {
    if (src[i] === '\n') line++;
  }
  return line;
}

function parseImportStatements(file, src) {
  const items = [];

  // Static imports: import ... from '...'
  const staticRe = /\bimport\s+(?:([A-Za-z_$][\w$]*)\s*(?:,\s*)?)?(?:\*\s*as\s+([A-Za-z_$][\w$]*)|(\{[^}]*\}))?\s*(?:from\s*)?['"]([^'"]+)['"]/g;
  for (const m of src.matchAll(staticRe)) {
    const spec = m[4];
    const namedBlock = m[3];
    const names = [];
    if (namedBlock) {
      for (const raw of namedBlock.slice(1, -1).split(',')) {
        const part = raw.trim();
        if (!part) continue;
        const asMatch = part.match(/^([A-Za-z_$][\w$]*)\s+as\s+[A-Za-z_$][\w$]*$/);
        names.push(asMatch ? asMatch[1] : part);
      }
    }
    items.push({
      kind: 'static',
      spec,
      names,
      hasDefaultImport: Boolean(m[1]),
      hasNamespace: Boolean(m[2]),
      index: m.index,
      line: lineOf(src, m.index)
    });
  }

  // Dynamic imports with a literal relative path: import('./x.js')
  const dynamicRe = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const m of src.matchAll(dynamicRe)) {
    items.push({
      kind: 'dynamic',
      spec: m[1],
      names: [],
      hasDefaultImport: false,
      hasNamespace: false,
      index: m.index,
      line: lineOf(src, m.index)
    });
  }

  return items;
}

const files = [];
for (const dir of SCAN_DIRS) collectFiles(path.join(ROOT, dir), files);
files.sort();

for (const file of files) {
  const r = rel(file);
  if (!existsSync(file)) {
    errors.push(`[missing-file] ${r} — файл не существует`);
    continue;
  }
  const src = readFileSync(file, 'utf8');

  // 1) Syntax check via node --check
  const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (check.status !== 0) {
    const detail = (check.stderr || check.stdout || '').trim().split('\n').slice(0, 6).join(' | ');
    errors.push(`[syntax] ${r} — node --check failed: ${detail}`);
    continue;
  }

  // 2) Import/export checks
  const isPure = r.startsWith('src/core/') || r.startsWith('src/meta/');
  const imports = parseImportStatements(file, stripComments(src));

  for (const imp of imports) {
    if (isPure && (imp.spec === 'three' || imp.spec.startsWith('three/'))) {
      errors.push(`[purity] ${r}:${imp.line} — чистый модуль импортирует '${imp.spec}'`);
    }

    if (!imp.spec.startsWith('./') && !imp.spec.startsWith('../')) continue;

    const target = path.resolve(path.dirname(file), imp.spec);
    if (!existsSync(target)) {
      errors.push(`[import-missing] ${r}:${imp.line} — не найден модуль '${imp.spec}'`);
      continue;
    }

    if (imp.kind === 'static' && imp.names.length > 0) {
      const targetExports = extractExports(target);
      if (targetExports.hasStar) continue; // export * — cannot know names statically
      for (const name of imp.names) {
        if (name === 'default') continue;
        if (!targetExports.names.has(name)) {
          errors.push(
            `[import-name] ${r}:${imp.line} — '${name}' не экспортируется из '${imp.spec}'`
          );
        }
      }
    }
  }

  // 3) purity: no window/document in src/core and src/meta (except typeof guards)
  if (isPure) {
    const code = stripCommentsAndStrings(src);
    const domRe = /\b(window|document)\b/g;
    for (const m of code.matchAll(domRe)) {
      const before = code.slice(Math.max(0, m.index - 24), m.index);
      if (/\btypeof\s+$/.test(before)) continue; // typeof window / typeof document guard
      errors.push(`[purity] ${r}:${lineOf(code, m.index)} — прямое использование '${m[1]}' в чистом модуле`);
    }
  }

  // 4) 450-line limit for src/**/*.js (excluding .mjs)
  if (r.startsWith('src/') && r.endsWith('.js')) {
    const lines = src.split(/\r?\n/);
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    if (lines.length > MAX_LINES) {
      errors.push(`[line-limit] ${r} — ${lines.length} строк (лимит ${MAX_LINES})`);
    }
  }
}

console.log(`Проверено файлов: ${files.length}`);
if (warnings.length > 0) {
  console.log(`Предупреждения (${warnings.length}):`);
  for (const w of warnings) console.log('  - ' + w);
}
if (errors.length > 0) {
  console.log(`Ошибки (${errors.length}):`);
  for (const e of errors) console.log('  - ' + e);
  process.exit(1);
} else {
  console.log('OK — ошибок не найдено');
}
