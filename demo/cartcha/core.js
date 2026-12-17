/**
 * CARTCHA core — the shippable verification engine.
 *
 * A CARTCHA challenge asks the solver to rank sets of anchorless nonsense tokens by a
 * named property (e.g. "least -> most ancient"). Large language models lean toward a
 * shared ordering; keys that simple scripts can solve are rejected at mint time (see
 * ./attacks.js). We PASS a response whose mean Kendall-tau against the canonical ordering
 * meets a threshold theta. Human and learned-imitator resistance are open questions
 * (docs/RESEARCH_NOTES.md Exp 17).
 *
 * Security model:
 *   - The canonical answer never leaves the server.
 *   - Challenges are one-shot (deleted on first verify) and time-boxed -> anti-replay.
 *   - Tokens are presented in a shuffled order so the challenge leaks no ordering.
 *   - The success credential is an HMAC over (nonce, expiry); stateless to validate.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { generateWorld, renderTemplate, normalizeAnswer } = require('./worlds');
const receipts = require('./receipts');

const BATTERY = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'battery.json'), 'utf8')
).keys;

// The pool of golden keys a challenge is minted from. Defaults to the static battery,
// but a provider (see ./providers) can replace it at boot — e.g. an LLM minter that
// generates + convergence-validates fresh keys on the fly.
let KEY_POOL = BATTERY;

/** Replace the active key pool (called by a minter provider at startup/refresh). */
function setKeyPool(keys) {
  if (!Array.isArray(keys) || keys.length === 0) {
    throw new Error('setKeyPool: expected a non-empty array of keys');
  }
  for (const k of keys) {
    if (!k || !k.id || !k.prop || !Array.isArray(k.canonical) || k.canonical.length < 3) {
      throw new Error(`setKeyPool: invalid key ${JSON.stringify(k)}`);
    }
  }
  KEY_POOL = keys;
}

function getKeyPool() {
  return KEY_POOL;
}

// --- tuneable policy -------------------------------------------------------
const CONFIG = {
  // 'world' (default, Exp 19): multi-hop questions over a generated town. 'ranking': the
  // original nonsense-token ranking (Exp 15-17; imitable by a learned model, kept for research).
  challengeType: process.env.CARTCHA_CHALLENGE || 'world',
  itemsPerChallenge: 6, // ranking: N golden keys per challenge
  threshold: 0.4,       // ranking: pass if mean Kendall-tau >= theta
  ttlMs: 5 * 60 * 1000, // ranking: challenge lifetime
  successTtlMs: 10 * 60 * 1000,
  world: {
    people: 30,
    questions: 15,
    minCorrect: 13,      // pass if at least this many answers are right
    deadlineMs: 90 * 1000, // panel LLMs answered in 10-26 s (Exp 19); humans need far longer
    tier: 1,             // 2 adds 3-hop questions (raise the minimum-model bar)
    // Serve public-template worlds when no LLM-rendered world is ready. True for demo; the router
    // turns it OFF for self-hosted so an attacker can't drain the pool to get scriptable prose.
    templateFallback: true,
  },
};

// HMAC secret. In production load from env/secret manager; ephemeral per-process here.
let SECRET = process.env.CARTCHA_SECRET || crypto.randomBytes(32).toString('hex');

/**
 * Tune policy at integration time. All fields optional; unset fields keep defaults.
 * @param {{threshold?:number, itemsPerChallenge?:number, ttlMs?:number,
 *          successTtlMs?:number, secret?:string, challengeType?:'world'|'ranking',
 *          world?:{people?:number, questions?:number, minCorrect?:number, deadlineMs?:number, tier?:number},
 *          receipts?:object}} [opts]
 */
function configure(opts = {}) {
  if (opts.threshold != null) CONFIG.threshold = Number(opts.threshold);
  if (opts.itemsPerChallenge != null) CONFIG.itemsPerChallenge = Number(opts.itemsPerChallenge);
  if (opts.ttlMs != null) CONFIG.ttlMs = Number(opts.ttlMs);
  if (opts.successTtlMs != null) CONFIG.successTtlMs = Number(opts.successTtlMs);
  if (opts.secret) SECRET = String(opts.secret);
  if (opts.challengeType) {
    if (!['world', 'ranking'].includes(opts.challengeType)) {
      throw new Error(`configure: unknown challengeType "${opts.challengeType}"`);
    }
    CONFIG.challengeType = opts.challengeType;
  }
  if (opts.world) {
    for (const k of Object.keys(CONFIG.world)) {
      if (opts.world[k] == null) continue;
      CONFIG.world[k] = typeof CONFIG.world[k] === 'boolean' ? !!opts.world[k] : Number(opts.world[k]);
    }
  }
  if (opts.receipts) receipts.configureReceipts(opts.receipts);
  return CONFIG;
}

