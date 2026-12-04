import { test, expect } from "vitest";
import { GameObject } from "../../src/engine/core/GameObject";
import { Component } from "../../src/engine/core/Component";
import { EngineObject } from "../../src/engine/core/EngineObject";
import { SceneManager } from "../../src/engine/core/SceneManager";

class Mgr extends Component {}

test("DontDestroyOnLoad(component) keeps root GameObject", () => {
    SceneManager.loadScene("A");
    const go = new GameObject("M");
    const c = go.addComponent(Mgr);
    EngineObject.DontDestroyOnLoad(c);
    SceneManager.loadScene("Next");
    expect(go.exists()).toBe(true);
});
