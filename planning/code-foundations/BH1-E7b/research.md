# BH1-E7b research: cinemachine inversion, particle velocity and stop

Findings: E7-components-r1-2 (POV yaw, FlyBody A/D), r1-3 (velocityOverLifetime), r1-4 (stop freezes). AC-26, AC-27. Base 7227c05.

## Root causes
- POV yaw, cinemachine/CinemachinePOVAim.ts:81: `dyaw = -delta.x * sensitivity`. The result is `Quaternion.euler(pitch, yaw, 0)`; positive yaw turns +Z toward +X (Unity). Mouse right (delta.x > 0) therefore must give +yaw: `dyaw = delta.x * sensitivity`. Pitch (`delta.y * sensitivity`, mouse down looks down) is already right.
- FlyBody, cinemachine/CinemachineFlyBody.ts:61-62: KeyA adds `right`, KeyD subtracts it, with the comment "User-confirmed correct WASD mapping". `right = Vector3.right.rotatedBy(rot)` is +X at identity, so A moves +X. Swap the two lines (A subtracts, D adds) and drop the stale comment.
- velocityOverLifetime, particles/ParticleSystem.ts:434: `vx += vol.x` per frame, stored back into the particle velocity, so it is an acceleration of vol per frame (frame-rate dependent, growing). Unity's value is a velocity added to the stored one without being integrated into it. Fix: leave `_vx/_vy/_vz` untouched by it and move the position with `vx + vol.x`: `px = _px + (vx + vol.x) * dt`. Gravity (`vy += g * dt`) stays integrated. Result: 1 unit/second at any frame rate for a zero-speed particle.
- stop(), ParticleSystem.ts:376: `_simulate` returns when `!_playing`, and `stop()` sets `_playing = false`, so alive particles are neither moved, aged nor removed. Fix: `if (this._paused) return; if (!this._playing && this._aliveCount === 0) return;` Emission, the start delay, `_time` and bursts run only `if (this._playing)`; ageing, movement and compaction always run for alive particles. The "system finished" branch (`else if (!looping && _time > duration && alive == 0) _playing = false`) stays inside the playing branch. `isPlaying`/`isStopped` keep their meaning. After the last particle dies the loop runs once more and `_syncAttributes()` hides it; the next call early-returns.

## Rejected
- Integrating velocityOverLifetime with a separate per-particle "base velocity" array: needless; the sum form is exact for a constant.
- Making `stop()` age particles by a separate timer: the shared compaction loop already does it.
- Flipping the sign in the Brain/camera instead of POV: the engine camera convention is correct (Unity), the input mapping was inverted.

## Unity
`velocityOverLifetime` is units per second; `Stop()` (StopEmitting) lets existing particles live out their lifetime; mouse right turns right; A strafes left.

## Risks
- Existing tests: tests/Particles.test.ts and ParticleShapeSampling.test.ts: no `stop(` assertions found (grep), and no velocityOverLifetime pin found; re-run both. tests/CinemachineBrainBlend.test.ts, EditModeCinemachine.test.ts do not use POV/Fly input (grep found no KeyA/mouseDelta).
- A system never `play()`ed but fed by manual `emit()` now simulates its particles (before: frozen); intended.
- U-1..U-9 unaffected. Rendered/simulated numbers change for scenes using velocityOverLifetime: CHANGELOG *Changed* says so.
