// Shared test harness: tiny runner so suites can be split across files.
export let passed = 0;
export let failed = 0;
export const failures = [];
export function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push({ name, error: e }); console.log('FAIL  ' + name + '\n      ' + (e && e.message)); }
}
export function summary() {
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) {
    for (const f of failures) console.log(`  - ${f.name}: ${f.error && f.error.stack ? f.error.stack.split('\n').slice(0, 3).join(' | ') : f.error}`);
    process.exit(1);
  }
}
