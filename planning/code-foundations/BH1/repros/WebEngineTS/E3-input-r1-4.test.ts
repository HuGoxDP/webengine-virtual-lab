import { test, expect } from "vitest";
import { Input } from "../../src/engine/core/Input";

function target() {
    const m = new Map<string, Set<any>>();
    return {
        m,
        addEventListener: (t: string, f: any) => { (m.get(t) ?? m.set(t, new Set()).get(t)!).add(f); },
        removeEventListener: (t: string, f: any) => { m.get(t)?.delete(f); },
        dispatch: (t: string, e: any) => m.get(t)?.forEach(f => f(e)),
    };
}

test("second _init on same canvas must not double-count mouse delta", () => {
    const win = target(), doc = target(), canvas: any = target();
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 });
    (globalThis as any).window = win;
    (globalThis as any).document = doc;
    Input._init(canvas);
    Input._init(canvas);
    canvas.dispatch("mousemove", { clientX: 1, clientY: 1, movementX: 10, movementY: 0 });
    expect(Input.mouseDelta.x).toBe(10);
});
