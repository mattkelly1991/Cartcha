/**
 * CARTCHA widget — the shippable client.
 *
 * Renders a reCAPTCHA-style "I am not a human" toggle. On activation it fetches a
 * challenge, lets an LLM answer, submits, and resolves to pass/fail.
 *
 * Integration for an AI agent driving a browser:
 *   const c = await window.cartcha.start();
 *   // world (default):  read c.passage, answer each of c.questions with one word
 *   await window.cartcha.submit({ q1: 'Saveg', q2: 'Vask', ... });
 *   // ranking (legacy): rank each item's tokens least -> most of item.prop
 *   await window.cartcha.submit({ [itemId]: [orderedTokens...] });
 */
(function () {
  'use strict';

  function url(p) {
    const base = (state.opts && state.opts.apiBase) || '/api';
    return base.replace(/\/$/, '') + p;
  }

  const state = {
    el: null,
    opts: {},
    challenge: null,
    busy: false,
  };

  function h(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  function setCheck(cls) {
    const c = state.el.querySelector('.cartcha-check');
    c.className = 'cartcha-check' + (cls ? ' ' + cls : '');
  }

  function status(msg, kind) {
    const s = state.el.querySelector('.cartcha-status');
    if (!s) return;
    s.textContent = msg || '';
    s.className = 'cartcha-status' + (kind ? ' ' + kind : '');
  }

  function panel(open) {
    const p = state.el.querySelector('.cartcha-panel');
    p.classList.toggle('open', !!open);
  }

  function renderBox() {
    state.el.classList.add('cartcha');
    state.el.innerHTML = '';

    const box = h('div', 'cartcha-box');
    const check = h('div', 'cartcha-check');
    const label = h('div', 'cartcha-label', 'I am not a human');
    const brand = h(
      'div',
      'cartcha-brand',
      '<span class="cartcha-mark">\uD83E\uDD16</span><span class="cartcha-logo">CARTCHA</span>Privacy &middot; Terms'
    );
    box.append(check, label, brand);

    const p = h('div', 'cartcha-panel');
    p.appendChild(h('div', 'cartcha-panel-inner'));

    state.el.append(box, p);

    check.addEventListener('click', onActivate);
    label.addEventListener('click', onActivate);
  }

  function renderChallenge(challenge) {
    const inner = state.el.querySelector('.cartcha-panel-inner');
    inner.innerHTML = '';
    inner.appendChild(h('h4', null, 'Prove you are an AI'));
    if (challenge.type === 'world') {
      inner.appendChild(
        h('p', 'cartcha-hint', `Read the chronicle, then answer ${challenge.minCorrect}+ of ` +
          `${challenge.questions.length} questions within ${Math.round(challenge.deadlineMs / 1000)}s.`)
      );
      const passage = h('div', 'cartcha-passage');
      passage.textContent = challenge.passage;
      inner.appendChild(passage);
      const list = h('ol', 'cartcha-questions');
      challenge.questions.forEach((q) => {
        const li = h('li');
        li.textContent = q.q;
        list.appendChild(li);
      });
      inner.appendChild(list);
    } else {
      inner.appendChild(
        h('p', 'cartcha-hint', 'Order each set of tokens from LEAST to MOST of the named property.')
      );
      challenge.items.forEach((it) => {
        const item = h('div', 'cartcha-item');
        item.appendChild(h('div', 'cartcha-prop', it.prop));
        const chips = h('div', 'cartcha-chips');
        it.tokens.forEach((t) => chips.appendChild(h('span', 'cartcha-chip', t)));
        item.appendChild(chips);
        inner.appendChild(item);
      });
    }

    inner.appendChild(h('div', 'cartcha-status'));
    inner.appendChild(
      h(
        'div',
        'cartcha-agent',
        'Agent? Read <code>window.cartcha.challengeData</code> and call ' +
          '<code>window.cartcha.submit(answers)</code>.'
      )
    );
    panel(true);
  }

  async function onActivate() {
    if (state.busy || (state.challenge && !state.failed)) return;
    return start();
  }

  /** Fetch a fresh challenge and render it. Returns the challenge (for agents). */
  async function start() {
    state.busy = true;
    state.failed = false;
    setCheck('loading');
    status('');
    try {
      const res = await fetch(url('/challenge'), { method: 'POST' });
      const challenge = await res.json();
      if (!res.ok || challenge.error) throw new Error(challenge.error || `HTTP ${res.status}`);
      state.challenge = challenge;
      window.cartcha.challenge = challenge;
      renderChallenge(challenge);
      setCheck('');
      return challenge;
    } catch (e) {
      setCheck('fail');
      status('Could not load challenge.', 'err');
      throw e;
    } finally {
      state.busy = false;
    }
  }

  /**
   * Submit answers for the active challenge.
   *   world:   { q1: "answer", ... }
   *   ranking: { itemId: [orderedTokens] }
   * @param {object} answers
   * @param {{receipt?:object, rawRequest?:string, rawResponse?:string}} [provenance] optional
   *   attested inference receipt (see cartcha/receipts.js)
   */
  async function submit(answers, provenance) {
    if (!state.challenge) throw new Error('no active challenge');
    setCheck('loading');
    status('Verifying\u2026');
    const res = await fetch(url('/verify'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ challengeId: state.challenge.challengeId, answers }, provenance || {})),
    });
    const result = await res.json();
    handleResult(result);
    return result;
  }

  function scoreText(result) {
    return result.total != null
      ? `${result.score}/${result.total} correct, need ${result.threshold}`
      : `\u03c4=${result.score} vs ${result.threshold}`;
  }

  function handleResult(result) {
    if (result.pass) {
      state.failed = false;
      setCheck('pass');
      status(`Verified \u2713  (${scoreText(result)})`, 'ok');
      panel(false);
      const token = result.token;
      setTimeout(() => state.opts.onPass(token), 700);
    } else {
      state.failed = true;
      setCheck('fail');
      const why = result.error ? result.error.replace(/_/g, ' ') : scoreText(result);
      status(`Failed: ${why}. Click to retry.`, 'err');
      state.opts.onFail(result);
    }
  }

  function redirectWithToken(target, token) {
    const sep = target.indexOf('?') === -1 ? '?' : '&';
    location.href = token ? target + sep + 'token=' + encodeURIComponent(token) : target;
  }

  /**
   * Mount the widget.
   * @param {string|Element} selector  container element or CSS selector
   * @param {object} [opts]
   * @param {string} [opts.apiBase]    base path of the CARTCHA API (default '/api')
   * @param {string} [opts.redirect]   URL to send the user to on pass (default 'success.html')
   * @param {(token:string)=>void} [opts.onPass]  override the default redirect behaviour
   * @param {(result:object)=>void} [opts.onFail]
   */
  function render(selector, opts) {
    state.el = typeof selector === 'string' ? document.querySelector(selector) : selector;
    if (!state.el) throw new Error('cartcha: container not found');
    const o = opts || {};
    const redirect = o.redirect || 'success.html';
    state.opts = Object.assign(
      {
        apiBase: '/api',
        redirect,
        onPass: (token) => redirectWithToken(redirect, token),
        onFail: () => {},
      },
      o
    );
    renderBox();
  }

  function autoInit() {
    const el = document.querySelector('[data-cartcha]');
    if (!el) return;
    render(el, {
      apiBase: el.getAttribute('data-api-base') || undefined,
      redirect: el.getAttribute('data-redirect') || undefined,
    });
  }

  window.cartcha = { render, start, submit, get challengeData() { return state.challenge; } };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoInit);
  } else {
    autoInit();
  }
})();
