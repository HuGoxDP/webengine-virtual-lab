import { test, expect, beforeEach } from "vitest";
import { PhysicsWorld } from "../../src/engine/physics/PhysicsWorld";
import { Rigidbody } from "../../src/engine/physics/Rigidbody";
import { BoxCollider } from "../../src/engine/physics/BoxCollider";
import { GameObject } from "../../src/engine/core/GameObject";

beforeEach(() => { PhysicsWorld._reset(); });

test("layer change updates collision filter", () => {
    const go = new GameObject("P");
    const rb = go.addComponent(Rigidbody);
    go.addComponent(BoxCollider);
    go.layer = 8;
    expect(rb._body!.collisionFilterGroup).toBe(1 << 8);
});
