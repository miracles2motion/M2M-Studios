---
trigger: model_decision
description: Activate automatically whenever the user references C:\Users\dd\Desktop\watch and upgrade or asks to evaluate new reference videos against M2M Studio.
---

When the user mentions, pastes, or asks about `C:\Users\dd\Desktop\watch and upgrade`:
1. Read and follow `M2M-Studios/.agent/skills/watch-and-upgrade-critic/SKILL.md`.
2. Never re-review videos already recorded in `M2M-Studios/.m2m/watch-and-upgrade-reviewed.json`.
3. Never write, move, rename, or delete anything inside `C:\Users\dd\Desktop\watch and upgrade`.
