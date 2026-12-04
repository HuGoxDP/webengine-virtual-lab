import { describe, test, expect, beforeEach } from "vitest";
import { GameObject } from "../../src/engine/core/GameObject";
import { ScriptableBehaviour } from "../../src/engine/core/ScriptableBehaviour";
import { Vector3 } from "../../src/engine/core/math/Vector3";
import { Physics } from "../../src/engine/physics/Physics";
import { BoxCollider } from "../../src/engine/physics/BoxCollider";
import { Rigidbody } from "../../src/engine/physics/Rigidbody";
import { Collision } from "../../src/engine/physics/Collision";

class Rec extends ScriptableBehaviour {
    public c: Collision | null = null;
    public onCollisionEnter(c: Collision): void { if (!this.c) this.c = c; }
}

describe("contact normal per receiver", () => {
    beforeEach(() => Physics._reset());
    for (const order of ["floorFirst", "boxFirst"]) {
        test(order, () => {
            const mk = (isFloor: boolean) => {
                if (isFloor) {
                    const f = new GameObject("Floor");
                    f.transform.position = new Vector3(0, 0, 0);
                    f.addComponent(BoxCollider).size = new Vector3(10, 1, 10);
                    return f;
                }
                const b = new GameObject("Box");
                b.transform.position = new Vector3(0, 0.6, 0);
                b.addComponent(BoxCollider).size = new Vector3(1, 1, 1);
                b.addComponent(Rigidbody);
                return b;
            };
            const floor = order === "floorFirst" ? mk(true) : null;
            const box = mk(false);
            const fl = floor ?? mk(true);
            const rb = box.addComponent(Rec);
            const rf = fl.addComponent(Rec);
            Physics._step(1 / 60);
            const nb = rb.c!.contacts[0].normal.y;
            const nf = rf.c!.contacts[0].normal.y;
            console.log(order, "box", nb, "floor", nf);
            expect(nb).toBeGreaterThan(0);
            expect(nf).toBeLessThan(0);
        });
    }
});
