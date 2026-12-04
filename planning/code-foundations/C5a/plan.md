# Plan: C5a — spike: can Play run the engine inside the editor page?

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Q3: the ZIP's `scripts/Scenario.js` is plain JS (not a proxy) with `import Probe from "./C5aProbe.js"`; after `deserializeScene` it sets `globalThis.__c5aFound = GameObject.find("Cube")?.getComponent(Probe) != null`. Pass requires `true`.
> 2. Q4: `stopOnce` also does `SceneManager.activeScene.name = snapshot.name` after restoring, else Q4 always fails.
> 3. Q5: box 640×480, expected aspect 4/3, window resized to 1000×900; recipe `setSize(640, 480)`, `_setPixelSize(640, 480)`, `camera._updateAspectFromViewport()`.
> 4. Q8 has a `needs-engine` outcome: 'passes only with `app._internalThreeRenderer.forceContextLoss()` before `dispose()`'. Core rule: Q1, Q3, Q4 `pass`; Q5, Q6, Q7, Q8, Q10 not `fail`.
> 5. Phase 2: with `--only`, exit 0 when every listed question was answered, last line `verdict: incomplete`; exit 1 when one was not.
> 6. Phase 4 command: `grep -q "Результат спайка C5a" docs/unity-editor-plan.md`. The Phase 3 output comes from a new locked run.
> 7. Q2: project the world origin and sample there.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 2
**Check-ins:** quiet
**Size:** M (≈ 600 lines of script, no product code). **Base:** `ms/2`.
---
## Context
**Problem:** C5's design hangs on facts nobody has measured (C5 research, facts 6–12). **Success:** one command prints every answer and one
verdict; the result stands in `docs/unity-editor-plan.md` §3.1. Read `code-foundations/C5/research.md` and `C5a/research.md` first.

## Constraints
- New files only, all under `app/e2e/spikes/`, plus one doc edit. No file in `app/src`, no existing e2e file, no package file.
- Runs inside `editor-e2e.lock` against `ng serve` (`node e2e/spikes/C5a-play-realm.mjs http://localhost:4200/`).
- Time box: 2 days. A question that resists for half a day is recorded as `fail` with what was seen.

## Chosen Approach
**Playwright through `__wetsEngine`**: no throw-away app code. **Fallback:** a question that needs app internals is answered `fail`, not worked around in `app/src`.
## Rejected Approaches
- **A prototype branch of `play-mode.service.ts`:** it would be merged half-done or thrown away.

## Fixture (exact)
Project `C5aParent`, seeded with: `scenario.meta.json` (`id` `c5a-parent`, `name` `C5aParent`, `version` `1.0.0`); `scripts/Scenario.ts` = `SCENARIO_ENTRY`;
`scripts/C5aProbe.ts` = a default-exported `ScriptableBehaviour`, `@Serializable({ typeName: "C5aProbe" })`, counting `awake`, `update` and `onDestroy` into
`globalThis.__c5a = { awake: 0, update: 0, destroy: 0 }`; `assets/scenes/main.scene.json` with only an empty root. After the project is open the script builds the
world in the page with the engine and keeps its JSON as the edit scene: a camera tagged `MainCamera` at (0, 0, -5), a directional light, a cube `Cube` at
the origin with a white `StandardMaterial` and `C5aProbe`, a UI `Canvas` with one `Image`. Counters are zeroed before each question.

