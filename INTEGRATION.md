# Integrating CARTCHA

Two pieces. Wire them up, fill in three blanks, done.

- **A. The widget** → drop into any page (one `<script>` + one `<div>`).
- **B. The endpoint** → mount into your server (one line of Express).

The only things you ever *need* to fill in:

| Blank | Where | What |
|-------|-------|------|
| **LLM endpoint** | server | Any OpenAI-compatible `/chat/completions` URL (optional — renders worlds as prose; without it you get demo-grade template worlds) |
| **LLM token** | server | API key for that endpoint |
| **Success redirect** | widget | Where to send a verified visitor (`data-redirect`) |

---

## A. Add the widget to your site

Copy `cartcha.css` and `cartcha.js` (from `demo/public/`) into your site, then:

```html
<link rel="stylesheet" href="/cartcha.css" />

<!-- The widget auto-mounts onto any element with data-cartcha. -->
<div data-cartcha
     data-api-base="/cartcha"
     data-redirect="/welcome.html"></div>

<script src="/cartcha.js"></script>
```

That's it. `data-api-base` is where your server mounted the endpoint (step B);
`data-redirect` is where a passing visitor lands (the success token is appended as
`?token=...`).

### Prefer JS config?

```html
<div id="gate"></div>
<script src="/cartcha.js"></script>
<script>
  window.cartcha.render('#gate', {
    apiBase: '/cartcha',
    redirect: '/welcome.html',
    onPass: (token) => { /* do your own thing with the token */ },
    onFail: (result) => { console.log('nope', result.score) },
  });
</script>
```

### How does an AI actually solve it?

The widget shows the challenge and exposes it for an automated agent. The default **world**
challenge is a generated town chronicle plus ~15 multi-hop questions, answered before a deadline:

```js
const c = window.cartcha.challengeData;
// { challengeId, type: 'world', passage, questions: [{id, q}], minCorrect, deadlineMs }
await window.cartcha.submit({ q1: 'Saveg', q2: 'Vask', /* ... one word per question */ });
```

A frontier LLM answers in one call in ~10–30 s. A person reading 900 words and chasing 15
multi-hop lookups takes far longer than the 90 s deadline, and hand-written parsers fail on
LLM-rendered prose (Exp 19). The legacy **ranking** challenge (`challengeType: 'ranking'`) uses
`{ [itemId]: [orderedTokens] }` instead.

> **Honest limits:** a human who pastes the challenge into ChatGPT passes; that's true of every
> text-only scheme. Demo mode renders worlds from public templates, so a template-aware script
> can pass it. Use `self-hosted` for LLM-rendered prose.

---

## B. Add the endpoint to your server

```bash
npm install express
```

```js
const express = require('express');
const { createCartchaRouter } = require('./cartcha/router'); // from demo/cartcha/

const app = express();
app.use('/cartcha', createCartchaRouter({ mode: 'demo' }));   // pick a mode (below)
app.listen(3000);
```

This mounts the same three routes in **every** mode:

| Method & path | Purpose |
|---------------|---------|
| `POST /cartcha/challenge` | mint a challenge |
| `POST /cartcha/verify` | score a submission → `{ pass, score, token? }` |
| `GET  /cartcha/result?token=` | validate a success token → `{ valid }` |

### Pick a run mode

The widget and routes never change — only where the minting/scoring happens.

#### 1. `demo` — zero config

```js
app.use('/cartcha', createCartchaRouter({ mode: 'demo' }));
```
Template-rendered worlds (or the built-in ranking battery). No network, no LLM, no key. Great for
kicking the tyres, **not** for real traffic: templates are public and scriptable.

#### 2. `self-hosted` — bring your own LLM

