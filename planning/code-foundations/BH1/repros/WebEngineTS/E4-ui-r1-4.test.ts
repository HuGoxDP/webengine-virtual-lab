import { describe, test, expect, beforeEach, afterEach, vi } from "vitest";
import { Canvas } from "../../src/engine/core/ui/Canvas";
import { EventSystem } from "../../src/engine/core/ui/EventSystem";
import { Scrollbar, ScrollbarDirection } from "../../src/engine/core/ui/Scrollbar";
import { GameObject } from "../../src/engine/core/GameObject";
import { Input } from "../../src/engine/core/Input";
import { Touch, TouchInfo, TouchPhase } from "../../src/engine/core/input/Touch";
import { Vector2 } from "../../src/engine/core/math/Vector2";

let touches: TouchInfo[] = [];
function touch(id: number, x: number, y: number, phase: TouchPhase) {
    const t = new TouchInfo(id); t.position.set(x, y); t.phase = phase; return t;
}
beforeEach(() => {
    Canvas._reset(); EventSystem._reset(); touches = [];
    (globalThis as any).window = { innerWidth: 800, innerHeight: 600 };
    vi.spyOn(Touch, "touches", "get").mockImplementation(() => touches);
    vi.spyOn(Input, "getMouseButton").mockReturnValue(false);
    vi.spyOn(Input, "mousePosition", "get").mockReturnValue(new Vector2(700, 500));
});
afterEach(() => { vi.restoreAllMocks(); delete (globalThis as any).window; EventSystem._reset(); Canvas._reset(); });

test("press on handle at x=90 grabs, value unchanged", () => {
    const canvasGO = new GameObject("Canvas");
    const canvas = canvasGO.addComponent(Canvas);
    vi.spyOn(canvas, "width", "get").mockReturnValue(800);
    vi.spyOn(canvas, "height", "get").mockReturnValue(600);
    const go = new GameObject("Bar"); go.transform.parent = canvasGO.transform;
    const bar = go.addComponent(Scrollbar);
    const rt = bar.rectTransform;
    rt.anchorMin.set(0, 0); rt.anchorMax.set(0, 0); rt.pivot.set(0, 0);
    rt.anchoredPosition.set(0, 0); rt.sizeDelta.set(200, 20);
    bar.direction = ScrollbarDirection.LeftToRight;
    bar.size = 0.5; bar.value = 0;
    touches = [touch(1, 90, 10, TouchPhase.Began)];
    EventSystem._update();
    expect(bar.value).toBe(0);
});
