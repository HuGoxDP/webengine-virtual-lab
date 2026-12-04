import { describe, it, expect } from "vitest";
import * as THREE from "three";
import { RenderSettings } from "../../src/engine/core/RenderSettings";
import { Color } from "../../src/engine/core/math/Color";

describe("ambientColor applied", () => {
  it("creates scene-wide ambient light", () => {
    const scene = new THREE.Scene();
    RenderSettings.ambientColor = new Color(1, 1, 1, 1);
    RenderSettings._syncToThree(scene, false);
    const found = scene.children.some((c: any) => c.isAmbientLight) || (scene as any).environment != null || (scene as any).ambientLight != null;
    expect(found).toBe(true);
  });
});
