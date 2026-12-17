/**
 * Script baselines — non-LLM attackers every CARTCHA key must defeat (Exp 17).
 *
 * Exp 17a showed `tokens.sort(byLength)` scored tau = +0.72 on the original battery, higher
 * than the worst real LLM. A key is only worth shipping if NONE of these zero-knowledge
 * scripts can recover its canonical ordering. Absolute tau is used because an attacker can
 * trivially reverse any heuristic per property.
 *
 * These are a floor, not a ceiling: Exp 17c showed a learner trained on harvested answers
 * for the same property reaches tau ~ +0.56. See docs/RESEARCH_NOTES.md §6.7.
 */
'use strict';

const { kendallTau } = require('./core');

const VOWELS = new Set('aeiouy');

function intensity(t) {
  const chars = [...t];
  const count = (set) => chars.filter((c) => set.includes(c)).length;
  const coda = t.length - t.replace(/[^aeiouy]+$/, '').length;
  return (
    t.length + coda + 0.5 * count('bdgzv') + 0.5 * count('szx') +
    0.3 * count('ou') - 0.3 * count('ie')
  );
}

const BASELINES = {
  length: (toks) => toks.slice().sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)),
  alphabetical: (toks) => toks.slice().sort(),
  consonants: (toks) =>
    toks.slice().sort((a, b) => [...a].filter((c) => !VOWELS.has(c)).length - [...b].filter((c) => !VOWELS.has(c)).length || (a < b ? -1 : 1)),
  intensity: (toks) => toks.slice().sort((a, b) => intensity(a) - intensity(b) || (a < b ? -1 : 1)),
};

/** @returns {Record<string, number>} tau of each baseline against the canonical ordering */
function scriptBaselines(canonical) {
  const out = {};
  for (const [name, fn] of Object.entries(BASELINES)) out[name] = kendallTau(canonical, fn(canonical));
  return out;
}

/** Highest |tau| any baseline achieves — the adversary gate compares this to a cutoff. */
function maxScriptTau(canonical) {
  return Math.max(...Object.values(scriptBaselines(canonical)).map(Math.abs));
}

module.exports = { BASELINES, scriptBaselines, maxScriptTau };
