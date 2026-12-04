# Plan: C5 — Stage 13, Play and Game view (overview; never claimed on its own)

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Verdict I: Q1–Q4 pass; Q5–Q8 and Q10 not `fail` (see C5a amendment 4). The assumption 'P, or one Application per page' is void: the verdict decides.

**Created:** 2026-11-30
**Status:** draft (not reviewed; workers do not build it)
**Complexity:** complex
**Review cadence:** 2
**Check-ins:** quiet
**Size:** L in total; every row below is S or M. **Base:** `ms/2`.
---
## Context
Research: `code-foundations/C5/research.md` (facts 1–16, D1–D9). Done when, from the card: Play shows what the student sees; an
Inspector edit during Play acts at once and is gone after Stop; the edit scene is byte-identical after Stop; the hand-copied
loop is deleted.

## Constraints
- Test guard; the editor gate only type-checks; checks run inside `editor-e2e.lock`.
- No unpublished engine in the editor. **R1** = the release and tarball bump that bring C5b to the editor, **R2** = those that bring C5e.
- `play-mode.service.ts` is serial: C4r9a → EdInput → C4r20 (C4r16 plan, phase 6) → C5d → C5f → C5h.

## Chosen Approach
**Realm I behind a spike.** Run `Application` and the real scenario loader in the editor page. **Fallback:** P, below.

## Rejected Approaches
- **Same-origin frame:** no code isolation, no live Inspector, same thread (research, table).
- **Keep the copied loop and add the missing drivers:** it drifts again with every engine change (fact 1).

---
## Implementation Phases (rows; the phases themselves are in each row's plan)
| Row | What | Repo | Size | Needs | Design depends on C5a? |
|---|---|---|---|---|---|
| **C5a** | the spike, questions Q1–Q11 | Ed | M | C4r9 | it is the spike; plan ready |
| **C5b** | one loop per `Application`, `step()`, post-processing reset | E | S | C6r3 | no; plan ready |
| **C5c** | pure modules: Game view geometry, play package | Ed | S | — | no; plan ready |
| **C5d** | `Ctrl+P`, tinted UI in Play, Clear on Play | Ed | S | C4r9a, EdInput, C4r16 group | no; plan ready |
| C5e | engine: host-sized surface, keys only while the canvas has focus | E | S | C5a, C5b | yes |
| C5f | Play through `Application` and the loader; the copied loop deleted | Ed | M | C5a, C5c, C5d, C4r11, C4r17, EdInput, R2 | yes |
| C5g | Game tab: aspect, scale, Maximize On Play, Stats | Ed | M | C5f | yes |
| C5h | Pause / Step, `Ctrl+Shift+P`, `Ctrl+Alt+P`, Error Pause | Ed | S | C5g, R1 | yes |
| C5i | live Hierarchy and Inspector; what Stop throws away | Ed | M | C5f | yes |

The plans of C5e–C5i are written by a Claude pass after C5a's verdict is recorded. They are not guessed here; what each verdict fixes:

### Decision branches after C5a
The verdict word is printed by C5a (`verdict: I | I-single | P | STOP`) and copied into `docs/unity-editor-plan.md` §3.1.

**Verdict I** (Q1, Q2, Q3, Q4, Q8 pass; Q5, Q6, Q7, Q10 not `fail`)
- **C5e** (E): one optional constructor argument of `Application` with two switches: surface size from the canvas's client box
  (`ResizeObserver`, CSS size left alone); key listeners on the canvas instead of `window`, with a held-key clear on its blur.
  Default = today, bit for bit. Built only for the switches whose question answered `needs-engine`
  (the key switch only if EdInput's filter does not cover it). If neither is needed, C5e is dropped and C5f needs no R2.
- **C5f**: Play = commit pending edits → snapshot → reload all modules → `buildPlayZip` (C5c) with proxies and the open scene
  substituted → clear → `enterPlayMode` → `new Application(gameCanvas)` → `loadScenarioFromBuffer`. Stop = `dispose()` while still in
  play → `enterEditMode` → restore. Any failure of Play ends in Stop with one error row. The selection is restored by
  sibling-index path, both ways (fact 15). Each leak Q10 lists either waits for its engine fix or is reset in Stop, named in the plan.
  Stop pressed while the loader is still awaiting must cancel (ED1 covers the engine half). C4r9a's rules stay: `session`, the scene's
  name and the single-scene repair in `stop()` (the loader replaces the scene, so that repair now runs on every Stop). EdInput per D7.
  Must fail on the base: the entry's `awake` runs in Play; a particle system advances; byte identity after 20 cycles.
- **C5g**: geometry from C5c; Stats from `app.graphics.stats` and `app.cpuFrameTime`; Maximize hides the other panes by a class.
- **C5h**: Pause = `app.stop()`, Step = `app.step()` (C5b). Error Pause: the first error row while playing pauses.
- **C5i**: the panels already read live objects (same realm). Work: a 4 Hz refresh while playing that skips the field being
  edited; no undo entries in Play (C4r9a); a selected object that gets destroyed.

**Verdict I-single** (as I, but Q2 failed: the Scene view is wrong while the Game view is right)
- As I, except: in Play the Scene view stops drawing and says "Scene view is paused while playing"; C5g shows Game on Play. The Q2
  finding becomes an engine gap row with C5a's evidence.

**Verdict P** (neither of the above, and Q11 passed)
- C5e is dropped. **C5f**: Play sends the compiled ZIP (no proxies, built by C5c) to `PlayerHost` in the Game tab; the edit world is
  never touched, so Stop is `dispose()` and byte identity holds by construction. New rows first: serve `player.html`, `player.js` and the
  standalone bundle under `/editor/player/` with the headers of `player.nginx.conf` (Ed + VL), and `frame-src 'self'` in
  `csp-editor.conf` (VL, against C4r17 D10, with its reason).
- **C5h** has Pause only. **C5i** shows the edit world greyed out with "not live while playing". The owner decides whether to buy the
  live protocol; until then the card's "Inspector during play" is marked not delivered.

**Verdict STOP** (nothing ran): today's loop stays, EdInput is built as its own row, and a Claude pass starts from the evidence.

---
## Test Coverage
**Level:** per row.
## Test Plan
- [ ] Integration (after C5f): the 20-cycle byte-identity check of C5a's Q4, driven through the Play button.
- [ ] Manual: none.

## Assumptions
| Assumption | Confidence | Verify Before Phase | Fallback If Wrong |
|---|---|---|---|
| Proxy modules keep one class per name | medium | C5a Q3 | P |
| Two renderers can share one `THREE.Scene` | medium | C5a Q2 | I-single |
| Repeated `new Application`/`dispose` frees its context | medium | C5a Q8 | P, or one `Application` per page (decided from Q8's numbers) |

## Decision Log
| Decision | Alternatives Considered | Rationale | Phase |
|---|---|---|---|
| Realm I first | S, P | research table; owner decision 4 | C5a |
| Play after C4r17 | its own question at Play | one gate, one place | C5f |

---
## Notes
- C5 closes when C5f–C5i are done or explicitly dropped by a verdict. B7's Build And Run reuses C5c's package and `PlayerHost`.
