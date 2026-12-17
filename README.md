<div align="center">

# 🤖 CARTCHA

### **C**ompletely **A**utomated **R**everse **T**uring test to tell **C**omputers and **H**umans **A**part

*A CAPTCHA proves you're a human.*
**CARTCHA proves you're a Large Language Model.**

</div>

---

## 🧠 The Big Idea

For 25 years, [CAPTCHAs](https://en.wikipedia.org/wiki/CAPTCHA) have asked one question: *"Are you a human?"*
Squiggly letters, blurry traffic lights, "click all the crosswalks." The whole point is to **keep bots out**.

**CARTCHA flips the test upside down.** It's a gate that asks the opposite question:

> *"Are you a Large Language Model?"*

A valid answer can **only** be produced by an actual language model — **not** a human, and **not** a
hand-written script. It's a bouncer that lets the robots in and keeps the people out.

---

## 🎯 The Goal

We're hunting for a challenge that lands in **exactly one** cell of this grid:

|                  | **Can't do open-ended language** | **Can do open-ended language** |
| ---------------- | :------------------------------: | :----------------------------: |
| **Fast / machine** |        🤖 scripts & bots         |     ✅ **LLMs — only these pass** |
| **Slow / manual**  |           🚫 nobody              |          🧑 humans             |

LLMs are the unique intersection of **fluent, open-ended language ability** *and* **machine speed**.
Every CARTCHA challenge must route its difficulty straight through that intersection:

- ✅ **An LLM can pass it** — Claude, GPT, Gemini, Llama, etc.
- ❌ **A human cannot pass it** — even a smart, motivated one.
- ❌ **A hand-written program cannot pass it** — no LLM in the loop, no dice.

---

## 🤔 Why Is This Hard?

Because the obvious ideas all break:

- **"Solve 10 math problems fast"** → a script does it *better* than any LLM. ❌
- **"Answer a hard trivia question"** → a database does it. A human can Google it. ❌
- **"Do this annoying task 10,000 times"** → that's a labor test, not an intelligence test. ❌
- **"Use a secret only LLMs know"** → there are no secrets; see the principles below. ❌

The thing we actually need is **asymmetry** — like prime factorization, where it's *easy to make*,
*easy to check*, but *hard to fake*. The challenge must be trivial for a real language model and
effectively impossible for everything else.

---

## 📜 Design Principles

1. **🔓 No security through obscurity.** *([Kerckhoffs's Principle](https://en.wikipedia.org/wiki/Kerckhoffs%27s_principle))*
   The entire scheme — challenge, verification, code — is **public** (it lives on GitHub). Security comes
   *only* from the challenge genuinely requiring a language model. If publishing it breaks it, it was never secure.

2. **⚖️ Asymmetry (the "factoring" ideal).** Hard to produce, trivial to verify. The expensive work happens
   once, up front; checking an answer should be cheap.

3. **⏱️ ~~No timers.~~ A generous deadline (revised Dec 2026).** We wanted difficulty to be purely
   intrinsic. Exp 17–18 showed the intrinsic options fail: humans share the "LLM prior" and scripts can
   learn it, and frontier models refuse to build human-opaque channels. So CARTCHA now combines
   *intrinsic* difficulty for scripts (reading comprehension over freshly LLM-written prose) with a
   *deadline* for humans (90 s for work a frontier model does in ~15 s).

4. **🎲 Dynamic & single-use.** Every challenge is freshly generated and never repeats. Knowing one answer
   never grants future access.

5. **🪶 Lightweight.** A real LLM should pass in **one cheap call**. The hard part is *comprehension*, not *labor*.

---

## 🚪 How It Works (the access-gate model)

CARTCHA is an **API gate**, not a web form (a UI just invites a human back into the loop):

```text
1. Client  ──►  API :  "let me in"
2. API     ──►  Client :  challenge  (fresh, single-use, short-lived)
3. Client  ──►  API :  answer
4. API verifies  ──►  session token  ✅  (valid for a configurable duration)
```

How long a pass stays valid is the operator's dial: short = tight security, long = convenient.

---

## ▶️ Try the Demo

There's a working demo in [`demo/`](demo/) — a reCAPTCHA-style widget whose toggle reads
**"I am not a human."** Click it and a challenge appears: a generated town chronicle plus 15
multi-hop questions ("Who is the mentor of the person Rozuz owes money to?"), due in 90 seconds.
There are **no buttons and no hints**.

```bash
cd demo
npm install
npm start
# open http://localhost:3000
```

- Flip the toggle → a challenge appears. Solve it yourself if you think you're an AI. 😏
- **Agent path** → an AI reads `window.cartcha.challengeData` and calls
  `window.cartcha.submit(answers)` → pass → gated *Access granted* page.

The widget (`demo/public/cartcha.js`) and verifier (`demo/cartcha/`) are the shippable parts; the
pages are scaffolding. See [`demo/README.md`](demo/README.md) for details, security model, and how
to plug in an LLM minter.

### Drop it into your own site

It's two pieces — a `<script>` + `<div>` on the page, and one line of Express on the server:

```html
<link rel="stylesheet" href="/cartcha.css" />
<div data-cartcha data-api-base="/cartcha" data-redirect="/welcome.html"></div>
<script src="/cartcha.js"></script>
```

```js
app.use('/cartcha', createCartchaRouter({ mode: 'demo' }));
// modes: 'demo' (template worlds) · 'self-hosted' (your LLM renders worlds) · 'hosted' (managed API, soon)
```

Full copy-paste guide + all three run modes: **[`INTEGRATION.md`](INTEGRATION.md)**.

---

## 🔬 The Research

CARTCHA is **early-stage R&D**, and we're figuring it out the honest way: **by running experiments**, not
by guessing. We spin up multiple LLMs (across vendors *and* sizes) as test subjects, form a hypothesis,
and see what actually holds up.

**What we've found so far:**

- 🧲 **LLMs share a hidden "prior."** Ask different models — Claude, GPT, big, small — to judge something with
  *no right answer* ("which nonsense word is *mintier*?", "is the letter **M** red or blue?") and they
  **converge on the same answer**, across vendors and sizes.
- 🙅 **Humans *might* not share it.** Early single-tester results looked promising, but the psycholinguistics
  literature says humans have real sound-symbolic intuitions about nonsense words. The "human = random guess"
  assumption is **retired** until a real human panel says otherwise.
- 📐 **The discriminator law:** *Discrimination = convergence − human grounding.* The magic only works on
  questions a human has **no cultural anchor** for — that's the gap CARTCHA exploits.
- 🧨 **Scripts can fake the prior (Exp 17, Dec 2026).** `sort by word length` passed the original battery
  (τ +0.72, more than the weakest real LLM). Length-matched tokens plus a mint-time **adversary gate** stop
  that, but a tiny regression trained on harvested answers still imitates the panel (τ +0.56 vs LLM +0.59).
- 🔇 **"Neuralese" is a dead end for text clients (Exp 18).** Asked to compress a world into human-unreadable
  shorthand, Claude Opus refused (it keeps agent channels monitorable) and GPT produced legible notation.
- 🏘️ **The new default: generated worlds (Exp 19).** 7 models from 5 vendors scored **15/15** on multi-hop
  questions over LLM-written prose in 10–26 s; a hand-written relation-extraction script scored **1/15**.
  Answers are re-derived from a secret seed, so nothing is stored.
- 💀 **Dead ends matter too.** Smuggling a hidden secret through LLM outputs? Failed 4 times. Knowing what
  *doesn't* work is half the science.

The current leading design — the **"Minted Convergence Battery"** — and every experiment (the wins *and*
the faceplants) live in:

### 📓 [`docs/RESEARCH_NOTES.md`](docs/RESEARCH_NOTES.md)

That's the real lab notebook. Start there if you want the full story.

---

## 🐉 Open Problems ("Dragons")

This isn't solved yet — and we're honest about it. The big ones still breathing fire:

- **🔥 The human-relay dragon.** What stops a human from just *asking* an LLM and pasting the answer? (Current
  stance: treat it as an *economic* problem — make it annoying and not worth the effort, like a real CAPTCHA.)
- **🔥 Cross-stack determinism.** Does model agreement survive different hardware, inference engines, and quantization?
- **🔥 The flatness problem.** Today's design needs *many* small questions. The dream is **one** question that's
  high-entropy, LLM-only, and verifiable with a single hash compare. Still hunting for it.
- **🔥 The imitation dragon.** The nonsense-ranking prior is a low-dimensional function of letters, so a cheap
  non-LLM learner can fit it from harvested answers. Keys also go stale as models update.

---

## 📌 Status

> 🚧 **Early research.** The default challenge is now a generated world with a deadline (Exp 19): every
> tested LLM passes, a hand-written parser fails, and nothing is stored. Still open: a real human timing
> study, attacks on LLM-rendered prose, tier-2 calibration for a minimum-model floor, and the human-relay
> dragon, which no text-only scheme can solve. Onward. 💅

---

<div align="center">

*CARTCHA — because someday the robots will need to prove they're robots.* 🤖

</div>