## Questions, with pass criteria
| Q | Question | pass | needs-engine | fail |
|---|---|---|---|---|
| Q1 | `Application` on a second canvas while the Scene view draws | after 120 page frames `Time.frameCount` ≥ 100, `app.graphics.stats.drawCalls` ≥ 1, no page error | — | else |
| Q2 | both views show a texture (the entry loads a 2×2 red PNG through `Resources` onto `Cube`, 120 frames into Play) | Game PNG centre and the Scene-view pixel at `Cube` both R > G+40 and R > B+40 | — | one is not red (record which; a wrong **Game** view also makes Q1 `fail`) |
| Q3 | one class per script with proxy modules in the ZIP | the entry's `getComponent` with the proxied class is not null, `awake` = 1, 0 console lines with `already registered` | — | else |
| Q4 | 20 Play/Stop cycles | scene JSON string equal to the first every time; `SceneManager.sceneCount` = 1; `awake` = `destroy` = 20 | — | else |
| Q5 | Game canvas in a 640×360 box | canvas and UI overlay 640×360 ± 1, `Camera.main.aspect` 16/9 ± 0.01, with no help and after a window resize | only after `app.graphics.setSize(640, 360)` and `camera._setPixelSize(640, 360)` | not even then |
| Q6 | (bare engine, without EdInput's filter) keys typed into an `<input>` stay out of `Input`; keys on the focused canvas arrive | both | only the second | the second fails |
| Q7 | pause, resume, `stop(); run()` in one task | frames stand still 500 ms after `stop()`; after `stop(); run()` 60 page frames advance `Time.frameCount` by ≤ 66 | only the first | the first fails |
| Q8 | 30 cycles | no `Too many active WebGL contexts`; number of canvases as before; heap after GC, cycle 30 − cycle 10, ≤ 5 MB | — | else |
| Q9 | median page frame in Play ÷ in edit | always; the ratio is recorded | — | — |
| Q10 | state after Stop; the entry set `Time.timeScale` 0.5, `Physics.gravity`, `RenderSettings.fog`, enabled `PostProcessing` | `Application.current` null, `Application.isPlaying` false, all four as before Play | one or more of the four differ (list them) | `current` or `isPlaying` wrong |
| Q11 | branch P: `PlayerHost` with a ZIP of **compiled** scripts | state `running` within 15 s | — | else |

Recorded beside Q11, not part of the verdict: `hangIsolated` — with a script that spins for 5 s in `update`, the editor page counts ≥ 30 frames in 3 s.

**Verdict** — `verdictOf(answers)`: let *core* = Q1, Q3, Q4, Q8 are `pass` and Q5, Q6, Q7, Q10 are not `fail`. Core and Q2 `pass` → `I`; core and Q2 `fail` →
`I-single`; otherwise Q11 `pass` → `P`; otherwise `STOP`. A missing answer throws.

---
## Implementation Phases

### Phase 1: Verdict and package helpers
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/e2e/spikes/C5a-lib.mjs, app/e2e/spikes/C5a-lib.test.mjs
**AC:** MS-3 (to be assigned): given the eleven answers, the spike names exactly one realm.
**Risk:** normal

**Goal:** the parts that need no browser.

**Scope:**
- IN: `verdictOf(answers)`; `storedZip(entries)` with `entries: [path, Uint8Array][]` (method 0, UTF-8 flag bit 11, `node:zlib` `crc32`); `manifest({ id, name, version, entryPoint })` →
  `{ manifestVersion: "1.0", id, name, version, entryPoint, assets: [] }`; `proxySource(key, names)` → `const m = globalThis.__c5aModules["<key>"]; export default m.default;` plus
  one `export const N = m.N;` per name.
- OUT: anything that opens a browser; product code (C5c writes its own).

**Edge cases:** an answer missing, unknown or misspelled; a duplicate path; a non-ASCII path.

**Produces:** the four functions, imported by Phase 2.

**Done when:**
- [ ] DW-1.1: one test per verdict (`I`, `I-single`, `P`, `STOP`), and Q2 **and** Q4 failed → `P`.
- [ ] DW-1.2 (dirty): a missing answer, the value `"passed"` and an unknown key each throw; a duplicate ZIP path throws.
- [ ] DW-1.3: the ZIP read back through its central directory gives the same paths and bytes, `сцена.json` included.
**Done when (command):** in `app/`: `node --test e2e/spikes/C5a-lib.test.mjs`

### Phase 2: The in-page realm: Q1–Q4 and Q8
**Skills:** code-foundations:cc-defensive-programming, code-foundations:cc-control-flow-quality
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTSEditor: app/e2e/spikes/C5a-play-realm.mjs
**AC:** MS-3 (to be assigned): the spike says whether the loop, the loader and 30 cycles work in the page.
**Risk:** normal

**Goal:** the questions that decide between I and P.

**Scope:**
- IN: the fixture; page functions `playOnce()` and `stopOnce()` installed with `page.evaluate`. Play: `SceneSerializer.serializeScene`; `destroyImmediate` every root;
  `Application.enterPlayMode()`; a `<canvas>` in a fixed 640×360 `<div>` with `tabindex="0"`; `new Application(canvas)`; `Scenario.engineModuleUrl` = a Blob shim that re-exports `__wetsEngine`;
  `loadScenarioFromBuffer(zip)`. Stop: `app.dispose()`, `Application.enterEditMode()`, remove the div, restore `Scenario.engineModuleUrl`, `SceneSerializer.deserializeScene(snapshot)`.
  Proxies: the spike imports its own plain-JS copy of the entry from a Blob (engine import pointing at the shim), publishes the namespace in `globalThis.__c5aModules["scripts/Scenario.js"]`,
  and publishes `{ default: TypeRegistry.get("C5aProbe") }` for `scripts/C5aProbe.js`; the ZIP holds `proxySource` of both and the scene. Q2 and Q10 use an entry with their extra lines.
  Each question runs in its own page and prints `Qn: <answer> <measured>`; a throw inside a question is `fail` with the message.
- OUT: Q5–Q7, Q9–Q11; any click on the editor's own Play.

**Edge cases:** the loader rejecting (Stop must still run); software GL (wait for page frames, never for time); the Scene view holding a destroyed selection (clear it by clicking nothing: never select).

**Produces:** the question runner that Phase 3 extends.

**Done when:**
- [ ] DW-2.1: the run prints five answers with measured values and leaves no browser process.
- [ ] DW-2.2 (dirty): with `C5A_BREAK=loader` (the manifest without `entryPoint`) Q3 and Q4 are `fail` with the loader's message, and after Stop `Application.isPlaying` is false in both.
**Done when (command):** inside the lock: `node e2e/spikes/C5a-play-realm.mjs http://localhost:4200/ --only=Q1,Q2,Q3,Q4,Q8`

### Phase 3: Surface, input, pause, leaks, cost and branch P
**Skills:** code-foundations:cc-defensive-programming, code-foundations:performance-optimization
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 2
**File scope:** WebEngineTSEditor: app/e2e/spikes/C5a-play-realm.mjs
**AC:** MS-3 (to be assigned): the spike prints all answers and the verdict.
**Risk:** normal

**Goal:** Q5–Q7, Q9–Q11 and the verdict line.

**Scope:**
- IN: the questions as in the table. Q11: `context.route` serves `/__c5a/player-host.js`, `/__c5a/player.html`, `/__c5a/player.js` and `/__c5a/engine.js` from `app/node_modules/WebEngineTS/dist/` (`player.html` with the CSP of
  `player.nginx.conf`, the server's origin spelled out; all with `Access-Control-Allow-Origin: *`). Scripts in that ZIP are written as plain JS by the spike. Output: a Markdown table, then `verdict: <word>` as the last line.
- OUT: fixing what is found.

**Edge cases:** the frame never says hello (15 s limit); the spinning script ends by itself after 5 s so the run can finish.

**Done when:**
- [ ] DW-3.1: a full run prints eleven answers, `hangIsolated: true|false`, Q9's ratio and the verdict; exit 0; a second run gives the same verdict.
- [ ] DW-3.2 (dirty): with `C5A_BREAK=frame` (`player.html` answered 404) Q11 is `fail` and the run still exits 0; with `--only=Q1` the last line is `verdict: incomplete` and the exit code is 1.
**Done when (command):** inside the lock: `node e2e/spikes/C5a-play-realm.mjs http://localhost:4200/`

### Phase 4: Record the result
**Skills:** none -- prose
**Model:** haiku
**Gate:** Minimal
**Depends on:** Phase 3
**File scope:** WebEngineTSEditor: docs/unity-editor-plan.md
**AC:** MS-3 (to be assigned): the editor plan states the realm Play uses, with the numbers.
**Risk:** normal

**Goal:** the card's "write the result into the editor plan".

**Done when:**
- [ ] DW-4.1: §3.1, after the paragraph «**Спайк перед этапом 13**», has a paragraph «**Результат спайка C5a**» in Russian with Phase 3's table and the verdict word.
- [ ] DW-4.2: the §3.1 sentence that the edit scene «не трогается вообще» carries a correction: the loader's Single load destroys it, so Play saves and restores it.
**Done when (command):** `git diff --stat` lists only `docs/unity-editor-plan.md`.

---
## Test Coverage
**Level:** 100% of `C5a-lib.mjs`; the spike itself is a measurement.
## Test Plan
- [ ] DW-1.1–1.3; fail on the base (the module does not exist).
- [ ] Integration: DW-2.2 and DW-3.2 (a broken realm is noticed, not reported green).
- [ ] Manual: none.

## Assumptions
| Assumption | Confidence | Verify Before Phase | Fallback If Wrong |
|---|---|---|---|
| `context.route` answers requests of an opaque sandboxed frame | high | 3 | a small `node:http` server in the script on a free port |
| `__wetsEngine` is set in the workspace | certain (read) | 2 | — |

## Decision Log
| Decision | Alternatives Considered | Rationale | Phase |
|---|---|---|---|
| `spikes/`, exit by completeness | a check in `checks/` | D1, D4 | 2 |
| Q9 never fails | a limit in ms | software GL | 3 |

---
## Notes
- No serial-file conflict, except the doc: C4r16 phase 7 also edits `docs/unity-editor-plan.md` (another section; rebase by hand).
- Leaks of Physics and PostProcessing in Q10 are expected with the committed tarball (C5 research, fact 9): `needs-engine`, not `fail`.
- After C5a the lead records the verdict in ROADMAP C5 and asks for the Claude pass that writes C5e–C5i.
