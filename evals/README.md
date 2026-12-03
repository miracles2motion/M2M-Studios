# Weak-model evals

Harness for `docs/` section 5 of the world-engine plan (weak-model core guide).

- `prompts.json`: 30 prompts, 5 per category. Use the same prompts for every model.
- `run.ts`: `runEval` (needs a model adapter, `ask`) and `dryRunFixtures` (no model).
- `fixtures/`: JSON that the repair pipeline must fix. The `seed-*` files were written by hand to show common
  failures. They are not model outputs. Save real failing model outputs here as `fail-*.json`.
- `results.csv`: leaderboard. Only real model runs are appended. Header only until the first run.

Targets (guide 5.4): weak-model import success at least 95%; median lint count at most 5; telemetry violations
after repair 0; look score at least 3.5 weak and 4.2 strong. A PR that drops weak-model import success by more
than 5 points or look score by more than 0.3 is blocked (5.5).

The sandbox used to build this has no model access, so no row has been recorded yet.
