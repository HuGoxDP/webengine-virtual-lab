# BH1-E7a plan: Rigidbody drag, sleep without Exit, force at COM, contact normals, runtime layer

**Status:** ready. **Date:** 2026-12-03. **Size:** M. **Risk:** risk (physics numbers). **Research:** research.md.
**Spec:** `.workers/milestones/MS-3/spec.md` AC-24, AC-25 (U-6; decisions "Drag mapping", "Rigidbody API",
"Contact normal"; "CHANGELOG checks").
Rule: existing tests are never modified; new test files only. No existing assertion pins these bugs (checked
`tests/Physics.test.ts`, `CollisionCallbacks.test.ts`, `Serialization.test.ts:981-991`, `RigidbodyGravity.test.ts`);
if a gate run shows one does, stop and report it — it is not on the spec's Test-edits list.

**Hub files:** `src/engine/core/GameObject.ts` — also BH1-E1b (adds `_systemStart` ~line 1128) and possibly
BH1-E1c; this row only changes the `layer` field (line 66) and adds one static hook. `src/engine/physics/Physics.ts` —
BH1-DE1 resets `LayerCollisionMatrix` in `Application.dispose()`, not here; no known overlap. `CHANGELOG.md` — every
engine row (AC-24 reads the newest section: keep this entry in `## [Unreleased]` → `### Changed`).

## Phase 1 — Drag in Unity units, Unity defaults
**File scope:** WebEngineTS: `src/engine/physics/Rigidbody.ts`, `tests/RigidbodyDrag.test.ts` (new)
**AC:** AC-24 (bullets 1, 2, 4)
**Risk:** risk
Steps:
1. Fields `private _drag = 0; private _angularDrag = 0.05;` and a private static
   `_damping(v) = Math.min(1 - Math.exp(-Math.max(0, v)), 0.999999)` (non-finite `v` → treat as 0).
2. `drag` getter returns `_drag`; setter stores `value` and writes `_body.linearDamping = _damping(value)`.
   Same for `angularDrag` → `angularDamping`. Keep `@SerializedField()` on the getters.
3. Constructor: after creating the body, `this._body.linearDamping = Rigidbody._damping(this._drag)` and the angular one.
New test `tests/RigidbodyDrag.test.ts` (`Physics._reset()` in `beforeEach`; a body with a BoxCollider, `useGravity = false`):
- `drag = 5`, velocity (10, 0, 0), 50 × `Physics._step(0.02)` → speed finite and within 10 % of `10·e⁻⁵`; position finite.
- `drag = 0` keeps 10 m/s; `drag = 1e6` is finite and ~0.
- new Rigidbody: `drag === 0`, `angularDrag === 0.05`, `_body.angularDamping ≈ 1 − e^−0.05`.
- getters return the set value (0.4, 5, 0.01) — U-6 round trip through `serializeGameObject`/`deserializeGameObject`
  keeps `drag 0.01` and `angularDrag 0.9` exactly.
- dirty: `drag = -3` → damping 0, getter returns what was set (document either choice in the test name).
**Done when:** `npx vitest run tests/RigidbodyDrag.test.ts tests/Serialization.test.ts tests/RigidbodyGravity.test.ts` passes; `npm run typecheck` clean.
- [ ] DW-1.1 drag 5 decays to 10·e⁻⁵ ± 10 % in 1 s, never NaN
- [ ] DW-1.2 defaults 0 / 0.05; getters return set values; serialization unchanged

## Phase 2 — Force at the centre of mass, waking, worldCenterOfMass
**File scope:** WebEngineTS: `src/engine/physics/Rigidbody.ts`, `tests/AddForceAtCenterOfMass.test.ts` (new)
**AC:** AC-25 (bullet 1); supports AC-24 bullet 3 (waking)
**Risk:** risk
**Depends on:** Phase 1 (same file)
Steps:
1. `public get worldCenterOfMass(): Vector3` → `new Vector3(body.position.x, y, z)` with a one-line doc (Unity name).
2. `addForceAtPosition`: `relativePoint = position − _body.position` (reuse a static CANNON.Vec3, no allocation).
3. `velocity`/`angularVelocity` setters, `addForce`, `addTorque`, `addForceAtPosition`: call `this._body.wakeUp()`
   (Unity wakes on these). Not in `isKinematic` or the getters.
New test `tests/AddForceAtCenterOfMass.test.ts`:
- body at (5, 3, −2): `addForceAtPosition((0,0,10), rb.worldCenterOfMass)` then one step → angular velocity ≈ 0, linear > 0.
- force at `worldCenterOfMass + (0,1,0)` → non-zero angular velocity about the expected axis (sign check).
- `worldCenterOfMass` equals transform position after a step.
- sleeping body (`rb.sleep()`): `rb.velocity = …` → `isSleeping === false`; same for `addForce`.
**Done when:** `npx vitest run tests/AddForceAtCenterOfMass.test.ts tests/Physics.test.ts` passes; typecheck clean.
- [ ] DW-2.1 force at worldCenterOfMass adds no torque off-origin
- [ ] DW-2.2 velocity/force writes wake a sleeping body

## Phase 3 — Contacts: per-receiver normals, no Exit while asleep
**File scope:** WebEngineTS: `src/engine/physics/Physics.ts`, `tests/ContactNormalPerReceiver.test.ts` (new),
`tests/SleepNoExit.test.ts` (new)
**AC:** AC-24 (bullet 3), AC-25 (bullet 2)
**Risk:** risk
**Depends on:** none (parallel with phases 1-2; uses `_body.sleepState` only)
Steps in `Physics._processCollisions` (`Physics.ts:151-222`):
1. Pair record gets `contactsA: ContactPoint[]` and `contactsB: ContactPoint[]` instead of `contacts`.
   `_appendContact(contact, aIsBi, outA, outB)`: point as today; `n = ni`; A's normal = `aIsBi ? −n : n`,
   B's = the negation of A's. `aIsBi = (bodyA === contact.bi)`. Dispatch A with `contactsA`, B with `contactsB`.
