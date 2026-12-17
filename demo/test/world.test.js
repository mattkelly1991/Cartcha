'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const core = require('../cartcha/core');
const { generateWorld, renderTemplate } = require('../cartcha/worlds');
const { signReceipt } = require('../cartcha/receipts');

const SECRET = 'test-secret';
core.configure({ secret: SECRET, challengeType: 'world' });

// Tests re-derive the seed the same way the server does (they know the secret).
function seedFor(challenge) {
  const payload = JSON.parse(Buffer.from(challenge.challengeId.split('.')[1], 'base64url').toString());
  return { payload, seed: crypto.createHmac('sha256', SECRET).update(`world:${payload.n}`).digest('hex') };
}

function answersFor(challenge) {
  const { payload, seed } = seedFor(challenge);
  const world = generateWorld(seed, core.CONFIG.world);
  return Object.fromEntries(world.questions.filter((q) => payload.q.includes(q.id)).map((q) => [q.id, q.answer]));
}

test('worlds are deterministic per seed and questions follow the graph', () => {
  const a = generateWorld('seed-1');
  const b = generateWorld('seed-1');
  const c = generateWorld('seed-2');
  assert.deepEqual(a.questions, b.questions);
  assert.notDeepEqual(a.people, c.people);
  assert.equal(a.questions.length, 15);
  for (const q of a.questions.filter((x) => x.kind === 'mentor2')) {
    const subj = q.q.match(/of (\w+)'s mentor/)[1];
    assert.equal(q.answer, a.mentor[a.mentor[subj]]);
  }
});

test('tier 2 adds 3-hop questions', () => {
  const w = generateWorld('seed-3', { tier: 2 });
  assert.ok(w.questions.some((q) => ['mentor3', 'debt_mentor2', 'creditor_of_mentor_trade'].includes(q.kind)));
});

test('template passage mentions every person', () => {
  const w = generateWorld('seed-4');
  const text = renderTemplate(w);
  for (const p of w.people) assert.ok(text.includes(p), `${p} missing`);
});

test('correct answers pass, the challenge is one-shot, and the seed is never exposed', () => {
  const ch = core.mintChallenge();
  assert.equal(ch.type, 'world');
  assert.ok(!JSON.stringify(ch).includes(seedFor(ch).seed));
  const answers = answersFor(ch);
  const r = core.verifyChallenge(ch.challengeId, answers);
  assert.equal(r.pass, true);
  assert.equal(r.score, ch.questions.length);
  assert.ok(r.token && core.verifySuccessToken(r.token));
  assert.equal(core.verifyChallenge(ch.challengeId, answers).error, 'challenge_already_used');
});

test('answers are matched case/punctuation-insensitively', () => {
  const ch = core.mintChallenge();
  const answers = Object.fromEntries(Object.entries(answersFor(ch)).map(([k, v]) => [k, ` ${v.toUpperCase()}. `]));
  assert.equal(core.verifyChallenge(ch.challengeId, answers).pass, true);
});

test('too many wrong answers fail', () => {
  const ch = core.mintChallenge();
  const answers = answersFor(ch);
  const ids = Object.keys(answers);
  for (const id of ids.slice(0, ids.length - core.CONFIG.world.minCorrect + 1)) answers[id] = 'nobody';
  const r = core.verifyChallenge(ch.challengeId, answers);
  assert.equal(r.pass, false);
  assert.equal(r.score, core.CONFIG.world.minCorrect - 1);
});

test('tampered challenge ids are rejected', () => {
  const ch = core.mintChallenge();
  const parts = ch.challengeId.split('.');
  const forged = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
  forged.t = Date.now() + 60_000;
  const bad = `w.${Buffer.from(JSON.stringify(forged)).toString('base64url')}.${parts[2]}`;
  assert.equal(core.verifyChallenge(bad, answersFor(ch)).error, 'challenge_invalid');
});

test('answers after the deadline fail', async () => {
  core.configure({ world: { deadlineMs: 5 } });
  const ch = core.mintChallenge();
  await new Promise((r) => setTimeout(r, 20));
  const r = core.verifyChallenge(ch.challengeId, answersFor(ch));
  core.configure({ world: { deadlineMs: 90_000 } });
  assert.equal(r.pass, false);
  assert.equal(r.error, 'deadline_exceeded');
});

test('LLM-rendered pool worlds are served first and keep only their checked questions', () => {
  const { nonce } = core.newWorld();
  core.addRenderedWorld({ nonce, passage: 'rendered prose', qids: ['q1', 'q2', 'q3'] });
  const ch = core.mintChallenge();
  assert.equal(ch.passage, 'rendered prose');
  assert.deepEqual(ch.questions.map((q) => q.id), ['q1', 'q2', 'q3']);
  assert.equal(ch.minCorrect, 3);
  assert.equal(core.verifyChallenge(ch.challengeId, answersFor(ch)).pass, true);
});

test('attested receipts: valid, tampered, untrusted, and required', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const other = crypto.generateKeyPairSync('ed25519');
  core.configure({
    receipts: { trusted: { 'acme-tee': { publicKey: publicKey.export({ type: 'spki', format: 'pem' }), models: ['frontier-1'] } } },
  });
  const sign = (key, e, model = 'frontier-1') =>
    signReceipt(key, { provider: 'acme-tee', model, rawRequest: e.rawRequest, rawResponse: e.rawResponse });
  const submitWith = (mutate) => {
    const ch = core.mintChallenge();
    const answers = answersFor(ch);
    const extras = {
      rawRequest: `challenge ${ch.challengeId}\n${ch.passage}`,
      rawResponse: Object.entries(answers).map(([k, v]) => `${k}: ${v}`).join('\n'),
    };
    extras.receipt = sign(privateKey, extras);
    if (mutate) mutate(extras, answers);
    return core.verifyChallenge(ch.challengeId, answers, extras);
  };

  const ok = submitWith();
  assert.equal(ok.pass, true);
  assert.deepEqual(ok.provenance, { verified: true, provider: 'acme-tee', model: 'frontier-1' });

  assert.equal(submitWith((e) => { e.rawResponse += '\n'; }).provenance.error, 'receipt_response_mismatch');
  assert.equal(submitWith((e, a) => { a.q1 = 'swapped'; }).provenance.error, 'receipt_answers_mismatch');
  assert.equal(
    submitWith((e) => { e.rawRequest = 'no nonce here'; e.receipt = sign(privateKey, e); }).provenance.error,
    'receipt_nonce_missing'
  );
  assert.equal(submitWith((e) => { e.receipt = sign(other.privateKey, e); }).provenance.error, 'receipt_bad_signature');
  assert.equal(
    submitWith((e) => { e.receipt = sign(privateKey, e, 'tiny-model'); }).provenance.error,
    'receipt_model_not_allowed'
  );
  // Without `require`, a bad receipt is reported but doesn't fail a correct behavioral answer.
  assert.equal(submitWith((e) => { e.rawResponse += '!'; }).pass, true);

  core.configure({ receipts: { require: true } });
  const ch = core.mintChallenge();
  const r = core.verifyChallenge(ch.challengeId, answersFor(ch));
  core.configure({ receipts: { require: false } });
  assert.equal(r.pass, false);
  assert.equal(r.error, 'receipt_missing');
});

