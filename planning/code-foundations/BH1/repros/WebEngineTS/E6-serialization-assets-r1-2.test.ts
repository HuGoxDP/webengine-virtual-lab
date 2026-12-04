import { test, expect } from "vitest";
import { GameObject } from "../../src/engine/core/GameObject";
import { SceneManager } from "../../src/engine/core/SceneManager";
import { SceneSerializer } from "../../src/engine/core/serialization/SceneSerializer";
import { Color } from "../../src/engine/core/math/Color";
import { Gradient, GradientColorKey, GradientAlphaKey } from "../../src/engine/core/particles/Gradient";
import { GradientMode } from "../../src/engine/core/particles/ParticleTypes";
import { ParticleSystem } from "../../src/engine/core/particles/ParticleSystem";

test("fixed gradient survives", () => {
    const ps = new GameObject("S").addComponent(ParticleSystem);
    const g = new Gradient();
    g.mode = GradientMode.Fixed;
    g.setKeys([new GradientColorKey(new Color(1,0,0,1),0), new GradientColorKey(new Color(0,0,1,1),1)],
      [new GradientAlphaKey(1,0), new GradientAlphaKey(0,1)]);
    ps.colorOverLifetime = g;
    const json = SceneSerializer.serializeGameObject
      ? SceneSerializer.serializeGameObject(ps.gameObject) : null;
    const restored = (SceneSerializer as any).deserializeGameObject(json).getComponent(ParticleSystem)!;
    expect(restored.colorOverLifetime!.mode).toBe(GradientMode.Fixed);
  });
