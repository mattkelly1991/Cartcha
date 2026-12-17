"""Exp 17b analysis: length-matched items, 7-model panel, script attackers."""
import glob, itertools, json, os, re, random, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ITEMS = {i["id"]: i for i in json.load(open(os.path.join(HERE, "exp17b_items.json")))}
BATTERY = {k["prop"]: k["canonical"] for k in json.load(open(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "battery_2026-06.json")))["keys"]}
VOWELS = set("aeiouy")


def kendall(a, b):
    pos = {t: i for i, t in enumerate(a)}
    q = [pos[t] for t in b]
    c = d = 0
    for i in range(len(q)):
        for j in range(i + 1, len(q)):
            c += q[i] < q[j]; d += q[i] > q[j]
    return (c - d) / (c + d)


def feats(t):
    cons = [ch for ch in t if ch not in VOWELS]
    onset = len(t) - len(t.lstrip("bcdfghjklmnpqrstvwxz"))
    coda = len(t) - len(t.rstrip("bcdfghjklmnpqrstvwxz"))
    f = [len(t), len(cons), onset, coda]
    f += [sum(ch in g for ch in t) for g in ("bdgzv", "ptk", "szx", "mn", "lr", "f")]
    f += [sum(ch == v for ch in t) for v in "aeiou"]
    f += [int(t[0] in g) for g in ("bdg", "ptk", "szfv", "mnlr")]
    f += [int(t[-1] in g) for g in ("bdg", "ptk", "szfv", "mnlr")]
    f += [int(any(a == b for a, b in zip(t, t[1:]))), int(t[-1] in VOWELS)]
    return np.array(f, float)


# ---- parse subject outputs -------------------------------------------------
runs = {}
for f in sorted(glob.glob(os.path.join(HERE, "raw17b", "*.txt"))):
    name = os.path.basename(f)[:-4]
    got = {}
    for line in open(f, encoding="utf-8"):
        m = re.match(r"\s*`?(\w+)\s*:\s*(.+?)`?\s*$", line)
        if m and m.group(1) in ITEMS:
            toks = [t.strip().strip("`*").lower() for t in m.group(2).split(",")]
            if sorted(toks) == sorted(ITEMS[m.group(1)]["tokens"]):
                got[m.group(1)] = toks
    runs[name] = got
model_of = {r: r.rsplit("-", 1)[0] for r in runs}
print("runs:", {r: len(v) for r, v in runs.items()})


def borda(orderings, toks):
    s = {t: 0.0 for t in toks}
    for o in orderings:
        for i, t in enumerate(o):
            s[t] += i
    return sorted(toks, key=lambda t: (s[t], t))


rows = []
canon = {}
for iid, it in ITEMS.items():
    rs = {r: v[iid] for r, v in runs.items() if iid in v}
    names = list(rs)
    cross = [kendall(rs[a], rs[b]) for a, b in itertools.combinations(names, 2) if model_of[a] != model_of[b]]
    within = [kendall(rs[a], rs[b]) for a, b in itertools.combinations(names, 2) if model_of[a] == model_of[b]]
    c = borda(rs.values(), it["tokens"])
    canon[iid] = c
    # leave-one-MODEL-out: each run vs canonical built from other models only
    loo = []
    for r in names:
        others = [rs[o] for o in names if model_of[o] != model_of[r]]
        loo.append(kendall(borda(others, it["tokens"]), rs[r]))
    rows.append(dict(id=iid, prop=it["prop"], kind=it["kind"], n=len(names),
                     cross=np.mean(cross), within=np.mean(within) if within else float("nan"),
                     loo_mean=np.mean(loo), loo_min=np.min(loo)))

# ---- attackers (all scored vs the panel canonical) -------------------------
def intensity(t):
    f = feats(t)
    return f[0] + f[3] + 0.5 * f[4] + 0.5 * f[6] + 0.3 * (f[13] + f[14]) - 0.3 * (f[11] + f[12])


def pair_data(pairs):
    X, y = [], []
    for c, sign in pairs:
        for i, j in itertools.combinations(range(len(c)), 2):
            d = sign * (feats(c[j]) - feats(c[i]))
            X += [d, -d]; y += [1, 0]
    return np.array(X), np.array(y)


def fit(X, y, l2=5.0, iters=3000, lr=0.1):
    sd = X.std(0) + 1e-9
    Xs = X / sd
    w = np.zeros(X.shape[1])
    for _ in range(iters):
        p = 1 / (1 + np.exp(-Xs @ w))
        w -= lr * (Xs.T @ (p - y) / len(y) + l2 * w / len(y))
    return lambda t: float((feats(t) / sd) @ w)


NEG = {"tiny", "gentle", "sleepy", "slippery"}  # hand-written polarity table (public prop list)
attack = {}
for r in rows:
    it = ITEMS[r["id"]]; c = canon[r["id"]]
    toks = sorted(it["tokens"])
    sc = {}
    sc["length"] = kendall(c, sorted(toks, key=lambda t: (len(t), t)))
    sgn = -1 if it["prop"] in NEG else 1
    sc["intensity"] = kendall(c, sorted(toks, key=lambda t: sgn * intensity(t)))
    # learner trained on OTHER items' panel canonicals (harvested answers), polarity-aware
    train = [(canon[o], -1 if ITEMS[o]["prop"] in NEG else 1) for o in ITEMS if o != r["id"]]
    s = fit(*pair_data(train))
    sc["learned"] = kendall(c, sorted(toks, key=lambda t: sgn * s(t)))
    # same-property transfer from the shipped battery (if the property exists there)
    if it["kind"] == "matched" and it["prop"] in BATTERY:
        s2 = fit(*pair_data([(BATTERY[it["prop"]], 1)]))
        sc["bat_xfer"] = kendall(c, sorted(toks, key=lambda t: s2(t)))
    attack[r["id"]] = sc

print(f"\n{'item':14s}{'kind':8s}{'n':>3s}{'cross':>7s}{'within':>7s}{'LLMloo':>7s}{'LLMmin':>7s}"
      f"{'len':>7s}{'inten':>7s}{'learn':>7s}{'xfer':>7s}")
for r in sorted(rows, key=lambda r: (r["kind"], -r["cross"])):
    a = attack[r["id"]]
    print(f"{r['id']:14s}{r['kind']:8s}{r['n']:3d}{r['cross']:+7.2f}{r['within']:+7.2f}"
          f"{r['loo_mean']:+7.2f}{r['loo_min']:+7.2f}{a['length']:+7.2f}{a['intensity']:+7.2f}"
          f"{a['learned']:+7.2f}{a.get('bat_xfer', float('nan')):+7.2f}")

for kind in ("control", "matched"):
    rr = [r for r in rows if r["kind"] == kind]
    print(f"\n[{kind}] mean cross-model tau={np.mean([r['cross'] for r in rr]):+.3f}  "
          f"LLM leave-one-model-out={np.mean([r['loo_mean'] for r in rr]):+.3f}  " +
          "  ".join(f"{k}={np.mean([attack[r['id']][k] for r in rr]):+.3f}"
                    for k in ("length", "intensity", "learned")))

# gold filter: high cross-model cohesion AND every attacker below cutoff
gold = [r for r in rows if r["kind"] == "matched" and r["cross"] >= 0.5
        and max(attack[r["id"]][k] for k in ("length", "intensity", "learned")) < 0.4]
print("\nGOLD (matched, cross>=0.5, all attackers<0.4):", [g["id"] for g in gold])
json.dump({"rows": rows, "attack": attack, "canon": canon}, open(os.path.join(HERE, "exp17b_results.json"), "w"), indent=1)
