# BH1-E6 plan: awake before start, pre-linker side-effect imports, Gradient mode, asset array slots

**Status:** ready. **Date:** 2026-12-03. **Size:** M. **Risk:** risk (serialization, loading). **Research:** research.md.
**Spec:** `.workers/milestones/MS-3/spec.md` AC-22, AC-23 (U-6).
Rule: existing tests are never modified; new test files only. Comments few and short.

**Hub files:** `src/engine/core/scenario/Scenario.ts` — also BH1-DE1 (AC-29, `unload()` during pending imports):
this row adds one field, sets it in `run()`/`unload()`, and touches the regex constant; DE1 edits `unload()` and
the import path — merge carefully in `unload()`. `src/engine/core/serialization/ValueSerializer.ts` /
`SceneSerializer.ts` — no other MS-3 row is known to edit them. `CHANGELOG.md` — every engine row.

## Phase 1 — Scenario loop waits for awake
**File scope:** WebEngineTS: `src/engine/core/scenario/Scenario.ts`, `tests/ScenarioAwaitAwake.test.ts` (new)
**AC:** AC-22
**Risk:** risk
Steps:
1. Field `private _entryReady = false;` next to `_entryPoint` (`Scenario.ts:237`).
2. `run()`: set `this._entryReady = false` beside `_deferredLoadStarted = false`; set `this._entryReady = true`
   at the end of the try, after `await this._loadEntryScene()` and before the `console.log("Running")`.
3. `unload()`: `this._entryReady = false` where `_entryPoint = null` (`:780`).
4. `_onFixedUpdate`, `_onUpdate`, `_onLateUpdate`: `if (this._entryPoint && this._entryReady)`.
New test `tests/ScenarioAwaitAwake.test.ts` (harness = `BH1/repros/WebEngineTS/E6-serialization-assets-r1-0.test.ts`:
manifest via `loadFromManifestUrl` with a fake fetch, private load steps stubbed):
- async awake (200 ms): `_onUpdate/_onFixedUpdate/_onLateUpdate` called while pending → no start/update/fixedUpdate/
  lateUpdate logged; after `await run()` one `_onUpdate` → start then update, `ready === true`.
- sync awake: first `_onUpdate` after `run()` resolves runs start + update (base behaviour).
- async `_loadEntryScene` pending after awake resolved → still no start.
- dirty: awake rejects → `run()` rejects, `_onUpdate` afterwards runs nothing, no throw.
- `unload()` while awake pending → later `_onUpdate` runs nothing.
**Done when:** `npx vitest run tests/ScenarioAwaitAwake.test.ts tests/ScenarioResult.test.ts tests/ScenarioScriptRegistration.test.ts` passes; `npm run typecheck` clean.
- [ ] DW-1.1 no entry start/update/fixedUpdate/lateUpdate before awake (and entry scene) resolve
- [ ] DW-1.2 sync-awake scenarios unchanged; unload/reject paths safe

