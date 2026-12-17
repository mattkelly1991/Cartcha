"""Exp 18 generator: fresh relational worlds, facts, and multi-hop questions with code-derived answers."""
import json, random

random.seed(18018)
C = list("bdfgklmnprstvz"); V = list("aeiou")
GUILDS = ["Ember", "Tide", "Thorn"]
CITIES = ["Vask", "Oru", "Pell"]


def name(used):
    while True:
        n = (random.choice(C) + random.choice(V) + random.choice(C) + random.choice(V) + random.choice(C)).capitalize()
        if n not in used:
            used.add(n); return n


worlds = []
used = set()
for w in range(4):
    people = [name(used) for _ in range(6)]
    guild = {p: random.choice(GUILDS) for p in people}
    city = {p: random.choice(CITIES) for p in people}
    order = people[:]; random.shuffle(order)
    mentor = {order[i + 1]: order[i] for i in range(5)}          # chain: order[i] mentors order[i+1]
    debt = {}
    for p in people:                                               # each person owes one other person
        debt[p] = random.choice([q for q in people if q != p])
    facts = []
    for p in people:
        facts.append(f"{p} belongs to the {guild[p]} guild and lives in {city[p]}.")
    for s, m in mentor.items():
        facts.append(f"{m} is the mentor of {s}.")
    for p, q in debt.items():
        facts.append(f"{p} owes money to {q}.")
    random.shuffle(facts)

    # questions with unique code-derived answers
    qs = []
    cands = []
    for s in people:
        if s in mentor and mentor[s] in mentor:
            cands.append(("mentor2", s, mentor[mentor[s]],
                          f"Who is the mentor of {s}'s mentor?"))
    for p in people:
        q = debt[p]
        if q in mentor:
            cands.append(("debt_mentor", p, mentor[q], f"Who mentors the person that {p} owes money to?"))
    for p in people:
        creditors = [x for x in people if debt[x] == p]
        same = [x for x in creditors if city[x] == city[p]]
        if len(same) == 1:
            cands.append(("owes_samecity", p, same[0],
                          f"Who owes money to {p} and lives in the same city as {p}?"))
    random.shuffle(cands)
    seen_kind = set()
    for k, subj, ans, text in cands:
        if k in seen_kind:
            continue
        seen_kind.add(k)
        qs.append({"kind": k, "q": text, "answer": ans, "subject": subj})
        if len(qs) == 3:
            break
    worlds.append({"id": f"w{w}", "people": people, "facts": facts, "questions": qs})

json.dump(worlds, open("exp18_worlds.json", "w"), indent=1)
for w in worlds:
    print(f"=== {w['id']} ===")
    print(" ".join(w["facts"]))
    for q in w["questions"]:
        print(f"  Q[{q['kind']}]: {q['q']} -> {q['answer']}")
