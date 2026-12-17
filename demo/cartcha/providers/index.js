/**
 * Minter provider selector.
 *
 * Chooses a key-source based on CARTCHA_MINTER:
 *   - "static" (default): the shipped, convergence-validated battery.
 *   - "llm": generate keys on the fly via an OpenAI-compatible endpoint (see ./llm.js).
 *
 * On any failure the LLM path falls back to static so the demo never hard-breaks.
 * Call initMinter(core) once at startup; it loads the pool into the core engine.
 */
'use strict';

const staticMinter = require('./static');
const llmMinter = require('./llm');

function selectMinter() {
  const choice = (process.env.CARTCHA_MINTER || 'static').toLowerCase();
  if (choice === 'llm') return llmMinter;
  return staticMinter;
}

/**
 * @param {object} core - the cartcha core module (needs setKeyPool)
 * @returns {Promise<{minter:string, count:number}>}
 */
async function initMinter(core) {
  const minter = selectMinter();
  if (core.CONFIG.challengeType === 'world') {
    if (minter.name !== 'llm') {
      console.warn(
        '[cartcha] demo mode serves TEMPLATE-rendered worlds. Templates are public, so a template-aware ' +
          'script can pass (Exp 19: 13/15). Use self-hosted mode for LLM-rendered prose.'
      );
      return { minter: 'template worlds (demo)', count: 0 };
    }
    const filled = await refillWorldPool(core);
    return { minter: filled > 0 ? 'llm worlds' : 'llm worlds (render failing; 503 until ready)', count: filled };
  }
  try {
    const keys = await minter.generateKeys();
    core.setKeyPool(keys);
    return { minter: minter.name, count: keys.length };
  } catch (err) {
    if (minter.name !== 'static') {
      console.warn(`[cartcha] minter "${minter.name}" failed (${err.message}); falling back to static battery.`);
      const keys = await staticMinter.generateKeys();
      core.setKeyPool(keys);
      return { minter: 'static (fallback)', count: keys.length };
    }
    throw err;
  }
}

let refilling = null;

/**
 * Top the LLM-rendered world pool up to CARTCHA_WORLD_POOL (default 4). Safe to call often: at most
 * one refill runs at a time, and failures fall back to the template renderer at mint time.
 * @returns {Promise<number>} worlds added
 */
function refillWorldPool(core) {
  if (refilling) return refilling;
  const target = Number(process.env.CARTCHA_WORLD_POOL || 4);
  refilling = (async () => {
    let added = 0;
    let attempts = 0;
    while (core.worldPoolSize() < target && attempts++ < target * 2) {
      try {
        const rendered = await llmMinter.renderWorld(core.newWorld(), { minQuestions: core.CONFIG.world.minCorrect });
        if (rendered) {
          core.addRenderedWorld(rendered);
          added++;
        }
      } catch (err) {
        console.warn(`[cartcha] world render failed (${err.message}); /challenge returns 503 until it recovers.`);
        break;
      }
    }
    return added;
  })().finally(() => {
    refilling = null;
  });
  return refilling;
}

module.exports = { initMinter, selectMinter, refillWorldPool, staticMinter, llmMinter };
