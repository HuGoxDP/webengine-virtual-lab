import { test, expect, afterEach } from "vitest";
import { GameObject } from "../../src/engine/core/GameObject";
import { Transform } from "../../src/engine/core/Transform";
import { Vector3 } from "../../src/engine/core/math/Vector3";
afterEach(() => Transform._setDirtyTransformsEnabled(false));
test("child world position sees dirty parent", () => {
    Transform._setDirtyTransformsEnabled(true);
    const p = new GameObject("p"); const c = new GameObject("c");
    c.transform.setParent(p.transform);
    p.transform.localPosition = new Vector3(5, 0, 0);
    expect(c.transform.position.x).toBeCloseTo(5);
});
