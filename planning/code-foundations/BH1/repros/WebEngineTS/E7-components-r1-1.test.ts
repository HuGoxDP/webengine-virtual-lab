import { test, expect, beforeEach } from "vitest";
import { GameObject } from "../../src/engine/core/GameObject";
import { ScriptableBehaviour } from "../../src/engine/core/ScriptableBehaviour";
import { Vector3 } from "../../src/engine/core/math/Vector3";
import { Physics } from "../../src/engine/physics/Physics";
import { BoxCollider } from "../../src/engine/physics/BoxCollider";
import { Rigidbody } from "../../src/engine/physics/Rigidbody";

class Rec extends ScriptableBehaviour {
    public readonly events: string[] = [];
    public onCollisionEnter(): void { this.events.push("enter"); }
    public onCollisionExit(): void { this.events.push("exit"); }
}
beforeEach(() => Physics._reset());

test("sleeping box fires no exit", () => {
    const floor = new GameObject("Floor");
    floor.transform.position = new Vector3(0, 0, 0);
    floor.addComponent(BoxCollider).size = new Vector3(10, 1, 10);
    const go = new GameObject("Box");
    go.transform.position = new Vector3(0, 1, 0);
    go.addComponent(BoxCollider).size = new Vector3(1, 1, 1);
    const rb = go.addComponent(Rigidbody);
    const rec = go.addComponent(Rec);
    for (let i = 0; i < 400; i++) Physics._step(1 / 50);
    console.log("events", rec.events.join(","), "y", go.transform.position.y);
    expect(rec.events).not.toContain("exit");
});
