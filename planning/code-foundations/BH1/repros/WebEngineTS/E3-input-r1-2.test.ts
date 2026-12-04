import { test, expect } from "vitest";
import { Input } from "../../src/engine/core/Input";

test("mouse released outside canvas clears held button", () => {
    // Per-target listener maps; an event only reaches listeners of its own target
    // (mouseup bubbles body -> document -> window, never down to the canvas).
    const mk = () => {
        const l = new Map<string, Function[]>();
        return { l,
            addEventListener: (t: string, f: Function) => { (l.get(t) ?? l.set(t, []).get(t)!).push(f); },
            removeEventListener: (t: string, f: Function) => { l.set(t, (l.get(t) ?? []).filter(x => x !== f)); } };
    };
    const win: any = mk(), doc: any = { ...mk(), pointerLockElement: null, hidden: false };
    const canvas: any = { ...mk(), getBoundingClientRect: () => ({ left: 0, top: 0 }) };
    const g = globalThis as any; g.window = win; g.document = doc;
    // dispatch on target, then bubble to document and window (canvas not involved for outside target)
    const dispatchOutside = (type: string, e: any) => {
        for (const t of [doc, win]) (t.l.get(type) ?? []).forEach((f: Function) => f(e));
    };
    Input._init(canvas);
    (canvas.l.get("mousedown") ?? []).forEach((f: Function) => f({ button: 0 }));
    expect(Input.getMouseButton(0)).toBe(true);
    dispatchOutside("mouseup", { button: 0 });
    expect(Input.getMouseButton(0)).toBe(false);
    Input._dispose();
});
