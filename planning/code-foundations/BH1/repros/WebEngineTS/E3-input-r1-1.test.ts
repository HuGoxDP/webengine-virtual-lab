import { test, expect } from "vitest";
import { Input } from "../../src/engine/core/Input";

function stubs() {
    const listeners = new Map<string, Set<Function>>();
    const mk = () => ({
        addEventListener: (t: string, f: Function) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t)!.add(f); },
        removeEventListener: (t: string, f: Function) => { listeners.get(t)?.delete(f); },
    });
    const g = globalThis as any;
    g.window = mk();
    g.document = { ...mk(), pointerLockElement: null, hidden: false, exitPointerLock() {} };
    const canvas = (): any => {
        const c: any = { ...mk(), requestPointerLock: () => { c.locks++; }, locks: 0, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
        return c;
    };
    const fire = (t: string, e: any = {}) => [...(listeners.get(t) ?? [])].forEach(f => f(e));
    return { canvas, fire };
}

test("cursor lock and held keys do not leak across dispose", () => {
    const { canvas, fire } = stubs();
    const a = canvas(), b = canvas();
    Input._init(a);
    (document as any).pointerLockElement = a;
    fire("pointerlockchange");
    fire("keydown", { code: "KeyW", repeat: false });
    expect(Input.cursorLocked).toBe(true);
    Input._dispose();
    (document as any).pointerLockElement = null;
    Input._init(b);
    expect(Input.cursorLocked).toBe(false);
    Input.lockCursor();
    expect(b.locks).toBe(1);
    expect(Input.getKey("KeyW" as any)).toBe(false);
});
