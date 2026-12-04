import { test, expect, vi } from "vitest";
import { Gamepad } from "../../src/engine/core/input/Gamepad";
test("centred stick deadzone 0", () => {
    Gamepad._reset();
    const pad: any = { connected: true, id: "m", buttons: [], axes: [0, 0, 0, 0] };
    vi.stubGlobal("navigator", { getGamepads: () => [pad, null, null, null] });
    Gamepad.deadzone = 0;
    Gamepad._update();
    const s = Gamepad.current!.leftStick;
    console.log("stick", s.x, s.y);
    expect(s.x).toBe(0);
    expect(s.y).toBe(0);
    Gamepad.deadzone = 0.2;
});
