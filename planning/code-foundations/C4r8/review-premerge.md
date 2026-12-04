sha: b20e8b3b7bd132adb5d6793dafc90de627ba44d9
repo: WebEngineTS
round: 1 (post-batch, after landing)
reviewer: sonnet (fresh)
open-blocking: 0
---
- [debt] non-blocking src/engine/core/scenario/Scenario.ts:1098-1103 — `unload()` while the remaining scripts are importing logs a misleading "failed to load" for each remaining path, then run() fails on a null entry — no state guard in the loop
- [rejected] non-blocking src/engine/core/scenario/Scenario.ts:1100-1106 — a script that imports a failing one is reported too — planned behaviour (plan-ms2 DW-1.4)
- Editor half (AC-10) is not on the tip → row C4r8b
