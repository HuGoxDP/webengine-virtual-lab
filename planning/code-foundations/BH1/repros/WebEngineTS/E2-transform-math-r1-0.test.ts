import { test, expect } from "vitest";
import { GameObject } from "../../src/engine/core/GameObject";
import { Vector3 } from "../../src/engine/core/math/Vector3";

test("translate advances z from nonzero", () => {
    const go = new GameObject("a");
    go.transform.position = new Vector3(0, 0, 5);
    go.transform.translate(new Vector3(0, 0, 1));
    expect(go.transform.position.z).toBeCloseTo(6, 4);
});
test("child under parent z=10", () => {
    const p = new GameObject("p");
    p.transform.position = new Vector3(0, 0, 10);
    const c = new GameObject("c");
    c.transform.parent = p.transform;
    c.transform.localPosition = new Vector3(0, 0, 0);
    c.transform.translate(new Vector3(0, 0, 1));
    expect(c.transform.position.z).toBeCloseTo(11, 4);
});
