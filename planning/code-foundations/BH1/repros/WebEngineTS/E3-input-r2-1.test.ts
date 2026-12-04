import { test, expect } from "vitest";
import { Input } from "../../src/engine/core/Input";
const n = (d: number, m: number): number => (Input as any)._notches(d, m);
test("Firefox 3-line notch equals Chrome 100px notch", () => {
    console.log("line3=", n(3, 1), "px100=", n(100, 0));
    expect(n(3, 1)).toBeCloseTo(n(100, 0), 1);
});
