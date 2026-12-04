import { describe, it, expect } from "vitest";
import { Mathf } from "../../src/engine/core/math/Mathf";
describe("deltaAngle", () => {
  it("180 diff is +180", () => {
    expect(Mathf.deltaAngle(0, 180)).toBe(180);
    expect(Mathf.deltaAngle(180, 0)).toBe(180);
  });
  it("moveTowardsAngle/lerpAngle", () => {
    expect(Mathf.moveTowardsAngle(0, 180, 10)).toBeCloseTo(10);
    expect(Mathf.lerpAngle(0, 180, 0.5)).toBeCloseTo(90);
  });
});
