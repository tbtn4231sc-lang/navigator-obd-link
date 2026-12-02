/* Tiny test harness shared by test.js, test_ble.js, test_sim.js and test_fuzz.js (no dependencies). */
'use strict';
const assert = require('assert');

const registry = global.__navTests = global.__navTests || [];

function test(name, fn) { registry.push({ name, fn }); }

async function run(label) {
  let pass = 0, fail = 0;
  const failures = [];
  const t0 = Date.now();
  for (const t of registry.splice(0)) {
    const started = Date.now();
    try {
      await Promise.race([
        Promise.resolve().then(t.fn),
        new Promise((_, rej) => setTimeout(() => rej(new Error('test timed out after 20s')), 20000).unref())
      ]);
      pass++;
      if (process.env.VERBOSE) console.log('  ok   ' + t.name + ' (' + (Date.now() - started) + 'ms)');
    } catch (e) {
      fail++;
      failures.push({ name: t.name, e });
      console.log('  FAIL ' + t.name + '\n       ' + String(e && e.stack || e).split('\n').slice(0, 6).join('\n       '));
    }
  }
  console.log(`${label || 'tests'}: ${pass} passed, ${fail} failed (${Date.now() - t0}ms)`);
  if (fail) process.exitCode = 1;
  else console.log('all tests pass');
  return { pass, fail };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

module.exports = { test, run, assert, sleep };
