// BH1-E2: translate and setPositionAndRotation work in engine (Unity) space.
import { test, expect } from "vitest";
import { GameObject } from "../src/engine/core/GameObject";
import { Vector3 } from "../src/engine/core/math/Vector3";
import { Quaternion } from "../src/engine/core/math/Quaternion";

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

test("setPositionAndRotation with parent position", () => {
    const p = new GameObject("p");
    p.transform.position = new Vector3(0, 0, 10);
    const c = new GameObject("c");
    c.transform.setParent(p.transform, false);
    c.transform.setPositionAndRotation(new Vector3(0, 0, 12), Quaternion.identity);
    expect(c.transform.position.z).toBeCloseTo(12);
    expect(c.transform.localPosition.z).toBeCloseTo(2);
});
test("rotated parent", () => {
    const p = new GameObject("p");
    p.transform.rotation = Quaternion.euler(0, 90, 0);
    const c = new GameObject("c");
    c.transform.setParent(p.transform, false);
    c.transform.setPositionAndRotation(new Vector3(0, 0, 0), Quaternion.identity);
    const r = c.transform.rotation;
    expect(Math.abs(r.w)).toBeCloseTo(1);
});
