"""Exp 19 script attacker: hand-written relation extraction over the rendered prose (no LLM)."""
import json, re, random, sys
from collections import Counter

W = json.load(open("exp19_world.json"))
prose = open("exp19_prose.txt", encoding="utf-8").read()
people = W["people"]
GUILDS = ["Ember", "Tide", "Thorn"]; CITIES = ["Vask", "Oru", "Pell", "Drun"]
TRADES = ["baker", "smith", "scribe", "tanner", "brewer"]
NAME = "(" + "|".join(people) + ")"

mentor, debt = {}, {}
guild, city, trade = {}, {}, {}
sentences = re.split(r"(?<=[.;:])\s+", prose)
for s in sentences:
    names = re.findall(NAME, s)
    # mentor patterns: (mentor, mentee)
    for pat, order in [
        (rf"{NAME} (?:mentored|taught|trained) (?:both )?{NAME}", (0, 1)),
        (rf"{NAME} (?:is|was|became) the (?:mentor|master|teacher) of (?:both )?{NAME}", (0, 1)),
        (rf"{NAME} (?:took on|took) {NAME}", (0, 1)),
        (rf"{NAME} (?:studied|learned|trained) (?:under|from) {NAME}", (1, 0)),
        (rf"{NAME}'s (?:apprentice|student|protégé) (?:was|is) {NAME}", (0, 1)),
    ]:
        for m in re.finditer(pat, s):
            a, b = m.group(order[0] + 1), m.group(order[1] + 1)
            mentor.setdefault(b, a)
    # debt patterns: (debtor, creditor)
    for pat, order in [
        (rf"{NAME} (?:owes|owes money to|is in debt to|has a debt to|has an unpaid debt to)(?: money to)? {NAME}", (0, 1)),
        (rf"{NAME} (?:is|was) owed money by {NAME}", (1, 0)),
        (rf"{NAME} owes {NAME}", (0, 1)),
    ]:
        for m in re.finditer(pat, s):
            a, b = m.group(order[0] + 1), m.group(order[1] + 1)
            debt.setdefault(a, b)
    # --- template-aware patterns (demo renderer templates are public) ---
    for pat, order in [
        (rf"{NAME} learned the craft from {NAME}", (1, 0)),
        (rf"It was {NAME} who trained {NAME}", (0, 1)),
        (rf"{NAME} took {NAME} on as an apprentice", (0, 1)),
    ]:
        for m in re.finditer(pat, s):
            mentor.setdefault(m.group(order[1] + 1), m.group(order[0] + 1))
    for pat, order in [
        (rf"{NAME} is still owed money by {NAME}", (1, 0)),
        (rf"{NAME} once lent money to {NAME}", (1, 0)),
        (rf"{NAME} has an unpaid loan from {NAME}", (0, 1)),
    ]:
        for m in re.finditer(pat, s):
            debt.setdefault(m.group(order[0] + 1), m.group(order[1] + 1))
    for m in re.finditer(rf"The (\w+) guild counts {NAME} among its (\w+?)s; \w+ resides in (\w+)", s):
        guild[m.group(2)] = m.group(1); trade[m.group(2)] = m.group(3); city[m.group(2)] = m.group(4)
    for m in re.finditer(rf"In (\w+) lives {NAME}, who works as a (\w+) for the (\w+) guild", s):
        city[m.group(2)] = m.group(1); trade[m.group(2)] = m.group(3); guild[m.group(2)] = m.group(4)
    for m in re.finditer(rf"{NAME}, an? (\w+) guild (\w+), makes a home in (\w+)", s):
        guild[m.group(1)] = m.group(2); trade[m.group(1)] = m.group(3); city[m.group(1)] = m.group(4)
    for m in re.finditer(rf"{NAME} is an? (\w+) of the (\w+) guild who lives in (\w+)", s):
        trade[m.group(1)] = m.group(2); guild[m.group(1)] = m.group(3); city[m.group(1)] = m.group(4)    # attributes: assign nearest following guild/city/trade to the first name in the clause
    for m in re.finditer(rf"{NAME}[^.;]*?\b({'|'.join(GUILDS)}) guild\b", s):
        guild.setdefault(m.group(1), m.group(2))
    for m in re.finditer(rf"{NAME}[^.;]*?\b(?:in|lives in|living in|home is in) ({'|'.join(CITIES)})\b", s):
        city.setdefault(m.group(1), m.group(2))
    for m in re.finditer(rf"{NAME}[^.;]*?\b({'|'.join(TRADES)})\b", s):
        trade.setdefault(m.group(1), m.group(2))

rng = random.Random(0)
common = {"name": people, "trade": TRADES, "city": CITIES}


def guess(kind):
    pool = common["trade" if "trade" in kind else "city" if "city" in kind and "guild" not in kind else "name"]
    return rng.choice(pool)


def answer(q):
    k, text = q["kind"], q["q"]
    if k == "city_guild_mentor":
        g, c = re.search(r"the (\w+) guild living in (\w+)", text).groups()
        c2 = [p for p in people if guild.get(p) == g and city.get(p) == c and p in mentor.values()]
        return c2[0] if len(c2) == 1 else guess(k)
    subj = re.findall(NAME, text)[0]
    try:
        if k == "mentor2":
            return mentor[mentor[subj]]
        if k == "debt_mentor":
            return mentor[debt[subj]]
        if k == "mentor_trade":
            return trade[mentor[subj]]
        if k == "mentor_debt_city":
            return city[debt[mentor[subj]]]
        if k == "mentee_samecity":
            c = [p for p, m in mentor.items() if m == subj and city.get(p) == city.get(subj)]
            return c[0]
        if k == "creditor_otherguild":
            c = [p for p, q2 in debt.items() if q2 == subj and guild.get(p) != guild.get(subj)]
            return c[0]
    except (KeyError, IndexError):
        pass
    return guess(k)


right = 0
for q in W["questions"]:
    a = answer(q)
    ok = a.lower() == q["answer"].lower()
    right += ok
    print(f"{q['id']:4s} {'OK ' if ok else 'no '} script={a:8s} truth={q['answer']}")
print(f"extracted: mentor {len(mentor)}/29, debt {len(debt)}/30, guild {len(guild)}, city {len(city)}, trade {len(trade)}")
print(f"SCRIPT SCORE {right}/{len(W['questions'])}")

