# BH1-E7b plan: cinemachine input directions, ParticleSystem velocityOverLifetime and stop()

**Status:** ready. **Date:** 2026-12-03. **Size:** S. **Risk:** normal. Spec: `.workers/milestones/MS-3/spec.md` AC-26, AC-27. Research: research.md.
Rule: no existing test is edited; new test files only. Repros to copy setup from: `E:/Projects/WebstormProjects/WebEngine/planning/code-foundations/BH1/repros/WebEngineTS/E7-components-r1-2.test.ts`, `-r1-3`, `-r1-4`.

## Phase 1 - cinemachine directions
**File scope:** WebEngineTS: src/engine/core/cinemachine/CinemachinePOVAim.ts, src/engine/core/cinemachine/CinemachineFlyBody.ts, tests/CinemachineInputDirections.test.ts (new)
**AC:** AC-26. **Risk:** normal
Steps: POVAim line ~81 `let dyaw = delta.x * this.sensitivity;` (drop the minus; update the nearby comment if it mentions the sign). FlyBody lines 61-62: KeyA subtracts `right`, KeyD adds it; replace the "User-confirmed correct WASD mapping" comment with one short line ("A/D strafe along -/+ right").
New test cases: POV with `requirePointerLock = false`, `Input.mouseDelta` mocked (x=10): yaw grows, `Vector3.forward.rotatedBy(q).x > 0`; x=-10: `< 0`; y delta still looks down for +y (forward.y < 0); damping 0 and 0.5 both turn right; FlyBody from identity: KeyA only gives `x < 0`, KeyD only `x > 0`, W gives `z > 0`, A+W normalised (length of the step = speed*dt within 1e-6); with a 90 degree yaw `right` rotates (D then moves along the rotated right).
**Done when:** `npx vitest run tests/CinemachineInputDirections.test.ts tests/CinemachineBrainBlend.test.ts tests/EditModeCinemachine.test.ts` passes.
- [ ] DW-1.1 mouse right gives forward.x > 0 from a +Z start
- [ ] DW-1.2 A moves toward -X, D toward +X from identity rotation
- [ ] DW-1.3 W/S and pitch unchanged

## Phase 2 - particles
**File scope:** WebEngineTS: src/engine/core/particles/ParticleSystem.ts, tests/ParticleVelocityStop.test.ts (new)
**AC:** AC-27. **Risk:** normal
Steps in `_simulate` (line ~375):
- Early return becomes `if (this._paused) return; if (!this._playing && this._aliveCount === 0) return;` (keep the buffer guard).
- Wrap the start-delay block, `this._time += dt`, the emission and burst block and the finished-check in `if (this._playing) { ... }`; leave `emitting` computed inside it. The "alive particles" loop stays outside and always runs.
- In the loop do not add `vol` into `_vx/_vy/_vz`: keep `vy += g * dt;` store velocities as is, and move with `const px = this._px[i] + (vx + (vol ? vol.x : 0)) * dt;` (same for y with `vy`, z with `vz`). The compaction block copies only the stored velocity, unchanged.
- Doc comment of `stop()`: "Stops emission; existing particles finish their lifetime. Pass true to remove them."
New test cases (drive `_simulate` like the repros; call `_allocateBuffers`/`_buildPoints` as they do): `velocityOverLifetime=(1,0,0)`, startSpeed 0, gravity 0, one particle (lifetime 10): after 1 s of 1/30 s steps `_px[0]` = 1 +- 0.05, after 1 s of 1/120 s steps also 1 +- 0.05, stored `_vx[0]` stays 0; with gravityModifier 1 the y velocity still integrates (-9.81 after 1 s); `stop()` with 2 particles of lifetime 1, no emission: during the next 0.5 s step they move (startSpeed 1) and age, after 1.5 s `particleCount` is 0, nothing new is emitted although `emissionRate` is 10 and bursts exist; `stop(true)` clears at once; `play()` after a stop emits again; a paused system does not move; a never-played system with `emit(1)` simulates (documented).
**Done when:** `npx vitest run tests/ParticleVelocityStop.test.ts tests/Particles.test.ts tests/ParticleShapeSampling.test.ts` passes.
- [ ] DW-2.1 velocityOverLifetime moves 1 +- 0.05 units per second at 30 and 120 fps
- [ ] DW-2.2 stop() emits nothing new; existing particles move, age and die
- [ ] DW-2.3 pause, clear, looping and finished-system behaviour unchanged (existing Particles tests green)

## Phase 3 - Integrator
CHANGELOG (engine `CHANGELOG.md`, newest section). *Changed*: "`ParticleSystem.velocityOverLifetime` is a velocity in units per second (it was added to each particle's velocity every frame, so it behaved as a frame-rate dependent acceleration); simulated particle positions change for scenes that set it." *Fixed*: `CinemachinePOVAim` mouse right turns right; `CinemachineFlyBody` A strafes left and D right; `ParticleSystem.stop()` lets existing particles finish instead of freezing them. Full gate: `npm run typecheck && npx vitest run`.
- [ ] DW-3.1 CHANGELOG entries (velocityOverLifetime flagged as moving a number)
- [ ] DW-3.2 full gate green

**Parallelism:** phases 1 and 2 are independent (disjoint files); run in parallel. **Hub files:** CHANGELOG.md only; no other MS-3 row edits ParticleSystem.ts or the cinemachine files (E5b/E6 touch other graphics and serialization files; confirm at merge).
