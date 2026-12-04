# BH1-E7a research: Rigidbody drag, sleep without Exit, force at COM, contact normals, runtime layer
**Status:** confirmed (autonomous). **Date:** 2026-12-03. Read against `origin/ms/3` (`7227c05`).
Spec: MS-3 AC-24, AC-25; decisions "Drag mapping", "Rigidbody API", "Contact normal"; U-6.
## Findings (verified in code)
- r1-0 — `src/engine/physics/Rigidbody.ts:77-85`: `drag`/`angularDrag` read and write cannon `linearDamping`/`angularDamping` raw. cannon applies `v *= (1 − damping)^dt`, so damping > 1 gives NaN; defaults are cannon's 0.01 / 0.01 (Unity: 0 / 0.05).
- r1-1 — `src/engine/physics/Physics.ts:208-221`: any active pair missing from `world.contacts` fires Exit. With `world.allowSleep = true` (`PhysicsWorld.ts:27`) cannon's narrowphase drops sleeping-vs-static pairs, so a box at rest on a floor gets `onCollisionExit` while still touching.
- r1-5 — `Rigidbody.ts:199-203` `addForceAtPosition` passes the world position as cannon's `relativePoint` (an offset from the body centre), so any body away from the origin gets torque.
- r1-6 — `Physics.ts:262-274` `_appendContact` stores cannon `ni` (normal out of `bi` toward `bj`) and one `contacts` array is shared by both receivers (`:195-197`), so one side always has the wrong sign.
- r1-7 — `GameObject.layer` is a plain field (`GameObject.ts:66`); `Collider._applyLayerFilter` (`Collider.ts:281-290`) runs only on attach, so a runtime layer change never reaches `collisionFilterGroup/Mask`.
## Chosen fix
- Drag: store `_drag = 0`, `_angularDrag = 0.05`; getters return them; setters store and write `damping = min(1 − exp(−max(0, v)), 0.999999)` (spec mapping, clamped to [0, 1)). Constructor applies both. Velocity after 1 s at drag 5 = 10·e⁻⁵ exactly in the limit (per step `exp(−5·dt)`).
- Sleep: when an active pair is missing, keep it (no Exit, no Stay) if both colliders are still live, enabled and active, every non-static body of the pair is `SLEEPING`, and the two bodies' fresh AABBs (`updateAABB()`), grown by 0.05, still overlap — so a sleeping body teleported away (the `CollisionCallbacks.test.ts` "separating" shape: `transform.position` + `_syncTransformToBody`) still gets its Exit. Waking APIs wake the body (Unity): `velocity`, `angularVelocity` setters and `addForce`/`addTorque`/`addForceAtPosition` call `_body.wakeUp()`.
- COM: new read-only `worldCenterOfMass` = cannon `body.position` (cannon has no separate COM offset); `addForceAtPosition` passes `position − body.position`.
- Normals: per pair keep `contactsA` and `contactsB`; for receiver A the normal is `−ni` when A's body is `bi`, else `ni` (points from the other toward the receiver); B the opposite. Point is shared.
- Layer: `GameObject.layer` becomes an accessor over `_layer`; the setter (on change) calls a static hook `GameObject._onLayerChanged?.(this)` that `Collider.ts` installs (same pattern as `Rigidbody._onEnabled`, `Collider.ts:314`), re-running `_applyLayerFilter` on each collider of that object. Takes effect immediately, so certainly by the next step.
## Rejected
- Re-checking layers every `Physics._step` (cache per collider): O(colliders) per step, and a synchronous read after `go.layer = n` (the repro's shape) would still see the old filter.
- `world.allowSleep = false`: hides the bug, changes CPU cost and resting behaviour for all content.
- Writing `drag` raw and clamping only: not Unity's exponential decay, fails the 10·e⁻⁵ AC.
## Unity reference
Unity drag decays velocity ≈ `exp(−drag·t)`; defaults drag 0, angularDrag 0.05; a sleeping body keeps its contact
(no OnCollisionExit); `AddForceAtPosition(f, worldCenterOfMass)` adds no torque; `contacts[i].normal` points toward
the receiving collider; a layer change applies on the next simulation step; setting velocity / adding force wakes.
## Risks to unchanged behaviour
- U-6: a stored `drag`/`angularDrag` reads back the same number; the **physics** meaning of 0.01 changes by < 1 %. Content with no stored value now gets 0 / 0.05 — CHANGELOG *Changed*, simulated numbers move.
- Existing `tests/CollisionCallbacks.test.ts`, `Physics.test.ts` may assert a normal sign or an Exit after rest — if one does, it pins the bug: report it (it is **not** on the spec's Test-edits list, so do not edit it).
