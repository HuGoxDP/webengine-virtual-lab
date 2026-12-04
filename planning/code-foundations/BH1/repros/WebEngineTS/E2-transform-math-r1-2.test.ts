import { describe, it, expect } from "vitest";
import { Quaternion } from "../../src/engine/core/math/Quaternion";
import { Vector3 } from "../../src/engine/core/math/Vector3";
describe("lookRotation parallel", () => {
  it("short up forward is finite", () => {
    const q = Quaternion.lookRotation(new Vector3(0, 0.5, 0));
    expect([q.x,q.y,q.z,q.w].every(Number.isFinite)).toBe(true);
  });
  it("long up forward is finite", () => {
    const q = Quaternion.lookRotation(new Vector3(0, 5, 0));
    expect([q.x,q.y,q.z,q.w].every(Number.isFinite)).toBe(true);
  });
});