```js
app.use('/cartcha', createCartchaRouter({
  mode: 'self-hosted',
  secret: process.env.CARTCHA_SECRET,           // set a long random value!
  llm: {
    endpoint: process.env.CARTCHA_LLM_ENDPOINT, // any OpenAI-compatible /chat/completions URL
    key:      process.env.CARTCHA_LLM_KEY,
    model:    process.env.CARTCHA_LLM_MODEL,     // e.g. gpt-4o-mini
  },
}));
```
CARTCHA uses **your** LLM to render each world as varied prose, then has it re-answer the
questions from that prose and drops any question the render garbled. A small pool is kept warm
(`CARTCHA_WORLD_POOL`). Nothing leaves your server except calls to your own endpoint. If no rendered
world is ready (LLM down, or the pool drained by a burst), `/challenge` answers **503 + Retry-After**
rather than serving scriptable template prose.

#### 3. `hosted` — managed CARTCHA API *(pay-as-you-go, coming soon)*

```js
app.use('/cartcha', createCartchaRouter({
  mode: 'hosted',
  hosted: { key: process.env.CARTCHA_HOSTED_KEY },   // url defaults to the managed API
}));
```
Zero ops: bring an API key and we run the LLM, the battery, and the scoring. Your server just
proxies. *(The managed endpoint isn't live yet — until then `hosted` mode returns a clear
`502 hosted_unavailable`.)*

> Mode can also be set with `CARTCHA_MODE=demo|self-hosted|hosted` in the environment. If you
> omit `mode`, it's inferred: a hosted key → `hosted`, an `llm` block → `self-hosted`, else `demo`.

### Gate your own pages with the token

On pass, `verify` returns a one-time `token`. Trust it by validating server-side:

```js
const res = await fetch('http://localhost:3000/cartcha/result?token=' + token);
const { valid } = await res.json();
if (valid) { /* grant access */ }
```

---

## Configuration reference (all optional)

`createCartchaRouter(options)`:

| Option | Default | Meaning |
|--------|---------|---------|
| `mode` | `demo` (inferred) | `demo` · `self-hosted` · `hosted` |
| `secret` | random per-process | HMAC secret for challenge ids, world seeds and success tokens — **set this in production** |
| `llm` | — | self-hosted: `{ endpoint, key, model }` for your renderer/minter |
| `hosted` | — | hosted: `{ url?, key }` for the managed API |
| `challengeType` | `world` | `world` · `ranking` (legacy) |
| `world.deadlineMs` | `90000` | answers after this are rejected |
| `world.minCorrect` | `13` | correct answers needed (of 15) |
| `world.tier` | `1` | `2` adds 3-hop questions to raise the minimum-model bar |
| `world.people` / `world.questions` | `30` / `15` | world size |
| `receipts` | — | `{ trusted: { providerId: { publicKey, models? } }, require? }` — see below |
| `threshold` | `0.4` | ranking: pass if mean Kendall-τ ≥ this |
| `itemsPerChallenge` | `6` | ranking: keys per challenge |
| `onReady` | — | callback `({ mode, minter, count })` when ready |

All of these can also be supplied via environment variables — see `.env.example`.

### Optional: attested inference receipts (prototype)

A behavioral pass shows *something that reasons like a capable LLM answered*. A receipt adds
*an allowlisted inference provider signed that THIS model produced THIS response to a request
containing THIS challenge*. Configure trusted provider keys (Ed25519, PEM):

```js
createCartchaRouter({
  receipts: {
    trusted: { 'acme-tee': { publicKey: fs.readFileSync('acme.pub.pem', 'utf8'), models: ['frontier-1'] } },
    require: false, // true = reject submissions without a valid receipt
  },
});
```

The client then submits `{ challengeId, answers, receipt, rawRequest, rawResponse }`. The server
checks the signature, that `rawRequest` hashes to the receipt and contains the `challengeId`, and
that `rawResponse` hashes to the receipt and contains exactly the submitted answers. The result
gains `provenance: { verified, provider, model }`. The receipt format is CARTCHA's own (see
`cartcha/receipts.js`); real TEE gateways need a small adapter.

> ⚠️ **Security:** answers never reach the client (they're re-derived from a secret seed at
> verify time), challenges are one-shot and deadline-bound, and tokens are HMAC-signed. No
> text-only scheme can tell an autonomous agent from a human relaying through an allowed model;
> receipts prove *which model answered*, not *who asked*. See `docs/RESEARCH_NOTES.md` §9.3–9.5.
