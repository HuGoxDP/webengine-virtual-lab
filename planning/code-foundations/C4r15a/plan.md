# Plan: C4r15a — Library `ToggleVisibility` restores only what it hid
**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 1
**Check-ins:** quiet
**Size:** XS (≈ 10 non-test lines). **Base:** `origin/ms/2` (C4r15 landed, `14e00ec`). Covers ROADMAP row **C4r15a**.
---
## Context
**Problem:** the second key press enables every renderer, also those the author had disabled. Facts and decisions D1–D4:
`code-foundations/C4r15a/research.md`. **Read it first.**
**Success:** the second press restores exactly the renderers the first press disabled.

## Constraints
- **Test guard:** no existing file under `app/e2e/` changes; `C4r15.mjs` stays green unmodified.
- The source must compile under the editor's Babel and under strict `tsc` (public overrides, explicit field types); no new import.
- Not touched: `library.service.ts`, `play-mode.service.ts`, any other Library source.
- Browser checks inside `editor-e2e.lock`; every wait ≤ 30 s.

---
## Implementation Phases

### Phase 1: Remember the hidden renderers
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/library/ToggleVisibility.ts, app/e2e/checks/C4r15a.mjs
**AC:** MS-3 (to be assigned): two presses of the toggle key leave a renderer the author had disabled disabled.
**Risk:** normal

**Goal:** hide then show returns every renderer to the state it had before the hide.

**Scope:**
- IN: inside the source string: `private _hid: Renderer[] = [];` beside `_hidden`; `update()` returns early when the key is not down; on hide
  `this._hid = this.gameObject.getComponentsInChildren(Renderer, true).filter(r => r.enabled);` and each gets `enabled = false`; on show each of `_hid` that
  `exists()` gets `enabled = true`, then `this._hid = []`. Keep the "stay active" comment; class comment: "restores only what it hid".
- OUT: the serialized `key` field, the type name, files already copied into projects.

**Edge cases:** no renderer at all; all already disabled; a child destroyed between the presses; a child on an inactive object; a third press after the author
re-enabled a renderer.

Check fixture: the check wires `Input` and sends pulses as `C4r15.mjs` does, with its own copies of `state` and `pulse`.

**Done when:**
- [ ] DW-1.1: root renderer on, child A on, child B disabled before Play: press 1 → all off; press 2 → root and A on, **B off**.
- [ ] DW-1.2: enable B by hand in Play while shown, press 3 → all off, press 4 → all three on.
- [ ] DW-1.3 (dirty): destroy child A while hidden, press again → no page error, root on, B in its pre-hide state.
- [ ] DW-1.4 (dirty): an object without renderers: two presses, no page error, `update` keeps ticking.
- [ ] DW-1.5 (no browser part, first in the same file): import `../../src/app/library/ToggleVisibility.ts`; `TOGGLE_VISIBILITY_SOURCE` contains
  `typeName: "ToggleVisibility"` and `public key = "KeyV"`, and its only import is from `"WebEngineTS"`.
- [ ] DW-1.6: `npx tsc -p tsconfig.app.json --noEmit` exits 0 in `app`; `ONLY=C4r15` runs both checks green.
- [ ] DW-1.7 (by hand, recorded in the commit body): the source written to a file in the OS temp dir compiles with `tsc --noEmit --strict --experimentalDecorators`
  against the editor's installed `WebEngineTS` types.
**Done when (command):** `ONLY=C4r15 node e2e/run-checks.mjs http://localhost:4200/`

**Difficulty:** LOW · **Uncertainty:** low.

---
## Test Coverage
**Level:** 100% of the changed routine.
## Test Plan
- [ ] `app/e2e/checks/C4r15a.mjs`, importing only `../lib/harness.mjs` and the source module.
- [ ] Must fail on the base (record "fails on base: yes"): DW-1.1, DW-1.3 (B turns on). Dirty: DW-1.3, DW-1.4.
---
## Notes
- No serial file: disjoint from C4r9a, EdInput and C4r12a; can be built in parallel. Its check drives `Input` itself, so it is green before and after EdInput
  (`PlayInputService.start()` disposes the check's own listeners and attaches its own).