// --- helpers ---------------------------------------------------------------
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Kendall-tau rank correlation between two orderings of the same token set. */
function kendallTau(a, b) {
  const pos = new Map(a.map((t, i) => [t, i]));
  const q = b.map((t) => pos.get(t));
  let concordant = 0;
  let discordant = 0;
  for (let i = 0; i < q.length; i++) {
    for (let j = i + 1; j < q.length; j++) {
      if (q[i] < q[j]) concordant++;
      else if (q[i] > q[j]) discordant++;
    }
  }
  const total = concordant + discordant;
  return total === 0 ? 0 : (concordant - discordant) / total;
}

// --- in-memory challenge store (swap for Redis in production) ---------------
const store = new Map(); // challenge_id -> { items: {id: canonical[]}, props, expiry }

function sweep() {
  const now = Date.now();
  for (const [id, c] of store) if (c.expiry < now) store.delete(id);
}

// --- mint ------------------------------------------------------------------
function mintChallenge() {
  return CONFIG.challengeType === 'world' ? mintWorldChallenge() : mintRankingChallenge();
}

function mintRankingChallenge() {
  sweep();
  const pool = getKeyPool();
  const n = Math.min(CONFIG.itemsPerChallenge, pool.length);
  const picked = shuffle(pool).slice(0, n);
  const challengeId = crypto.randomBytes(16).toString('hex');
  const canonical = {};
  const items = picked.map((k) => {
    canonical[k.id] = k.canonical;
    return { id: k.id, prop: k.prop, tokens: shuffle(k.canonical) };
  });
  store.set(challengeId, { canonical, expiry: Date.now() + CONFIG.ttlMs });
  return {
    challengeId,
    type: 'ranking',
    threshold: CONFIG.threshold,
    instructions:
      'For each item, order ALL of its tokens from LEAST to MOST of the named ' +
      'property. Return JSON: {"<itemId>": ["tok","tok",...], ...}.',
    items,
  };
}

// --- world challenges (stateless: answers are re-derived from a secret seed) --
// Pre-rendered worlds from an LLM renderer (self-hosted). Each is used once. When empty we fall
// back to the public template renderer (demo quality; see worlds.js header).
const WORLD_POOL = [];
const usedWorldNonces = new Map(); // nonce -> expiry (anti-replay; the only world state kept)

function worldSeed(nonce) {
  return crypto.createHmac('sha256', SECRET).update(`world:${nonce}`).digest('hex');
}

/** A renderer provider calls this to get a fresh (nonce, world) to render. */
function newWorld() {
  const nonce = crypto.randomBytes(12).toString('hex');
  return { nonce, world: generateWorld(worldSeed(nonce), CONFIG.world) };
}

/** Add an LLM-rendered world: { nonce, passage, qids? } (qids = questions the render preserved). */
function addRenderedWorld(entry) {
  if (!entry || !entry.nonce || !entry.passage) throw new Error('addRenderedWorld: need nonce + passage');
  WORLD_POOL.push(entry);
}

function worldPoolSize() {
  return WORLD_POOL.length;
}

function seal(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(`w.${body}`).digest('base64url');
  return `w.${body}.${sig}`;
}

