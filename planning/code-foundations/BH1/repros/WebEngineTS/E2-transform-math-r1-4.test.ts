import { test, expect } from "vitest";
import { GameObject } from "../../src/engine/core/GameObject";

test("cycle via swapped setParent is rejected, hierarchy unchanged", () => {
    const a = new GameObject("a"), b = new GameObject("b");
    b.transform.setParent(a.transform, false);
    let threw: any = null;
    try { a.transform.setParent(b.transform, false); } catch (e) { threw = e; }
    console.log("threw:", String(threw));
    expect(threw).not.toBeInstanceOf(RangeError);
    expect(a.transform.parent).toBe(null);
    expect(b.transform.parent).toBe(a.transform);
});
test("self parent rejected", () => {
    const a = new GameObject("a");
    try { a.transform.setParent(a.transform, false); } catch (e) {}
    expect(a.transform.parent).toBe(null);
});
