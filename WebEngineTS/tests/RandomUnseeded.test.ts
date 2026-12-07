import { test, expect, vi } from "vitest";

async function freshSequence(): Promise<number[]> {
    vi.resetModules();
    const { Random } = await import("../src/engine/core/math/Random");
    return [Random.value, Random.value, Random.value];
}

test("DW-1.2 an unseeded Random starts differently on every load", async () => {
    expect(await freshSequence()).not.toEqual(await freshSequence());
});
