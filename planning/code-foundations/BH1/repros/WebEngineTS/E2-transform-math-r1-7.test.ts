import { describe, it, expect } from "vitest";
import { Quaternion } from "../../src/engine/core/math/Quaternion";
describe("eulerAngles range", () => {
  it("returns [0,360)", () => {
    const e = Quaternion.euler(-30, 20, 10).eulerAngles;
    const f = Quaternion.euler(0, 270, 0).eulerAngles;
    console.log(e.x, e.y, e.z, f.x, f.y, f.z);
    expect(e.x).toBeCloseTo(330, 3);
    expect(f.y).toBeCloseTo(270, 3);
  });
});
