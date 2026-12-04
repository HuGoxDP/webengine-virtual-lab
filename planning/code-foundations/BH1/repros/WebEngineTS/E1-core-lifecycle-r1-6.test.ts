import { test, expect } from "vitest";
import { GameObject } from "../../src/engine/core/GameObject";
import { EngineObject } from "../../src/engine/core/EngineObject";
import { SceneManager } from "../../src/engine/core/SceneManager";

test("DDOL child follows root to new scene", () => {
    const rig = new GameObject("Rig");
    const sp = new GameObject("Speaker");
    sp.transform.parent = rig.transform;
    EngineObject.DontDestroyOnLoad(rig);
    SceneManager.loadScene("Next");
    expect(rig.scene).toBe(SceneManager.activeScene);
    expect(sp.scene).toBe(SceneManager.activeScene);
    expect(GameObject.Find("Speaker")).toBe(sp);
});
