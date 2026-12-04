import { test, expect } from "vitest";
import * as THREE from "three";
import { Cubemap } from "../../src/engine/core/graphics/Cubemap";
test("fromColor tags sRGB", () => {
  (globalThis as any).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ fillRect() {}, set fillStyle(_v: string) {} }) }) };
  const c = Cubemap.fromColor(0.5, 0.5, 0.5);
  const t = (c as any)._threeTexture as THREE.Texture;
  console.log("colorSpace=", JSON.stringify(t.colorSpace));
  expect(t.colorSpace).toBe(THREE.SRGBColorSpace);
});
