import { test, expect, vi } from "vitest";
import { Gamepad } from "../../src/engine/core/input/Gamepad";
test("stick pushed up gives y > 0 (Unity up-positive, like keyboard W = +1)", () => {
    Gamepad._reset();
    const pad = { connected: true, id: "m", buttons: [], axes: [0, -1, 0, 0] };
    vi.stubGlobal("navigator", { getGamepads: () => [pad, null, null, null] });
    Gamepad._update();
    const s = Gamepad.current!.leftStick;
    console.log("leftStick.y =", s.y);
    expect(s.y).toBeGreaterThan(0);
});
