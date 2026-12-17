# Exp 19 artifacts (Dec 2026)

| File | What |
|------|------|
| `gen19.py` | Python prototype of the seeded world generator (the shipped one is `demo/cartcha/worlds.js`) |
| `exp19_world.json`, `exp19_facts.txt` | Pilot world: 30 people, 89 facts, 15 questions with code-derived answers |
| `exp19_prose.txt` | GPT-6.2 Sol rendering of the facts as varied prose |
| `panel_answers.md` | All 7 panel models' answers (identical, 15/15) |
| `attack19.py` | Hand-written regex relation extractor; run in this folder: 1/15 on LLM prose |
| `template_attack/` | A live demo-mode (template) world; `attack19_template.py` adds the public templates' patterns and passes (13/15) |
