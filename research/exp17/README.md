# Experiment 17 artifacts (Dec 2026)

Raw data and scripts behind `docs/RESEARCH_NOTES.md` §6.7. Python 3 + numpy.

| File | What |
|------|------|
| `battery_2026-06.json` | The battery shipped before Exp 17 (attacked in 17a) |
| `exp17a_attack_battery.py` | Script attackers vs a battery: `python exp17a_attack_battery.py battery_2026-06.json` |
| `gen17b.py`, `exp17b_items.json` | 20 length-matched CVCVC items + 4 controls from the old battery |
| `raw17b/` | Sealed subject outputs, 7 models × 2 runs (deployment framing) |
| `analyze17b.py` | Cross-model cohesion, leave-one-model-out LLM τ, script attackers |
| `exp17c_items.json`, `raw17c/` | 5 properties × 8 items, 6 models × 1 run |
| `raw17c_excluded/` | Haiku-5.5 run excluded from 17c: it echoed the presented order on 36/40 rows |
| `analyze17c.py` | Imitation attack: per-property learner trained on the other 7 harvested items |

Subjects were `explore` agents with no tool use, given the "vibe sorter" product framing from Exp 16b.
