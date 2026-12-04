sha: 18d6102914e53a0897de2ea957e5cc1b1b9bef1c
repo: virtual-lab
round: 1
reviewer: claude sonnet (fresh context), high — OWNER-DECISIONS #31 literal-only check
open-blocking: 0
---
Verdict: the four guarded test files change ONLY the engine path literal `/engine/0.2.0/` → `/engine/0.3.0/` (viewer-lifecycle.spec.ts 1 line, e2e/helpers/engine.ts 1, compression.spec.ts 1, player-serving.spec.ts 2); no assertion removed or weakened. package-lock.json moves only the WebEngineTS entry (url, version, integrity). No leftover engine 0.2.0 serving reference at the tip. Release v0.3.0 exists with WebEngineTS-0.3.0.tgz. Merges cleanly onto origin/ms/2 6479976. Ready for the owner landing with WE_OWNER_OVERRIDE=1.
- [debt] non-blocking backend/test/unit/player-formats.test.js:32 — stale comment "the v0.2.0 release reads version 2" — grep at tip
- [open] non-blocking frontend/package-lock.json — integrity hash only provable by `npm ci` against the published tarball — gate run on the merge commit covers it
