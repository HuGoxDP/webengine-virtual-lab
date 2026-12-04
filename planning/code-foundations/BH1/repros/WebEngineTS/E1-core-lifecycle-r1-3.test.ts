import { test, expect } from "vitest";
import { CoroutineRunner, WaitForSeconds } from "../../src/engine/core/Coroutine";
import { Time } from "../../src/engine/core/Time";

test("reused WaitForSeconds waits full duration each yield", () => {
    (Time as any)._deltaTime = 0.02; (Time as any)._unscaledDeltaTime = 0.02;
    const runner = new CoroutineRunner();
    const w = new WaitForSeconds(0.5);
    const log: string[] = [];
    function* g(): Generator<any> { yield w; log.push("a"); yield w; log.push("b"); }
    runner.startCoroutine(g());
    let aTick = -1, bTick = -1;
    for (let t = 1; t <= 100; t++) {
        runner.tickUpdate();
        if (log.includes("a") && aTick < 0) aTick = t;
        if (log.includes("b") && bTick < 0) bTick = t;
    }
    console.log("aTick", aTick, "bTick", bTick);
    expect(bTick - aTick).toBeGreaterThanOrEqual(24);
});
