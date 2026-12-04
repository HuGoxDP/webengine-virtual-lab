import { test, expect } from "vitest";
import { Mathf } from "../../src/engine/core/math/Mathf";
test("two smoothDamp results are independent", () => {
  const rx = Mathf.smoothDamp(0, 10, 0, 0.3, Infinity, 0.016);
  const x0 = rx[0], v0 = rx[1];
  const ry = Mathf.smoothDamp(5, 100, 3, 0.3, Infinity, 0.016);
  expect(rx).not.toBe(ry);
  expect(rx[0]).toBe(x0);
  expect(rx[1]).toBe(v0);
});
