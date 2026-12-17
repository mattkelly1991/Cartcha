# CARTCHA Demo

A working **reverse-CAPTCHA**: a reCAPTCHA-style widget whose toggle reads **"I am not a human."**
Click it and you get a generated town chronicle plus 15 multi-hop questions with a 90-second deadline.
A frontier LLM answers in one call; a person can't read and cross-reference that fast, and hand-written
parsers fail on LLM-rendered prose (Exp 19).

## Run it

```bash
cd demo
npm install
npm start      # open http://localhost:3000
npm test       # world generation, stateless verify, deadline, replay, receipts
npm run attack # legacy ranking battery vs script baselines
```

On the page:

- Flip the **"I am not a human"** toggle and the challenge appears. **There are no buttons and no hints.**
- **Agent path:** an AI driving the browser reads `window.cartcha.challengeData` and calls
  `window.cartcha.submit({ q1: 'answer', ... })`. On pass you reach the gated success page.

## How it works

1. `POST /api/challenge` draws a fresh nonce. The world (30 people, trades, guilds, cities, mentor
   and debt relations) and its questions are derived from `HMAC(secret, nonce)`, then rendered as prose.
2. The solver answers each question with one word (a name, trade or city).
3. `POST /api/verify` re-derives the world from the nonce, so **no answers are stored**. It checks the
   deadline and one-shot use, and passes if at least `minCorrect` (default 13 of 15) answers are right.
4. A pass returns an HMAC-signed credential; the success page validates it via `/api/result`.
5. *(Optional)* The client can attach an **attested inference receipt** proving which model answered
   (see `cartcha/receipts.js` and INTEGRATION.md).

The research behind each choice is in [`../docs/RESEARCH_NOTES.md`](../docs/RESEARCH_NOTES.md):
Exp 17 (why the ranking primitive was retired as the default) and Exp 18–19 (why worlds).

## What's shippable vs demo

| Part | Role |
|------|------|
| `public/cartcha.js`, `public/cartcha.css` | **Shippable widget** |
| `cartcha/core.js` | **Shippable verifier** (mint, stateless world verify, ranking verify, HMAC tokens) |
| `cartcha/worlds.js` | Seeded world + question generator, demo template renderer |
| `cartcha/receipts.js` | Attested inference receipt verifier (prototype provenance lane) |
| `cartcha/providers/` | LLM world renderer (self-hosted), ranking minters |
| `cartcha/battery.json`, `cartcha/attacks.js` | Legacy ranking keys and their script-baseline gate |
| `scripts/attack.js` | `npm run attack` — every baseline vs the ranking key pool |
| `test/` | `npm test` |
| `public/index.html`, `public/success.html` | Demo scaffolding only |
| `server.js` | Demo host (mounts the verifier router at `/api`) |

## Run modes

Set `CARTCHA_MODE` (or pass `mode` to `createCartchaRouter`). All three expose the same routes.

| Mode | What it does | Config |
|------|--------------|--------|
| `demo` *(default)* | **Template-rendered** worlds. Zero config, no network. Templates are public, so a template-aware script passes (Exp 19: 13/15). For trying it out only. | — |
| `self-hosted` | Your LLM renders each world as varied prose and self-checks it. Use this for real traffic. | `CARTCHA_LLM_ENDPOINT`, `CARTCHA_LLM_KEY`, `CARTCHA_LLM_MODEL` |
| `hosted` | Managed CARTCHA API (pay-as-you-go, **coming soon**). Your server just proxies. | `CARTCHA_HOSTED_KEY` (`CARTCHA_HOSTED_URL` optional) |

### Self-hosted: LLM-rendered worlds

Copy `.env.example` → `.env` and set:

```
CARTCHA_MODE=self-hosted
CARTCHA_LLM_ENDPOINT=https://api.openai.com/v1/chat/completions   # any OpenAI-compatible URL
CARTCHA_LLM_KEY=sk-...
CARTCHA_LLM_MODEL=gpt-4o-mini
```

Each world costs two LLM calls at mint time (render, then self-check), and a pool of
`CARTCHA_WORLD_POOL` worlds is kept ready. Self-hosted never serves template prose: if no rendered world
is ready, `/challenge` returns `503` with `Retry-After`. Size the pool for your traffic bursts.

### Hosted: managed API

```
CARTCHA_MODE=hosted
CARTCHA_HOSTED_KEY=ck_live_...
```

The managed endpoint isn't live yet, so `hosted` mode currently returns `502 hosted_unavailable`.
See `cartcha/hosted.js`.

## Tuning

`cartcha/core.js` → `CONFIG.world`: `deadlineMs` (90 s), `minCorrect` (13), `questions` (15), `people`
(30), and `tier` (2 adds 3-hop questions to raise the minimum-model bar). In Exp 19 every panel model,
including Haiku and GPT Luna, scored 15/15, so tier 1 is not a model-size filter. Answers come from
small sets (5 trades, 4 cities, 30 names), so a random guesser needs ≥13/15 and essentially never passes.

Set `CARTCHA_CHALLENGE=ranking` for the legacy nonsense-ranking challenge (5 keys, θ=0.4; a random
guesser passes 1 in 187, and a learned imitator can do much better; Exp 17).
