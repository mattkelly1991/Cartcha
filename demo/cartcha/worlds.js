/**
 * CARTCHA worlds — the "compressed relational world" challenge (Exp 19).
 *
 * A world is a small town of invented people with attributes (trade, guild, city) and two
 * relations (mentor -> apprentice, debtor -> creditor). Everything — people, facts, questions
 * and answers — is derived deterministically from a seed, so the server never stores answers:
 * it re-derives them from the seed at verify time.
 *
 * The facts are then RENDERED as prose. Production renders with an LLM (varied phrasing that a
 * hand-written parser can't follow; Exp 19: regex extractor scored 1/15, every LLM 15/15).
 * The built-in template renderer is for demo mode only: its templates are public, so a script
 * targeted at them could parse the prose.
 */
'use strict';

const crypto = require('crypto');

const CONSONANTS = 'bdfgklmnprstvz';
const VOWELS = 'aeiou';
const GUILDS = ['Ember', 'Tide', 'Thorn'];
const CITIES = ['Vask', 'Oru', 'Pell', 'Drun'];
const TRADES = ['baker', 'smith', 'scribe', 'tanner', 'brewer'];

/** Deterministic PRNG (sfc32) seeded from SHA-256(seed). */
function rngFromSeed(seed) {
  const h = crypto.createHash('sha256').update(String(seed)).digest();
  let a = h.readUInt32LE(0), b = h.readUInt32LE(4), c = h.readUInt32LE(8), d = h.readUInt32LE(12);
  const next = () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    const t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    const r = (t + d) | 0;
    c = (c + r) | 0;
    return (r >>> 0) / 4294967296;
  };
  for (let i = 0; i < 12; i++) next();
  return {
    float: next,
    int: (n) => Math.floor(next() * n),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    shuffle(arr) {
      const x = arr.slice();
      for (let i = x.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [x[i], x[j]] = [x[j], x[i]];
      }
      return x;
    },
  };
}

function makeName(rng, used) {
  for (;;) {
    let n = '';
    for (let i = 0; i < 5; i++) n += rng.pick(i % 2 === 0 ? CONSONANTS : VOWELS);
    n = n[0].toUpperCase() + n.slice(1);
    if (!used.has(n)) {
      used.add(n);
      return n;
    }
  }
}

const KINDS_TIER1 = ['mentor2', 'debt_mentor', 'mentee_samecity', 'creditor_otherguild', 'mentor_trade', 'mentor_debt_city', 'city_guild_mentor'];
const KINDS_TIER2 = ['mentor3', 'debt_mentor2', 'creditor_of_mentor_trade'];

/**
 * Build a world and its question bank from a seed.
 * @param {string} seed
 * @param {{people?:number, questions?:number, tier?:1|2}} [opts]
 */