## Phase 2 — Pre-linker records side-effect imports
**File scope:** WebEngineTS: `src/engine/core/scenario/Scenario.ts` (regex constant only), `tests/PrelinkSideEffectImport.test.ts` (new)
**AC:** AC-23 (first bullet)
**Risk:** risk
**Depends on:** Phase 1 (same file; tiny, can be done by the same coder)
Steps: replace `[\s\S]*?` in `_RELATIVE_IMPORT_RE` (`Scenario.ts:41-42`) with `` [^;"'`]*? `` so an import clause
cannot run across a string or a statement end. Update the doc comment's examples list by one line
("a side-effect import followed by a `from` import are two matches"). No other change: both users (`:882`, `:947`)
reset `lastIndex`.
New test `tests/PrelinkSideEffectImport.test.ts` — through the real pre-linker, not a copied regex: build a scenario
the way `tests/ScenarioScriptRegistration.test.ts` does (find its ZIP/`loadFromData` helper), entry
`import "./a.js";\nimport { x } from "./b.js";`, run `_prelinkAllScripts()`, then read the rewritten entry source
(blob text via the `URL.createObjectURL` stub that test uses, or `_scriptBlobUrlMap`):
- both `./a.js` and `./b.js` replaced by blob URLs; both files have blob URLs (dependencies recorded).
- multi-line `import {\n a,\n b\n} from "./c.js"`, `import * as n from "./d.js"`, `export * from "./e.js"`,
  `export { y } from './f.js'` still rewritten.
- dirty: `const s = "import"; import "./a.js";` rewrites `./a.js` only; a bare `"WebEngineTS"` import untouched.
**Done when:** `npx vitest run tests/PrelinkSideEffectImport.test.ts tests/ScenarioScriptRegistration.test.ts` passes; typecheck clean.
- [ ] DW-2.1 side-effect + later from-import both recorded and rewritten
- [ ] DW-2.2 every documented import form still matches

## Phase 3 — Gradient mode and array-slot asset refs survive serialization
**File scope:** WebEngineTS: `src/engine/core/serialization/ValueSerializer.ts`,
`src/engine/core/serialization/SceneSerializer.ts`, `tests/GradientModeSerialization.test.ts` (new),
`tests/PendingAssetArraySlot.test.ts` (new)
**AC:** AC-23 (second and third bullets)
**Risk:** risk
**Depends on:** none (parallel with phases 1-2)
Steps:
1. `ValueSerializer.ts:332`: after `alphas`, add `...(gradient.mode !== GradientMode.Blend ? { mode: gradient.mode } : {})`
   (import `GradientMode` from `../particles/ParticleTypes`).
2. `ValueSerializer.ts:540`: after `setKeys`, `if (obj.mode === GradientMode.Fixed) gradient.mode = GradientMode.Fixed;`.
3. `pendingAssetRefs` element type (`:190`): add `arrayIndex?: number | null;` with a one-line doc.
4. AssetRef branch (`:587`) and Sprite branch (`:516`): add `arrayIndex: ctx.currentArrayIndex`.
5. `SceneSerializer.resolvePendingAssets` (`:2919`): replace `_assign(ref.component, ref.field, value)` with
   `_writeRef(ref.component, ref.field, ref.arrayIndex ?? null, value)`. Check any other consumer of
   `_pending`/`pendingAssetRefs` (`grep -rn pendingAssetRefs src`) — e.g. `AssetFiles`/`Prefab` re-resolve — and
   route it through the same slot rule.
New tests:
- `tests/GradientModeSerialization.test.ts`: Fixed gradient on `ParticleSystem.colorOverLifetime` survives
  `serializeGameObject`/`deserializeGameObject` (mode + every key time/colour/alpha) and `EngineObject.Instantiate`;
  a Blend gradient's serialized JSON has no `mode` key (U-6) and reads back Blend; JSON with `mode: "Bogus"` reads Blend.
- `tests/PendingAssetArraySlot.test.ts` (shape of repro E6-…-r1-3): `[AssetRef ga, AssetRef gb]` with only `ga`
  bound → after binding `gb` and `resolvePendingAssets()`, field is an array, `[0] === a`, `[1] === b`; a
  non-array AssetRef still assigns the field (base); a Sprite in slot 1 resolves into slot 1; dirty: field replaced
  by a non-array before resolve → nothing written, no throw.
**Done when:** `npx vitest run tests/GradientModeSerialization.test.ts tests/PendingAssetArraySlot.test.ts tests/Serialization.test.ts tests/FormatVersions.test.ts` passes; typecheck clean.
- [ ] DW-3.1 Fixed mode survives serialize/deserialize and Instantiate; Blend JSON unchanged
- [ ] DW-3.2 unresolved array element resolves into its own slot only

## Phase 4 — Integrator
**File scope:** WebEngineTS: `CHANGELOG.md`
**AC:** AC-22, AC-23
**Risk:** normal
`## [Unreleased]` → `### Fixed`: entry `start`/`update` wait for an async `awake` (and the entry scene); side-effect
relative imports are pre-linked; `GradientMode.Fixed` is saved; unresolved array asset refs fill their own slot.
No measured number changes. Full gate: `npx vitest run`, `npm run typecheck`.
- [ ] DW-4.1 CHANGELOG entries present
- [ ] DW-4.2 full suite and typecheck green

**Parallelism:** phases 1 → 2 sequential (same file); phase 3 in parallel with both (disjoint files).
