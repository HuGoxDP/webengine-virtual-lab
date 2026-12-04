import { test, expect, vi } from "vitest";
import { CinemachinePOVAim } from "../../src/engine/core/cinemachine/CinemachinePOVAim";
import { CinemachineFlyBody } from "../../src/engine/core/cinemachine/CinemachineFlyBody";
import { CameraState } from "../../src/engine/core/cinemachine/CinemachineCore";
import { GameObject } from "../../src/engine/core/GameObject";
import { Vector3 } from "../../src/engine/core/math/Vector3";
import { Quaternion } from "../../src/engine/core/math/Quaternion";
import { Input } from "../../src/engine/core/Input";
import { KeyCode } from "../../src/engine/core/KeyCode";

test("mouse right turns right (forward.x > 0)", () => {
    const go = new GameObject("p");
    const pov = go.addComponent(CinemachinePOVAim);
    pov.requirePointerLock = false;
    vi.spyOn(Input, "mouseDelta", "get").mockReturnValue({ x: 10, y: 0, clone() { return this; } } as any);
    const q = pov.computeRotation(new Vector3(0,0,0), new CameraState(new Vector3(0,0,0), Quaternion.identity.clone(), 60), 0.016);
    const f = Vector3.forward.rotatedBy(q);
    console.log("forward", f.x, f.y, f.z);
    expect(f.x).toBeGreaterThan(0);
});

test("A strafes left (x decreases)", () => {
    const go = new GameObject("f");
    const fly = go.addComponent(CinemachineFlyBody);
    vi.spyOn(Input, "getKey").mockImplementation((k: any) => k === KeyCode.KeyA);
    vi.spyOn(Input, "getMouseButtonDown").mockReturnValue(false);
    vi.spyOn(Input, "getKeyDown").mockReturnValue(false);
    const st = new CameraState(new Vector3(0,0,0), Quaternion.identity.clone(), 60);
    const p = fly.computePosition(st, 0.1);
    const p2 = fly.computePosition(st, 0.1);
    console.log("pos", p2.x, p2.y, p2.z);
    expect(p2.x).toBeLessThan(0);
});
