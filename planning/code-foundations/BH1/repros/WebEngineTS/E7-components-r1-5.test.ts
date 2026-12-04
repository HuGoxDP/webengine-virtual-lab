import { test, expect, beforeEach } from "vitest";
import { PhysicsWorld } from "../../src/engine/physics/PhysicsWorld";
import { Physics } from "../../src/engine/physics/Physics";
import { Rigidbody } from "../../src/engine/physics/Rigidbody";
import { BoxCollider } from "../../src/engine/physics/BoxCollider";
import { GameObject } from "../../src/engine/core/GameObject";
import { Vector3 } from "../../src/engine/core/math/Vector3";
beforeEach(() => PhysicsWorld._reset());
test("force at own position adds no torque", () => {
  const go = new GameObject("B");
  go.transform.position = new Vector3(100, 0, 0);
  go.addComponent(BoxCollider);
  const rb = go.addComponent(Rigidbody);
  rb.useGravity = false;
  rb.addForceAtPosition(new Vector3(0, 10, 0), new Vector3(100, 0, 0));
  Physics._step(1 / 60);
  console.log("angVel", JSON.stringify(rb.angularVelocity));
  expect(Math.abs(rb.angularVelocity.z)).toBeLessThan(1e-3);
});
