import { test, expect } from "vitest";
import { GameObject } from "../../src/engine/core/GameObject";
import { Vector3 } from "../../src/engine/core/math/Vector3";
import { ParticleSystem } from "../../src/engine/core/particles/ParticleSystem";

test("velocityOverLifetime is constant velocity per second", () => {
    const go = new GameObject("p");
    const ps = go.addComponent(ParticleSystem) as any;
    ps.emissionRate = 0; ps.startSpeed = 0; ps.gravityModifier = 0;
    ps.startLifetime = 10; ps.looping = true;
    ps.velocityOverLifetime = new Vector3(1, 0, 0);
    ps._allocateBuffers?.(); ps._buildPoints?.();
    ps.emit(1);
    ps.play();
    for (let i = 0; i < 60; i++) ps._simulate(1 / 60);
    console.log("vx", ps._vx[0], "px", ps._px[0], "alive", ps._aliveCount);
    expect(ps._px[0]).toBeCloseTo(1, 0);
    expect(ps._vx[0]).toBeCloseTo(0, 5);
});
