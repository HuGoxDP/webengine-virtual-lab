import { test, expect, beforeEach } from "vitest";
import { PhysicsWorld } from "../../src/engine/physics/PhysicsWorld";
import { Physics } from "../../src/engine/physics/Physics";
import { Rigidbody } from "../../src/engine/physics/Rigidbody";
import { GameObject } from "../../src/engine/core/GameObject";
import { Vector3 } from "../../src/engine/core/math/Vector3";

beforeEach(() => PhysicsWorld._reset());

test("drag 5 keeps finite", () => {
    const go = new GameObject("B");
    go.transform.position = new Vector3(0, 10, 0);
    const rb = go.addComponent(Rigidbody);
    rb.drag = 5;
    for (let i = 0; i < 10; i++) Physics._step(1 / 50);
    console.log("vy", rb.velocity.y, "py", go.transform.position.y);
    expect(Number.isNaN(rb.velocity.y)).toBe(false);
    expect(Number.isNaN(go.transform.position.y)).toBe(false);
});
test("defaults match Unity", () => {
    const rb = new GameObject("C").addComponent(Rigidbody);
    console.log("defaults", rb.drag, rb.angularDrag);
    expect(rb.drag).toBe(0);
    expect(rb.angularDrag).toBe(0.05);
});
