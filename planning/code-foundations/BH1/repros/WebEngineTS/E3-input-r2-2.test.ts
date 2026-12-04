import { test, expect } from "vitest";
import { Input } from "../../src/engine/core/Input";

function mk() {
    const L: Record<string, Function[]> = {};
    const t: any = {
        addEventListener: (n: string, f: Function) => { (L[n] ??= []).push(f); },
        removeEventListener: () => {},
        fire: (n: string, e: any) => (L[n] || []).forEach(f => f(e)),
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 1, height: 1 }),
    };
    return t;
}
const win = mk(); const doc = mk(); const canvas = mk();
(globalThis as any).window = win; (globalThis as any).document = doc;

test("mouseup without prior mousedown must not fire getMouseButtonUp", () => {
    Input._init(canvas);
    canvas.fire("mouseup", { button: 0 });
    expect(Input.getMouseButtonUp(0)).toBe(false);
});
test("keyup without prior keydown must not fire getKeyUp", () => {
    win.fire("keyup", { code: "KeyW" });
    expect(Input.getKeyUp("KeyW" as any)).toBe(false);
});
