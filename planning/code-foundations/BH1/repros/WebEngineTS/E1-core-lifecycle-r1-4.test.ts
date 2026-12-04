import { test, expect } from "vitest";
import { GameObject } from "../../src/engine/core/GameObject";
import { ScriptableBehaviour } from "../../src/engine/core/ScriptableBehaviour";
import type { YieldInstruction } from "../../src/engine/core/Coroutine";

const log: string[] = [];
class S extends ScriptableBehaviour {
    public override update(): void { if (!this.fired) { this.fired = true; this.startCoroutine(this.flash()); } }
    fired = false;
    public *flash(): Generator<YieldInstruction, void, void> {
        log.push("a"); yield null as unknown as YieldInstruction; log.push("b");
    }
}
test("yield null waits a frame", () => {
    const go = new GameObject("x");
    go.addComponent(S);
    go._systemUpdate();
    expect(log).toEqual(["a"]);
    go._systemUpdate();
    expect(log).toEqual(["a", "b"]);
});
