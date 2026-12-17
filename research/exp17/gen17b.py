"""Exp 17b item generator: length-matched CVCVC tokens + polarity-mixed properties,
plus 4 original-style control items from the shipped battery."""
import json, os, random

random.seed(20261216)
C = list("bdfgklmnprstvz")
V = list("aeiou")
PROPS = ["ancient", "spicy", "magical", "stupid", "dangerous", "heavy", "loud", "royal",
         "round", "expensive", "sharp", "sour", "wet", "fast", "cold", "evil",
         "sleepy", "slippery", "tiny", "gentle"]


def tok():
    return random.choice(C) + random.choice(V) + random.choice(C) + random.choice(V) + random.choice(C)


items, seen = [], set()
for p in PROPS:
    toks = []
    while len(toks) < 6:
        t = tok()
        if t not in seen:
            seen.add(t); toks.append(t)
    items.append({"id": f"m_{p}", "prop": p, "tokens": toks, "kind": "matched"})

battery = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "battery_2026-06.json")))["keys"]
for k in battery[:4]:
    t = k["canonical"][:]
    random.shuffle(t)
    items.append({"id": f"c_{k['id']}", "prop": k["prop"], "tokens": t, "kind": "control",
                  "canonical": k["canonical"]})

order = items[:]
random.shuffle(order)
json.dump(order, open("exp17b_items.json", "w"), indent=1)
for it in order:
    print(f"{it['id']} | {it['prop']} | {', '.join(it['tokens'])}")
