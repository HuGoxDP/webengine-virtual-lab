import { test, expect } from "vitest";
import { GameObject } from "../../src/engine/core/GameObject";
import { ParticleSystem } from "../../src/engine/core/particles/ParticleSystem";

test("stop() lets existing particles finish lifetime", () => {
    const go = new GameObject("p");
    const ps = go.addComponent(ParticleSystem) as any;
    ps.emissionRate = 0; ps.startSpeed = 0; ps.gravityModifier = 0;
    ps.startLifetime = 1; ps.looping = true;
    ps._allocateBuffers?.(); ps._buildPoints?.();
    ps.play();
    ps.emit(1);
    ps.stop();
    for (let i = 0; i < 5; i++) ps._simulate(0.5);
    console.log("particleCount", ps.particleCount);
    expect(ps.particleCount).toBe(0);
});
