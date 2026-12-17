#!/usr/bin/env node
/**
 * Attack the active key pool with every non-LLM script baseline (see cartcha/attacks.js).
 * Exits non-zero if any key fails the adversary gate or any baseline passes on average.
 *
 *   npm run attack                     # static battery
 *   CARTCHA_MAX_SCRIPT_TAU=0.2 npm run attack
 */
'use strict';

const core = require('../cartcha/core');
const { BASELINES, scriptBaselines, maxScriptTau } = require('../cartcha/attacks');

const cutoff = Number(process.env.CARTCHA_MAX_SCRIPT_TAU || 0.3);
const keys = core.getKeyPool();
const { threshold } = core.CONFIG;
let failed = false;

console.log(`Attacking ${keys.length} keys (gate |tau| < ${cutoff}, pass threshold ${threshold})\n`);
const totals = Object.fromEntries(Object.keys(BASELINES).map((n) => [n, 0]));
for (const k of keys) {
  const taus = scriptBaselines(k.canonical);
  const worst = maxScriptTau(k.canonical);
  const flag = worst >= cutoff ? 'FAIL' : 'ok  ';
  if (worst >= cutoff) failed = true;
  for (const [n, t] of Object.entries(taus)) totals[n] += t;
  console.log(
    `${flag} ${k.id.padEnd(12)} ` +
      Object.entries(taus).map(([n, t]) => `${n}=${t >= 0 ? '+' : ''}${t.toFixed(2)}`).join('  ')
  );
}

console.log('\nMean tau per baseline (a script passes if this reaches the threshold):');
for (const [n, sum] of Object.entries(totals)) {
  const mean = sum / keys.length;
  const pass = Math.abs(mean) >= threshold;
  if (pass) failed = true;
  console.log(`  ${pass ? 'PASSES' : 'blocked'} ${n.padEnd(13)} ${mean >= 0 ? '+' : ''}${mean.toFixed(3)}`);
}

process.exit(failed ? 1 : 0);
