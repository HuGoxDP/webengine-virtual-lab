import { describe, it, expect } from "vitest";
import { Input } from "../../src/engine/core/Input";

describe("stale rect", () => {
  it("mousePosition uses current canvas rect", () => {
    const stub = () => ({ listeners: {} as Record<string, Function[]>,
      addEventListener(t: string, f: Function) { (this.listeners[t] ??= []).push(f); },
      removeEventListener() {} });
    (globalThis as any).window = stub();
    (globalThis as any).document = stub();
    let left = 0, top = 0;
    const canvas: any = stub();
    canvas.getBoundingClientRect = () => ({ left, top, width: 100, height: 100 });
    Input._init(canvas);
    left = 300; top = -200;
    for (const f of canvas.listeners.mousemove) f({ clientX: 350, clientY: 50, movementX: 0, movementY: 0 });
    expect(Input.mousePosition.x).toBe(50);
    expect(Input.mousePosition.y).toBe(250);
  });
});
