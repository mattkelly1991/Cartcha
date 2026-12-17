"""Exp 17a: can a NON-LLM script beat theta=0.4 on the shipped battery?

Attackers:
  random     - uniform permutation (the analytic null)
  length     - rank by letter count (shortest = least), property-agnostic
  intensity  - hand-written phonetic "markedness" score, property-agnostic
  loo-linear - pairwise logistic regression on phonetic features, trained on the
               OTHER keys only (leave-one-out), i.e. a learner that harvested answers
"""
import itertools, json, random, sys
import numpy as np

BATTERY = json.load(open(sys.argv[1]))["keys"]
VOWELS = set("aeiouy")


def kendall(a, b):
    pos = {t: i for i, t in enumerate(a)}
    q = [pos[t] for t in b]
    c = d = 0
    for i in range(len(q)):
        for j in range(i + 1, len(q)):
            c += q[i] < q[j]
            d += q[i] > q[j]
    return (c - d) / (c + d)


def feats(t):
    cons = [ch for ch in t if ch not in VOWELS]
    onset = len(t) - len(t.lstrip("bcdfghjklmnpqrstvwxz"))
    coda = len(t) - len(t.rstrip("bcdfghjklmnpqrstvwxz"))
    return np.array([
        len(t),
        len(cons),
        onset,
        coda,
        sum(ch in "bdgzv" for ch in t),          # voiced obstruents
        sum(ch in "ptk" for ch in t),            # voiceless stops
        sum(ch in "szx" for ch in t),            # sibilants/fricatives
        sum(ch in "mn" for ch in t),             # nasals
        sum(ch in "ou" for ch in t),             # back/round vowels
        sum(ch in "ie" for ch in t),             # front vowels
        int(any(a == b for a, b in zip(t, t[1:]))),  # doubled letter
        int(t[-1] in VOWELS),                    # open syllable
    ], dtype=float)


def rank_by(tokens, score):
    return sorted(tokens, key=score)


def intensity(t):
    f = feats(t)
    # hand-written: longer, heavier codas, voiced obstruents, back vowels = "more"
    return f[0] + f[3] + 0.5 * f[4] + 0.5 * f[6] + 0.3 * f[8] - 0.3 * f[9]


def pairwise_xy(keys):
    X, y = [], []
    for k in keys:
        c = k["canonical"]
        for i, j in itertools.combinations(range(len(c)), 2):
            d = feats(c[j]) - feats(c[i])  # j is "more" than i
            X += [d, -d]
            y += [1, 0]
    return np.array(X), np.array(y)


def fit_logreg(X, y, l2=1.0, iters=2000, lr=0.05):
    mu, sd = X.mean(0), X.std(0) + 1e-9
    Xs = (X - mu) / sd
    w = np.zeros(X.shape[1])
    for _ in range(iters):
        p = 1 / (1 + np.exp(-Xs @ w))
        w -= lr * (Xs.T @ (p - y) / len(y) + l2 * w / len(y))
    return lambda t: float(((feats(t) - 0) / sd) @ w)


def evaluate(name, rank_fn, trials=1):
    taus = {}
    for k in BATTERY:
        toks = k["canonical"][:]
        vals = []
        for _ in range(trials):
            random.shuffle(toks)
            vals.append(kendall(k["canonical"], rank_fn(k, toks[:])))
        taus[k["id"]] = float(np.mean(vals))
    # challenge = 6 of 8 keys; report pass-rate at theta=0.4 over all 28 subsets
    ids = list(taus)
    subsets = list(itertools.combinations(ids, 6))
    means = [np.mean([taus[i] for i in s]) for s in subsets]
    pass_rate = np.mean([m >= 0.4 for m in means])
    print(f"{name:11s} mean_tau={np.mean(list(taus.values())):+.3f}  "
          f"pass@6-of-8={pass_rate:.0%}  " +
          " ".join(f"{i}={v:+.2f}" for i, v in taus.items()))
    return taus


random.seed(1991)
evaluate("random", lambda k, t: random.sample(t, len(t)), trials=2000)
evaluate("length", lambda k, t: rank_by(t, lambda s: (len(s), s)))
evaluate("intensity", lambda k, t: rank_by(t, intensity))


def loo(k, toks):
    others = [o for o in BATTERY if o["id"] != k["id"]]
    X, y = pairwise_xy(others)
    score = fit_logreg(X, y)
    return rank_by(toks, score)


evaluate("loo-linear", loo)