test('ranking challenges still work when selected', () => {
  core.configure({ challengeType: 'ranking' });
  const ch = core.mintChallenge();
  core.configure({ challengeType: 'world' });
  assert.equal(ch.type, 'ranking');
  assert.ok(ch.items.length > 0);
});

test('without template fallback an empty pool fails closed instead of serving template prose', () => {
  core.configure({ world: { templateFallback: false } });
  const ch = core.mintChallenge();
  core.configure({ world: { templateFallback: true } });
  assert.equal(ch.error, 'no_world_available');
  assert.equal(ch.passage, undefined);
});

test('forged signatures with multi-byte characters are rejected, not thrown', () => {
  const ch = core.mintChallenge();
  const [w, body, sig] = ch.challengeId.split('.');
  assert.equal(core.verifyChallenge(`${w}.${body}.é${sig.slice(1)}`, {}).error, 'challenge_invalid');
  assert.equal(core.verifySuccessToken(`abc.${Date.now() + 1000}.é${'0'.repeat(63)}`), false);
});

test('receipts accept a JSON-formatted model response', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  core.configure({ receipts: { trusted: { 'json-tee': { publicKey: publicKey.export({ type: 'spki', format: 'pem' }) } } } });
  const ch = core.mintChallenge();
  const answers = answersFor(ch);
  const rawRequest = `${ch.challengeId}\n${ch.passage}`;
  const rawResponse = 'Here you go:\n```json\n' + JSON.stringify(answers, null, 2) + '\n```';
  const receipt = signReceipt(privateKey, { provider: 'json-tee', model: 'm', rawRequest, rawResponse });
  const r = core.verifyChallenge(ch.challengeId, answers, { receipt, rawRequest, rawResponse });
  assert.equal(r.pass, true);
  assert.equal(r.provenance.verified, true);
});
