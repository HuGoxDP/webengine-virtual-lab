import { afterEach, beforeEach, expect, test } from "vitest";
import { GameObject } from "../../src/engine/core/GameObject";
import { Canvas } from "../../src/engine/core/ui/Canvas";
import { UIImage } from "../../src/engine/core/ui/UIImage";

const saved = { window: (globalThis as any).window, document: (globalThis as any).document };
const surf = () => ({ style: {}, width: 0, height: 0, parentElement: null, getContext: () => ({}) }) as any;
beforeEach(() => {
    const g = globalThis as any;
    g.window = { innerWidth: 800, innerHeight: 600, devicePixelRatio: 1, addEventListener() {}, removeEventListener() {} };
    g.document = { createElement: () => surf(), body: { appendChild() {} }, addEventListener() {}, removeEventListener() {} };
});
afterEach(() => {
    Canvas._reset();
    (globalThis as any).window = saved.window; (globalThis as any).document = saved.document;
});

test("setAsLastSibling changes draw order", () => {
    const cgo = new GameObject("C");
    const canvas = cgo.addComponent(Canvas);
    const mk = (n: string) => { const g = new GameObject(n); g.transform.setParent(cgo.transform); return g.addComponent(UIImage); };
    const a = mk("A"), b = mk("B");
    canvas._prepare();
    const names = () => canvas._graphicList.map(g => g.gameObject.name);
    expect(names()).toEqual(["A", "B"]);
    a.transform.setAsLastSibling();
    canvas._prepare();
    expect(names()).toEqual(["B", "A"]);
});
