sha: b5b8a856b4eff55e3cd5af73b4dd1214e9caba45
repo: WebEngineTSEditor
round: 1 (post-batch, after landing)
reviewer: sonnet (fresh)
open-blocking: 0
---
- [closed] correctness app/src/app/services/play-mode.service.ts — save/open/switch/undo are not guarded during Play — the plan defers it, outside AC-16 → row C4r9a (MS-3, first)
- [debt] non-blocking play-mode.service.ts play() — `enterPlayMode()` throwing leaves a partial wake pass, untested