2. Exit loop: before deleting a missing pair, `if (Physics._restingAsleep(pair.a, pair.b)) continue;`.
   `_restingAsleep(a, b)`: both `exists()`, `enabled`, `gameObject.activeInHierarchy`; bodies `a._getBody()`,
   `b._getBody()` non-null and in `world.bodies`; each is STATIC or `sleepState === CANNON.Body.SLEEPING`, at least one
   SLEEPING; after `updateAABB()` on both, their AABBs grown by 0.05 overlap. Triggers use the same rule.
New tests:
- `tests/ContactNormalPerReceiver.test.ts` (repro E7-…-r1-6 shape, both creation orders): box on floor, one step →
  box `contacts[0].normal.y > 0.7`, floor `< −0.7`; also `onCollisionStay`; box beside a wall on +X → box normal.x < −0.7.
- `tests/SleepNoExit.test.ts` (repro E7-…-r1-1 shape, 400 steps of 1/50): box sleeps (`isSleeping`), events contain
  `enter` and no `exit`; then `rb.velocity = (0, 20, 0)` and step until clear → exactly one `exit`; second case: lift by
  `transform.position = (0, 50, 0)` + `_syncTransformToBody()` while asleep → one `exit` next step; trigger version →
  no `triggerExit` while asleep on a trigger floor; dirty: `destroyImmediate()` of the floor while the box sleeps →
  the box hears `exit` (survivor rule, `CollisionCallbacks.test.ts:207`).
**Done when:** `npx vitest run tests/ContactNormalPerReceiver.test.ts tests/SleepNoExit.test.ts tests/CollisionCallbacks.test.ts tests/Physics.test.ts` passes; typecheck clean.
- [ ] DW-3.1 each receiver's normal points from the other collider toward it
- [ ] DW-3.2 no Exit while a body sleeps on its contact; Exit once lifted, teleported or destroyed

## Phase 4 — Runtime layer change reaches the collision filter
**File scope:** WebEngineTS: `src/engine/core/GameObject.ts`, `src/engine/physics/Collider.ts`,
`tests/LayerChangeFilter.test.ts` (new)
**AC:** AC-25 (bullet 3)
**Risk:** risk
**Depends on:** none (parallel with phases 1-3)
Steps:
1. `GameObject.ts:66`: `private _layer = EngineSettings.Layers.DEFAULT;` plus `get layer()` / `set layer(v)` keeping
   the existing doc; setter returns early when unchanged, else stores and calls `GameObject._onLayerChanged?.(this)`.
   Add `/** @internal */ public static _onLayerChanged: ((go: GameObject) => void) | null = null;`.
   Check `grep -rn "layer" src/engine/core/serialization` and Prefab override code still read/write `go.layer`
   (accessor is transparent; nothing may rely on `Object.keys(go)`).
2. `Collider.ts` (beside `Rigidbody._onEnabled`, line 314): install
   `GameObject._onLayerChanged = go => { for (const c of go.getComponents(colliderType)) c._applyLayerFilter(); }`.
New test `tests/LayerChangeFilter.test.ts`:
- body + BoxCollider, `go.layer = 8` → `_body.collisionFilterGroup === 1 << 8` immediately and after a step.
- `LayerCollisionMatrix.ignoreLayerCollision(8, 0)`: box on layer 0 resting on a floor; switch box to 8 → next steps
  it falls through (no contact); switch back → collides again. Reset the matrix in `afterEach`.
- static collider (implicit body) follows too.
- dirty: layer set on a GameObject with no collider → no throw; same value twice → hook called once (spy).
**Done when:** `npx vitest run tests/LayerChangeFilter.test.ts tests/Physics.test.ts tests/Serialization.test.ts` passes; typecheck clean.
- [ ] DW-4.1 runtime layer change applies the matrix from the next step
- [ ] DW-4.2 layer reads/writes and serialization unchanged otherwise

## Phase 5 — Integrator
**File scope:** WebEngineTS: `CHANGELOG.md`
**AC:** AC-24, AC-25
**Risk:** normal
`## [Unreleased]` → `### Changed` (the newest section, which AC-24's check reads): "`Rigidbody.drag` and `angularDrag`
are now Unity's units (exponential decay, `damping = 1 − exp(−drag)`); defaults are `drag 0` and `angularDrag 0.05`
(were cannon's 0.01); simulated numbers change — re-measure physics benchmarks." Also under *Changed*: contact normals
point toward the receiver; velocity/force writes wake a sleeping body. `### Added`: `Rigidbody.worldCenterOfMass`.
`### Fixed`: drag > 1 no longer NaN; no Exit while asleep; `addForceAtPosition` uses the centre of mass; runtime layer
changes reach physics. Full gate: `npx vitest run`, `npm run typecheck`.
- [ ] DW-5.1 *Changed* names `drag`, `angularDrag` and the 0.05 default
- [ ] DW-5.2 full suite and typecheck green

**Parallelism:** phases 1 → 2 sequential (Rigidbody.ts); phases 3 and 4 independent of each other and of 1-2
(disjoint files) — up to three coders. Phase 3's wake-on-velocity test case needs phase 2; if run first, lift by
teleport only and add the velocity case after phase 2 lands.
