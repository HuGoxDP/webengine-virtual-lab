import { describe, it, expect } from "vitest";
import { Touch, TouchPhase } from "../../src/engine/core/input/Touch";

describe("touch began preserved", () => {
    it("start then move before frame keeps Began", () => {
        const canvas: any = new EventTarget();
        canvas.getBoundingClientRect = () => ({ left: 0, top: 0 });
        Touch._init(canvas);
        const mk = (type: string, x: number) => {
            const e: any = new Event(type);
            e.changedTouches = [{ identifier: 0, clientX: x, clientY: 0 }];
            return e;
        };
        canvas.dispatchEvent(mk("touchstart", 10));
        canvas.dispatchEvent(mk("touchmove", 12));
        canvas.dispatchEvent(mk("touchmove", 15));
        const t = Touch.get(0)!;
        console.log("phase", t.phase, "delta", t.deltaPosition.x);
        expect(t.phase).toBe(TouchPhase.Began);
        expect(t.deltaPosition.x).toBe(5);
    });
});