function generateWorld(seed, opts = {}) {
  const N = opts.people || 30;
  const Q = opts.questions || 15;
  const tier = opts.tier || 1;
  const rng = rngFromSeed(seed);
  const used = new Set();
  const people = Array.from({ length: N }, () => makeName(rng, used));
  const attr = {};
  for (const p of people) attr[p] = { trade: rng.pick(TRADES), guild: rng.pick(GUILDS), city: rng.pick(CITIES) };
  const order = rng.shuffle(people);
  const mentor = {};
  for (let i = 1; i < order.length; i++) mentor[order[i]] = order[Math.max(0, i - 4) + rng.int(Math.min(4, i))];
  const debt = {};
  for (const p of people) {
    const others = people.filter((q) => q !== p);
    debt[p] = rng.pick(others);
  }
  const mentees = (p) => people.filter((q) => mentor[q] === p);
  const uniq = (xs) => (xs.length === 1 ? xs[0] : null);

  const cands = [];
  const add = (kind, q, answer) => cands.push({ kind, q, answer });
  for (const p of people) {
    const m = mentor[p];
    if (m && mentor[m]) add('mentor2', `Who is the mentor of ${p}'s mentor?`, mentor[m]);
    if (mentor[debt[p]]) add('debt_mentor', `Who is the mentor of the person ${p} owes money to?`, mentor[debt[p]]);
    let a = uniq(mentees(p).filter((q) => attr[q].city === attr[p].city));
    if (a) add('mentee_samecity', `Which of ${p}'s apprentices lives in the same city as ${p}?`, a);
    a = uniq(people.filter((q) => debt[q] === p && attr[q].guild !== attr[p].guild));
    if (a) add('creditor_otherguild', `Who owes money to ${p} but belongs to a different guild than ${p}?`, a);
    if (m) add('mentor_trade', `What is the trade of ${p}'s mentor?`, attr[m].trade);
    if (m) add('mentor_debt_city', `In which city does the person that ${p}'s mentor owes money to live?`, attr[debt[m]].city);
    if (tier >= 2) {
      if (m && mentor[m] && mentor[mentor[m]]) add('mentor3', `Who is the mentor of the mentor of ${p}'s mentor?`, mentor[mentor[m]]);
      const c = debt[p];
      if (mentor[c] && mentor[mentor[c]]) add('debt_mentor2', `Who is the mentor of the mentor of the person ${p} owes money to?`, mentor[mentor[c]]);
      a = uniq(people.filter((q) => debt[q] === m));
      if (m && a) add('creditor_of_mentor_trade', `What is the trade of the only person who owes money to ${p}'s mentor?`, attr[a].trade);
    }
  }
  for (const c of CITIES) {
    for (const g of GUILDS) {
      const a = uniq(people.filter((q) => attr[q].city === c && attr[q].guild === g && mentees(q).length));
      if (a) add('city_guild_mentor', `Which member of the ${g} guild living in ${c} has at least one apprentice?`, a);
    }
  }

  // Balanced question bank: round-robin over kinds so each challenge mixes reasoning types.
  const kinds = tier >= 2 ? KINDS_TIER2.concat(KINDS_TIER1) : KINDS_TIER1;
  const byKind = Object.fromEntries(kinds.map((k) => [k, rng.shuffle(cands.filter((c) => c.kind === k))]));
  const questions = [];
  for (let round = 0; questions.length < Q && round < N; round++) {
    for (const k of kinds) {
      if (questions.length >= Q) break;
      const c = byKind[k][round];
      if (c) questions.push({ id: `q${questions.length + 1}`, ...c });
    }
  }

  const facts = [];
  for (const p of people) facts.push({ type: 'attr', who: p, ...attr[p] });
  for (const [a, m] of Object.entries(mentor)) facts.push({ type: 'mentor', mentor: m, mentee: a });
  for (const [d, c] of Object.entries(debt)) facts.push({ type: 'debt', debtor: d, creditor: c });

  return { seed, people, attr, mentor, debt, facts, questions };
}

// --- demo renderer (templates are public; see header) ------------------------
const T = {
  attr: [
    (f) => `${f.who} is a ${f.trade} of the ${f.guild} guild who lives in ${f.city}.`,
    (f) => `${f.who}, a ${f.guild} guild ${f.trade}, makes a home in ${f.city}.`,
    (f) => `In ${f.city} lives ${f.who}, who works as a ${f.trade} for the ${f.guild} guild.`,
    (f) => `The ${f.guild} guild counts ${f.who} among its ${f.trade}s; ${f.who} resides in ${f.city}.`,
  ],
  mentor: [
    (f) => `${f.mentor} is the mentor of ${f.mentee}.`,
    (f) => `${f.mentee} studied under ${f.mentor}.`,
    (f) => `${f.mentor} took ${f.mentee} on as an apprentice.`,
    (f) => `It was ${f.mentor} who trained ${f.mentee}.`,
    (f) => `${f.mentee} learned the craft from ${f.mentor}.`,
  ],
  debt: [
    (f) => `${f.debtor} owes money to ${f.creditor}.`,
    (f) => `${f.creditor} is still owed money by ${f.debtor}.`,
    (f) => `${f.debtor} has an unpaid loan from ${f.creditor}.`,
    (f) => `${f.debtor} is in debt to ${f.creditor}.`,
    (f) => `${f.creditor} once lent money to ${f.debtor}, and it has not been repaid.`,
  ],
};

function renderTemplate(world) {
  const rng = rngFromSeed(`${world.seed}:render`);
  const sentences = rng.shuffle(world.facts).map((f) => rng.pick(T[f.type])(f));
  const paras = [];
  for (let i = 0; i < sentences.length; i += 9) paras.push(sentences.slice(i, i + 9).join(' '));
  return paras.join('\n\n');
}

function normalizeAnswer(s) {
  return String(s == null ? '' : s).trim().toLowerCase().replace(/[^a-z]/g, '');
}

module.exports = { generateWorld, renderTemplate, normalizeAnswer, rngFromSeed, GUILDS, CITIES, TRADES };
