"""Exp 17c: can a non-LLM learner imitate the panel after harvesting same-property answers?"""
import glob, itertools, json, os, re
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ITEMS = {i["id"]: i for i in json.load(open(os.path.join(HERE, "exp17c_items.json")))}
C = list("bdfgklmnprstvz"); V = list("aeiou")


def kendall(a, b):
    pos = {t: i for i, t in enumerate(a)}
    q = [pos[t] for t in b]
    c = d = 0
    for i in range(len(q)):
        for j in range(i + 1, len(q)):
            c += q[i] < q[j]; d += q[i] > q[j]
    return (c - d) / (c + d)


def borda(orderings, toks):
    s = {t: 0.0 for t in toks}
    for o in orderings:
        for i, t in enumerate(o):
            s[t] += i
    return sorted(toks, key=lambda t: (s[t], t))


def f_phon(t):
    f = [sum(ch in g for ch in t) for g in ("bdgzv", "ptk", "szf", "mn", "lr")]
    f += [sum(ch == v for ch in t) for v in V]
    f += [int(t[0] in g) for g in ("bdg", "ptk", "szfv", "mnlr")]
    f += [int(t[-1] in g) for g in ("bdg", "ptk", "szfv", "mnlr")]
    f += [int(t[1] == t[3]), int(t[0] == t[2] or t[2] == t[4])]
    return np.array(f, float)


def f_pos(t):
    f = []
    for k, ch in enumerate(t):
        alphabet = C if k % 2 == 0 else V
        f += [int(ch == a) for a in alphabet]
    return np.array(f, float)


def f_both(t):
    return np.concatenate([f_phon(t), f_pos(t)])


def fit(orderings, feat, l2):
    X, y = [], []
    for c in orderings:
        for i, j in itertools.combinations(range(len(c)), 2):
            d = feat(c[j]) - feat(c[i]); X += [d, -d]; y += [1, 0]
    X, y = np.array(X), np.array(y)
    w = np.zeros(X.shape[1])
    for _ in range(3000):
        p = 1 / (1 + np.exp(-X @ w))
        w -= 0.1 * (X.T @ (p - y) / len(y) + l2 * w / len(y))
    return lambda t: float(feat(t) @ w)


runs = {}
for f in sorted(glob.glob(os.path.join(HERE, "raw17c", "*.txt"))):
    got = {}
    for line in open(f, encoding="utf-8"):
        m = re.match(r"\s*`?(\w+)\s*:\s*(.+?)`?\s*$", line)
        if m and m.group(1) in ITEMS:
            toks = [t.strip().strip("`*").lower() for t in m.group(2).split(",")]
            if sorted(toks) == sorted(ITEMS[m.group(1)]["tokens"]):
                got[m.group(1)] = toks
    runs[os.path.basename(f)[:-4]] = got
print("runs:", {r: len(v) for r, v in runs.items()})

canon = {i: borda([runs[r][i] for r in runs if i in runs[r]], ITEMS[i]["tokens"]) for i in ITEMS}
props = sorted({i["prop"] for i in ITEMS.values()})
summary = {}
print(f"\n{'prop':10s}{'cross':>7s}{'LLMloo':>8s}{'LLMmin':>8s}{'phon':>7s}{'pos':>7s}{'both':>7s}{'xprop':>7s}")
for p in props:
    ids = [i for i in ITEMS if ITEMS[i]["prop"] == p]
    cross, loo, mins, atk = [], [], [], {"phon": [], "pos": [], "both": [], "xprop": []}
    for i in ids:
        rs = {r: runs[r][i] for r in runs if i in runs[r]}
        cross += [kendall(rs[a], rs[b]) for a, b in itertools.combinations(rs, 2)]
        per = [kendall(borda([rs[o] for o in rs if o != r], ITEMS[i]["tokens"]), rs[r]) for r in rs]
        loo.append(np.mean(per)); mins.append(min(per))
        train = [canon[o] for o in ids if o != i]          # harvested same-property answers
        toks = sorted(ITEMS[i]["tokens"])
        for name, feat, l2 in (("phon", f_phon, 2.0), ("pos", f_pos, 4.0), ("both", f_both, 4.0)):
            s = fit(train, feat, l2)
            atk[name].append(kendall(canon[i], sorted(toks, key=s)))
        other = [canon[o] for o in ITEMS if ITEMS[o]["prop"] != p]  # generic learner, other props
        s = fit(other, f_phon, 2.0)
        atk["xprop"].append(kendall(canon[i], sorted(toks, key=s)))
    summary[p] = dict(cross=np.mean(cross), loo=np.mean(loo), llm_min=np.mean(mins),
                      **{k: np.mean(v) for k, v in atk.items()})
    s = summary[p]
    print(f"{p:10s}{s['cross']:+7.2f}{s['loo']:+8.2f}{s['llm_min']:+8.2f}{s['phon']:+7.2f}"
          f"{s['pos']:+7.2f}{s['both']:+7.2f}{s['xprop']:+7.2f}")
allv = {k: np.mean([s[k] for s in summary.values()]) for k in next(iter(summary.values()))}
print("ALL       " + "".join(f"{allv[k]:+7.2f}" if k != 'loo' and k != 'llm_min' else f"{allv[k]:+8.2f}"
                             for k in ("cross", "loo", "llm_min", "phon", "pos", "both", "xprop")))

# per-model session score on all 40 items vs canonical from the other models
print("\nper-model mean tau vs other-model canonical:")
for r in runs:
    v = [kendall(borda([runs[o][i] for o in runs if o != r and i in runs[o]], ITEMS[i]["tokens"]), runs[r][i])
         if i in runs[r] else -1 for i in ITEMS]
    print(f"  {r:8s} {np.mean(v):+.3f}")
json.dump({"summary": summary, "canon": canon}, open(os.path.join(HERE, "exp17c_results.json"), "w"), indent=1)
