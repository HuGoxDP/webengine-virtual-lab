# BH1-E6 research: awake before start, pre-linker side-effect imports, Gradient mode, asset array slots
**Status:** confirmed (autonomous). **Date:** 2026-12-03. Read against `origin/ms/3` (`7227c05`).
Spec: MS-3 AC-22, AC-23; U-6.
## Findings (verified in code)
- r1-0 — `src/engine/core/scenario/Scenario.ts:556-589` `run()` sets `_loadState = Running` (so `isRunning` is true) and assigns `_entryPoint` before `await this._entryPoint._systemInit(context)`. The loop (`Application.ts:942-960`) calls `scenario._onFixedUpdate/_onUpdate/_onLateUpdate` whenever `isRunning`, and those (`Scenario.ts:656-678`) only test `_entryPoint`, so `ScenarioBehaviour._systemUpdate` runs `start()`/`update()` while an async `awake()` is pending.
- r1-1 — `Scenario.ts:41-42` `_RELATIVE_IMPORT_RE` = `(?:import|export)\s+(?:[\s\S]*?\s+from\s+|)(["'])(\.\.?\/[^"']+)\1`. For `import "./a.js"; … import { x } from "./b.js"` the lazy `[\s\S]*?` branch is tried first and succeeds by running across `"./a.js"` up to the later `from "./b.js"`, so `./a.js` is neither a dependency (`:884`) nor rewritten (`:947-950`).
- r1-2 — `src/engine/core/serialization/ValueSerializer.ts:332-341` writes `colors`/`alphas` only; read side `:540-551` builds `new Gradient()` (mode Blend, `particles/Gradient.ts:42`). Instantiate clones through the same serializer (`SceneSerializer._cloneGameObject`), so both paths lose `GradientMode.Fixed`.
- r1-3 — `ValueSerializer.ts:587-591` (AssetRef) and `:516-521` (Sprite) push `pendingAssetRefs` without `ctx.currentArrayIndex`, although GO/component refs carry it (`:606,626`). `SceneSerializer.resolvePendingAssets` (`SceneSerializer.ts:2904-2925`) calls `_assign(component, field, value)`, replacing the whole array with one asset. `SceneSerializer._writeRef(owner, field, arrayIndex, value)` (`:3028-3041`) already does slot-or-field.
## Chosen fix
- AC-22: a private `Scenario._entryReady` flag, false on run start and in `unload()`, set true at the end of the `run()` try (after awake **and** `_loadEntryScene`, before the "Running" log). The three `_on*Update` methods require it. Gate in `Scenario`, not `ScenarioBehaviour`: `tests/ScenarioResult.test.ts` drives `ScenarioBehaviour._systemUpdate()` without `_systemInit`.
- AC-23 regex: the clause may not cross a quote or `;`: `(?:import|export)\s+(?:[^;"'\`]*?\s+from\s+|)(["'])(\.\.?\/[^"']+)\1`.
- AC-23 gradient: write `mode: "Fixed"` only when `mode !== Blend` (Blend JSON stays byte-identical, U-6); read `obj.mode === GradientMode.Fixed` → set it.
- AC-23 slot: add optional `arrayIndex?: number | null` to `pendingAssetRefs`, record `ctx.currentArrayIndex` in the AssetRef and Sprite branches, resolve with `_writeRef(ref.component, ref.field, ref.arrayIndex ?? null, value)`.
## Rejected
- Assigning `_entryPoint` only after awake: `unload()` during awake must still call `_systemDestroy`, and the result sink is installed before awake.
- A real JS parser for imports: out of scope; the regex still documents that it matches tokens, not grammar.
- Always writing `mode`: changes every saved Blend gradient's JSON (U-6 says Blend round-trips as on the base).
## Unity reference
Unity never calls Start/Update before Awake returns; Gradient serialises `mode`; an unresolved object in
`T[]` slot i stays slot i (fileID per element).
## Risks to unchanged behaviour
- `_onFrameRendered` still fires during a pending awake (first-frame stamp); not in this AC — BH1-E8 owns `timeToFirstFrame`. Do not change it here.
- A scenario whose entry `start()` relied on running before `_loadEntryScene` finished now sees the scene built — the intended order. U-6: Blend gradients and non-array asset refs serialise and resolve exactly as before.
