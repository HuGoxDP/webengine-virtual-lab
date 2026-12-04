import { test, expect } from "vitest";
import { UIImage, ImageFillMethod, ImageFillOrigin } from "../../src/engine/core/ui/UIImage";
import { Rect } from "../../src/engine/core/math/Rect";

for (const origin of [ImageFillOrigin.TopLeft, ImageFillOrigin.TopRight, ImageFillOrigin.BottomRight, ImageFillOrigin.BottomLeft]) {
  test(`Radial90 ccw wedge lies in rect, origin ${origin}`, () => {
    const img: any = new (UIImage as any)();
    img.fillMethod = ImageFillMethod.Radial90;
    img.fillOrigin = origin;
    img.fillClockwise = false;
    img.fillAmount = 0.5;
    const arcs: number[][] = [];
    const ctx: any = new Proxy({}, { get: (t: any, p) => p === "arc" ? (...a: number[]) => arcs.push(a) : (() => {}), set: () => true });
    const rect = new (Rect as any)(0, 0, 100, 100);
    img._draw(ctx, rect);
    expect(arcs.length).toBe(1);
    const [cx, cy, r, s, e] = arcs[0];
    const mid = (s + e) / 2;
    const px = cx + Math.cos(mid) * 10, py = cy + Math.sin(mid) * 10;
    console.log(origin, "mid", mid, px, py);
    expect(px).toBeGreaterThanOrEqual(0); expect(px).toBeLessThanOrEqual(100);
    expect(py).toBeGreaterThanOrEqual(0); expect(py).toBeLessThanOrEqual(100);
  });
}