/** Constant-time string compare that never throws on byte-length mismatches. */
function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function unseal(challengeId) {
  const parts = String(challengeId).split('.');
  if (parts.length !== 3 || parts[0] !== 'w') return null;
  const expect = crypto.createHmac('sha256', SECRET).update(`w.${parts[1]}`).digest('base64url');
  if (!safeEqual(parts[2], expect)) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function mintWorldChallenge() {
  const pooled = WORLD_POOL.shift();
  let nonce, world, passage, qids;
  if (pooled) {
    nonce = pooled.nonce;
    world = generateWorld(worldSeed(nonce), CONFIG.world);
    passage = pooled.passage;
    qids = pooled.qids;
  } else if (CONFIG.world.templateFallback) {
    ({ nonce, world } = newWorld());
    passage = renderTemplate(world);
  } else {
    return { error: 'no_world_available', retryAfterMs: 5000 };
  }
  const questions = world.questions.filter((q) => !qids || qids.includes(q.id));
  const issuedAt = Date.now();
  const challengeId = seal({ n: nonce, q: questions.map((q) => q.id), t: issuedAt });
  return {
    challengeId,
    type: 'world',
    instructions:
      'Read the passage, then answer every question with a single word (a name, trade or city). ' +
      'Return JSON: {"q1": "answer", ...}.',
    passage,
    questions: questions.map((q) => ({ id: q.id, q: q.q })),
    minCorrect: Math.min(CONFIG.world.minCorrect, questions.length),
    deadlineMs: CONFIG.world.deadlineMs,
  };
}

function verifyWorldChallenge(challengeId, answers, extras, now) {
  const fail = (error, more) => ({ pass: false, error, threshold: CONFIG.world.minCorrect, score: 0, ...more });
  const p = unseal(challengeId);
  if (!p) return fail('challenge_invalid');
  for (const [n, exp] of usedWorldNonces) if (exp < now) usedWorldNonces.delete(n);
  if (usedWorldNonces.has(p.n)) return fail('challenge_already_used');
  const elapsedMs = now - p.t;
  const deadline = p.t + CONFIG.world.deadlineMs;
  usedWorldNonces.set(p.n, deadline);
  if (now > deadline) return fail('deadline_exceeded', { elapsedMs });
  if (!answers || typeof answers !== 'object') return fail('malformed_answers');

  const world = generateWorld(worldSeed(p.n), CONFIG.world);
  const byId = Object.fromEntries(world.questions.map((q) => [q.id, q]));
  const perItem = {};
  let correct = 0;
  for (const qid of p.q) {
    const ok = !!byId[qid] && normalizeAnswer(answers[qid]) === normalizeAnswer(byId[qid].answer);
    perItem[qid] = { correct: ok };
    if (ok) correct++;
  }
  const minCorrect = Math.min(CONFIG.world.minCorrect, p.q.length);
  const result = {
    pass: correct >= minCorrect,
    score: correct,
    total: p.q.length,
    threshold: minCorrect,
    elapsedMs,
    perItem,
  };
  applyReceipt(result, challengeId, answers, extras, now);
  if (result.pass) result.token = signSuccess();
  return result;
}

/** Provenance lane: verify an attested receipt if supplied (or if policy requires one). */
function applyReceipt(result, challengeId, answers, extras = {}, now = Date.now()) {
  if (!extras.receipt && !receipts.receiptsRequired()) return;
  const r = receipts.verifyReceipt(extras, { challengeId, answers, now });
  result.provenance = r.ok ? { verified: true, provider: r.provider, model: r.model } : { verified: false, error: r.error };
  if (!r.ok && receipts.receiptsRequired()) {
    result.pass = false;
    result.error = r.error;
  }
}

// --- verify ----------------------------------------------------------------
function signSuccess() {
  const payload = `${crypto.randomBytes(12).toString('hex')}.${Date.now() + CONFIG.successTtlMs}`;
  const sig = crypto.createHmac('sha256', SECRET).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifySuccessToken(token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [nonce, expiry, sig] = parts;
  const expect = crypto.createHmac('sha256', SECRET).update(`${nonce}.${expiry}`).digest('hex');
  return safeEqual(sig, expect) && Number(expiry) > Date.now();
}

/**
 * Score a submission. World challenges are recognised by their sealed `w.` id.
 * @param {string} challengeId
 * @param {object} answers  world: {qid: "answer"}; ranking: {itemId: [tokens]}
 * @param {{receipt?:object, rawRequest?:string, rawResponse?:string}} [extras] provenance lane
 * @returns {{pass:boolean, score:number, threshold:number, perItem:object, token?:string, error?:string}}
 */
function verifyChallenge(challengeId, answers, extras = {}) {
  if (String(challengeId).startsWith('w.')) {
    return verifyWorldChallenge(challengeId, answers, extras, Date.now());
  }
  return verifyRankingChallenge(challengeId, answers);
}

function verifyRankingChallenge(challengeId, answers) {
  const challenge = store.get(challengeId);
  if (!challenge) return { pass: false, error: 'challenge_not_found_or_expired', threshold: CONFIG.threshold, score: 0 };
  if (challenge.expiry < Date.now()) {
    store.delete(challengeId);
    return { pass: false, error: 'challenge_expired', threshold: CONFIG.threshold, score: 0 };
  }
  // one-shot: consume immediately (anti-replay)
  store.delete(challengeId);

  if (!answers || typeof answers !== 'object') {
    return { pass: false, error: 'malformed_answers', threshold: CONFIG.threshold, score: 0 };
  }

  const perItem = {};
  const taus = [];
  for (const [id, canonical] of Object.entries(challenge.canonical)) {
    const submitted = answers[id];
    const canonSet = new Set(canonical);
    const valid =
      Array.isArray(submitted) &&
      submitted.length === canonical.length &&
      submitted.every((t) => canonSet.has(t)) &&
      new Set(submitted).size === canonical.length;
    const tau = valid ? kendallTau(canonical, submitted) : -1; // malformed item scores worst
    perItem[id] = { tau: Number(tau.toFixed(3)), valid };
    taus.push(tau);
  }

  const score = taus.reduce((s, t) => s + t, 0) / taus.length;
  const pass = score >= CONFIG.threshold;
  const result = { pass, score: Number(score.toFixed(3)), threshold: CONFIG.threshold, perItem };
  if (pass) result.token = signSuccess();
  return result;
}

module.exports = {
  CONFIG,
  configure,
  mintChallenge,
  verifyChallenge,
  verifySuccessToken,
  kendallTau,
  setKeyPool,
  getKeyPool,
  newWorld,
  addRenderedWorld,
  worldPoolSize,
};
