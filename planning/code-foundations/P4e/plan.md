# P4e — blocked: test guard (owner decision #31)

Delete `ENGINE_URL`/`PLAYER_URL` literals and serve the image default through the catalog (`engine` for every scenario). Needs edits to `player-config.spec.ts`, `viewer-lifecycle.spec.ts`, `e2e/helpers/engine.ts`, `e2e/tests/compression.spec.ts`, `player-serving.spec.ts` (guarded). Same decision as A10b Phase 2; plan it with that. Research: `code-foundations/P4a/research.md` D7.
