"""Exp 19 generator: a seeded 30-person world with multi-hop questions whose answers are computed in code."""
import hashlib, json, random, sys

SEED = sys.argv[1] if len(sys.argv) > 1 else "exp19-pilot"
rng = random.Random(int(hashlib.sha256(SEED.encode()).hexdigest(), 16))
C = list("bdfgklmnprstvz"); V = list("aeiou")
GUILDS = ["Ember", "Tide", "Thorn"]
CITIES = ["Vask", "Oru", "Pell", "Drun"]
TRADES = ["baker", "smith", "scribe", "tanner", "brewer"]
N = 30


def make_name(used):
    while True:
        n = "".join(rng.choice(C if i % 2 == 0 else V) for i in range(5)).capitalize()
        if n not in used:
            used.add(n); return n


used = set()
people = [make_name(used) for _ in range(N)]
guild = {p: rng.choice(GUILDS) for p in people}
city = {p: rng.choice(CITIES) for p in people}
trade = {p: rng.choice(TRADES) for p in people}
mentor = {}
order = people[:]; rng.shuffle(order)
for i, p in enumerate(order[1:], 1):
    mentor[p] = rng.choice(order[max(0, i - 4):i])  # tree, depth grows
debt = {p: rng.choice([q for q in people if q != p]) for p in people}
mentees = {p: [q for q in people if mentor.get(q) == p] for p in people}

facts = []
for p in people:
    facts.append({"type": "attr", "who": p, "guild": guild[p], "city": city[p], "trade": trade[p]})
for p, m in mentor.items():
    facts.append({"type": "mentor", "mentor": m, "mentee": p})
for p, q in debt.items():
    facts.append({"type": "debt", "debtor": p, "creditor": q})


def uniq(xs):
    return xs[0] if len(xs) == 1 else None


cands = []
for p in people:
    m = mentor.get(p)
    if m and m in mentor:
        cands.append(("mentor2", f"Who is the mentor of {p}'s mentor?", mentor[m]))
    if debt[p] in mentor:
        cands.append(("debt_mentor", f"Who is the mentor of the person {p} owes money to?", mentor[debt[p]]))
    a = uniq([q for q in mentees[p] if city[q] == city[p]])
    if a:
        cands.append(("mentee_samecity", f"Which of {p}'s apprentices lives in the same city as {p}?", a))
    a = uniq([q for q in people if debt[q] == p and guild[q] != guild[p]])
    if a:
        cands.append(("creditor_otherguild", f"Who owes money to {p} but belongs to a different guild than {p}?", a))
    if m:
        cands.append(("mentor_trade", f"What is the trade of {p}'s mentor?", trade[m]))
    if m and debt[m] in city:
        cands.append(("mentor_debt_city", f"In which city does the person that {p}'s mentor owes money to live?", city[debt[m]]))
for c in CITIES:
    for g in GUILDS:
        a = uniq([q for q in people if city[q] == c and guild[q] == g and mentees[q]])
        if a:
            cands.append(("city_guild_mentor", f"Which member of the {g} guild living in {c} has at least one apprentice?", a))
rng.shuffle(cands)
per_kind, questions = {}, []
for k, q, a in cands:
    if per_kind.get(k, 0) >= 3:
        continue
    per_kind[k] = per_kind.get(k, 0) + 1
    questions.append({"id": f"q{len(questions)+1}", "kind": k, "q": q, "answer": a})
    if len(questions) == 15:
        break

out = {"seed": SEED, "people": people, "facts": facts, "questions": questions}
json.dump(out, open("exp19_world.json", "w"), indent=1)
print(len(facts), "facts;", len(questions), "questions;", per_kind)


def sentence(f):
    if f["type"] == "attr":
        return f"{f['who']} is a {f['trade']} of the {f['guild']} guild who lives in {f['city']}."
    if f["type"] == "mentor":
        return f"{f['mentor']} is the mentor of {f['mentee']}."
    return f"{f['debtor']} owes money to {f['creditor']}."


facts_text = " ".join(sentence(f) for f in rng.sample(facts, len(facts)))
open("exp19_facts.txt", "w").write(facts_text)
for q in questions:
    print(f"  {q['id']} [{q['kind']}] {q['q']} -> {q['answer']}")
