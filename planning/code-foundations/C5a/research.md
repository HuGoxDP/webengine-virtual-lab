# Research: C5a — the Play realm spike

**One line:** a script that measures, in the real editor, whether the engine's `Application` can run inside the page, and prints one verdict.
**Date:** 2026-11-30. **Status:** confirmed. **Base read:** WebEngineTSEditor `14e00ec`.
The facts behind the questions and the comparison of realms: `code-foundations/C5/research.md`.

## Facts the script relies on
1. `globalThis.__wetsEngine` is the editor's engine namespace (`app/src/app/services/script-runtime.service.ts:93-94`). It is set
   once the script runtime exists, so the script waits for it after the project is open.
2. `newPage(folder, { probe: true })`, `seed`, `browser`, `closeBrowser`, `pick`, `SCENARIO_ENTRY` come from `app/e2e/lib/harness.mjs` (not
   edited). `browser()` starts software GL, so limits are counts, ratios and equality.
3. `context.route()` can serve files the dev server does not have: the player, the player host and the standalone engine, from
   `app/node_modules/WebEngineTS/dist/`, with the headers of `dist/player/player.nginx.conf`.
4. `window.__wetsProbe.pixel(x, y)` reads the composed Scene view; `app.captureFrame()` gives the Game picture as a PNG blob.
5. Heap: a CDP session (`context.newCDPSession(page)`), `HeapProfiler.collectGarbage`, then `Performance.getMetrics` `JSHeapUsedSize`.
6. `SCENARIO_ENTRY` loads `scenes/main.scene.json` in its `awake` (`harness.mjs`).

## Decisions
- **D1** Location `app/e2e/spikes/`, not `checks/`: a failing answer is a result, not a red gate. Rejected: a check that fails for ever; a
  prototype in `app/src`.
- **D2** The verdict is a pure function in its own module with a `node --test` test, so it is not argued about afterwards.
- **D3** Every answer is `pass`, `needs-engine` (the named engine row fixes exactly this) or `fail`, with its measured value.
- **D4** Exit 0 when every question was answered, 1 when not. Rejected: the exit code by verdict.
- **D5** Q11 runs only the spike's own fixture code in the sandboxed frame. The endless-loop question is asked there only; in the page the
  answer is known.

## Still open
Nothing.
