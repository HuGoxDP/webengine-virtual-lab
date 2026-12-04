# Plan: C5c — Game view geometry and the play package (pure modules)

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Refuse more than 65534 entries (65535 is the ZIP64 sentinel).
> 2. `RESERVED` = all ES reserved and strict-mode words plus `await, yield, let, static, enum, null, true, false, eval, arguments, globalThis`; DW-2.2 also has `eval` and `globalThis`.
> 3. Use `floor(w × k + 1e-6)`, likewise for h.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 2
**Check-ins:** quiet
**Size:** S (≈ 230 non-test lines). **Base:** `ms/2`.
---
## Context
**Problem:** stage 13 needs a ZIP in memory and the maths of a Game view whatever the spike says. **Success:** two dependency-free modules with node tests.
Facts 1–5, D1–D5: `code-foundations/C5c/research.md`.

## Constraints
- New files only. No Angular, DOM, engine or npm import in the two modules; erasable TypeScript only; no `package.json` change.
- Type-checked by the editor's `tsc` (strict). Tests run with `node --test` under Node 24.

---
## Implementation Phases

### Phase 1: Game view geometry
**Skills:** code-foundations:cc-routine-and-class-design, code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/game-view/game-view-layout.ts, app/e2e/lib/game-view-layout.test.mjs
**AC:** MS-3 (to be assigned): for a panel, a preset and a scale the module gives the picture's place and its render size.
**Risk:** normal

**Goal:** D4.

**Scope:**
- IN, exported exactly:
  - `interface GameAspect { id: string; ratio: number | null; width: number | null; height: number | null }`
  - `GAME_ASPECTS: readonly GameAspect[]`, ids in this order: `free`, `16:9`, `16:10`, `4:3`, `9:16` (ratio set), `1920x1080`, `1280x720`, `390x844` (width and height set, ratio null)
  - `aspectById(id: string): GameAspect` — unknown → `free`
  - `interface GameLayout { left: number; top: number; width: number; height: number; renderWidth: number; renderHeight: number; scale: number }`
  - `layoutGameView(panelWidth: number, panelHeight: number, aspect: GameAspect, scale: number): GameLayout | null`
- Rules: a panel side that is not a finite number ≥ 1 → `null`; sides are floored. Scale: non-finite → 1, then clamped to [1, 5]. Base box: `free` = the panel; ratio = `width = min(W, floor(H × ratio))`,
  `height = min(H, floor(W / ratio))`; fixed size = `floor(w × k)`, `floor(h × k)` with `k = min(1, W / w, H / h)`; every side at least 1. Render size: the fixed size, otherwise the base box.
  Shown box = `floor(base × scale)`, centred: `left = floor((W − width) / 2)`, `top` likewise; both may be negative (the panel scrolls).
- OUT: a component, persistence, labels, i18n.

**Edge cases:** panel 1×1; a ratio box thinner than 1 px; a fixed size smaller than the panel (shown 1:1).

**Done when:**
- [ ] DW-1.1: panel 1000×1000: `16:9` → 1000×562 at left 0, top 219; `9:16` → 562×1000 at left 219, top 0; `1920x1080` → 1000×562, render 1920×1080; `390x844` → 390×844 at left 305, top 78;
  `16:9` with scale 2 → 2000×1124 at left −500, top −62, render 1000×562.
- [ ] DW-1.2 (dirty): `NaN`, 0, −5 and `Infinity` as a panel side → `null`; scale `NaN` and 0 → 1, 6 → 5; unknown id → `free`; panel 1×1 with `9:16` → 1×1.
**Done when (command):** in `app/`: `node --test e2e/lib/game-view-layout.test.mjs && npx tsc --noEmit -p tsconfig.app.json`

### Phase 2: The play package
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/services/play-package.ts, app/e2e/lib/play-package.test.mjs
**AC:** MS-3 (to be assigned): a project's files become a ZIP the engine's loader accepts, or a named error.
**Risk:** risk
**Security-sensitive:** yes

**Goal:** D1–D3.

**Scope:**
- IN, exported exactly:
  - `interface PlayEntry { path: string; bytes: Uint8Array }`
  - `buildPlayZip(entries: readonly PlayEntry[]): Uint8Array` — method 0, general flag bit 11, DOS date 1980-01-01, the given order, a fresh buffer
  - `playManifest(meta: unknown, entryPoint: string): string` — JSON with exactly `manifestVersion: "1.0"`, `id`, `name`, `version`, `entryPoint`, `assets: []`
  - `scriptProxy(slot: string, key: string, names: readonly string[]): string` — one line each: `const __m = globalThis[<slot>][<key>];`, `export default __m.default;`, then `export const <N> = __m[<"N">];` for each name matching
    `/^[A-Za-z_$][\w$]*$/` other than `default` and `__m`, in the given order, no repeats, reserved words left out (`RESERVED`, a constant set in the module). Slot and key are written with `JSON.stringify`.
- Refused with an `Error` whose message starts `[Play] ` and names the path or field: an empty path, a leading `/`, a backslash, a `.`, `..` or empty segment, a control character, a repeated path, more than 65535 entries, a total above 1 GiB;
  a missing, empty or non-string `id`, `name`, `version`; an entry point that is not a safe path ending in `.js`.
- OUT: reading the project, compiling, substituting the scene (C5f), asset identities (B7).

**Edge cases:** no entries (a valid empty archive); an empty file; a Cyrillic path; `bytes` that is a view into a larger buffer.

**Produces:** the three functions (C5f, B7).

**Done when:**
- [ ] DW-2.1: the archive read back by the test's own reader (end record → central directory → local headers, `node:zlib` `crc32`) has the same paths, bytes and CRCs; the entries include `assets/сцени/а.json`, an empty file and a subarray view.
- [ ] DW-2.2: `scriptProxy("__x", "scripts/A.js", ["default", "B", "B", "a-b", "class", "__m"])`, imported from a `data:` URL with `globalThis.__x` set, exports exactly `default` and `B`.
- [ ] DW-2.3 (dirty): one assertion per refused case on the message prefix; the 1 GiB case with a fake `bytes` object whose `byteLength` is large (no allocation before the check).
- [ ] DW-2.4 (dirty): a key holding a double quote, a newline and `</script>` gives importable source.
**Done when (command):** in `app/`: `node --test e2e/lib/play-package.test.mjs && npx tsc --noEmit -p tsconfig.app.json`

---
## Test Coverage
**Level:** 100% of both modules.
## Test Plan
- [ ] DW-1.1, 1.2, 2.1–2.4. All fail on the base (the modules do not exist). Dirty: DW-1.2, 2.3, 2.4.
---
## Notes
- No serial-file conflict. `tsconfig.app.json` includes `src/**/*.ts`, so both modules are type-checked though nothing imports them yet.
