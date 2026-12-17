/**
 * Attested inference receipts — PROTOTYPE provenance lane (RESEARCH_NOTES §9.3).
 *
 * A behavioral pass proves "something that reasons like a capable LLM answered". A receipt
 * adds "an allowlisted provider says THIS model produced THIS response to a request that
 * contained THIS challenge". The pattern follows TEE inference gateways that sign request and
 * response body hashes. The receipt format below is CARTCHA's own (no vendor emits it today);
 * adapting a real gateway means mapping its receipt fields onto it.
 *
 * Receipt (all hashes are lowercase hex SHA-256):
 *   { v: 1, provider, model, requestHash, responseHash, issuedAt, signature }
 *   signature = base64 Ed25519 over canonicalJSON(receipt without `signature`)
 *
 * The client submits { receipt, rawRequest, rawResponse } alongside its answers. We check:
 *   1. provider is trusted, signature verifies under its key, model is allowlisted
 *   2. sha256(rawRequest) === requestHash AND rawRequest contains the challengeId (freshness)
 *   3. sha256(rawResponse) === responseHash AND the answers parsed from rawResponse equal
 *      the submitted answers (the client can't swap in different answers)
 *
 * What it does NOT stop: a human (or script) who calls an allowed model themselves. It binds
 * the answer to a real model call, not to an autonomous agent.
 */
'use strict';

const crypto = require('crypto');
const { normalizeAnswer } = require('./worlds');

const STATE = { trusted: {}, require: false, maxAgeMs: 10 * 60 * 1000 };

/**
 * @param {{trusted?: Record<string,{publicKey:string, models?:string[]}>, require?:boolean, maxAgeMs?:number}} opts
 *   publicKey: PEM (SPKI) Ed25519 public key.
 */
function configureReceipts(opts = {}) {
  if (opts.trusted) {
    STATE.trusted = {};
    for (const [id, t] of Object.entries(opts.trusted)) {
      STATE.trusted[id] = { key: crypto.createPublicKey(t.publicKey), models: t.models || null };
    }
  }
  if (opts.require != null) STATE.require = !!opts.require;
  if (opts.maxAgeMs != null) STATE.maxAgeMs = Number(opts.maxAgeMs);
  return { require: STATE.require, providers: Object.keys(STATE.trusted) };
}

function receiptsRequired() {
  return STATE.require;
}

function canonicalJSON(v) {
  if (Array.isArray(v)) return `[${v.map(canonicalJSON).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonicalJSON(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

/** Parse answers from a raw model response: a JSON object of q* keys, else `q1: answer` lines. */
function parseAnswers(raw) {
  const text = String(raw);
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try {
      const obj = JSON.parse(text.slice(start, end + 1));
      const out = {};
      for (const [k, v] of Object.entries(obj)) if (/^q\d+$/i.test(k)) out[k.toLowerCase()] = String(v);
      if (Object.keys(out).length) return out;
    } catch {
      // not JSON; fall through to the line format
    }
  }
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*[`*]*(q\d+)[`*]*\s*[:=-]\s*(.+?)\s*$/i);
    if (m) out[m[1].toLowerCase()] = m[2];
  }
  return out;
}

/**
 * @returns {{ok:true, provider:string, model:string} | {ok:false, error:string}}
 */
function verifyReceipt({ receipt, rawRequest, rawResponse }, { challengeId, answers, now = Date.now() }) {
  if (!receipt || typeof receipt !== 'object') return { ok: false, error: 'receipt_missing' };
  const { signature, ...body } = receipt;
  const trust = STATE.trusted[body.provider];
  if (!trust) return { ok: false, error: 'receipt_untrusted_provider' };
  if (trust.models && !trust.models.includes(body.model)) return { ok: false, error: 'receipt_model_not_allowed' };
  let sigOk = false;
  try {
    sigOk = crypto.verify(null, Buffer.from(canonicalJSON(body)), trust.key, Buffer.from(String(signature), 'base64'));
  } catch {
    sigOk = false;
  }
  if (!sigOk) return { ok: false, error: 'receipt_bad_signature' };
  if (!(Number(body.issuedAt) <= now && now - Number(body.issuedAt) <= STATE.maxAgeMs)) {
    return { ok: false, error: 'receipt_stale' };
  }
  if (typeof rawRequest !== 'string' || sha256(rawRequest) !== body.requestHash) {
    return { ok: false, error: 'receipt_request_mismatch' };
  }
  if (!rawRequest.includes(challengeId)) return { ok: false, error: 'receipt_nonce_missing' };
  if (typeof rawResponse !== 'string' || sha256(rawResponse) !== body.responseHash) {
    return { ok: false, error: 'receipt_response_mismatch' };
  }
  const parsed = parseAnswers(rawResponse);
  for (const [qid, a] of Object.entries(answers || {})) {
    if (normalizeAnswer(parsed[qid]) !== normalizeAnswer(a)) return { ok: false, error: 'receipt_answers_mismatch' };
  }
  return { ok: true, provider: body.provider, model: body.model };
}

/** Test/demo helper: sign a receipt as a provider would. Never used on the verify path. */
function signReceipt(privateKey, { provider, model, rawRequest, rawResponse, issuedAt = Date.now() }) {
  const body = { v: 1, provider, model, requestHash: sha256(rawRequest), responseHash: sha256(rawResponse), issuedAt };
  const signature = crypto.sign(null, Buffer.from(canonicalJSON(body)), privateKey).toString('base64');
  return { ...body, signature };
}

module.exports = { configureReceipts, receiptsRequired, verifyReceipt, signReceipt, parseAnswers, canonicalJSON };
