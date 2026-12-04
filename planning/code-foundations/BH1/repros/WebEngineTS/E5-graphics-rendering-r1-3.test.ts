import { describe, it, expect } from "vitest";
import * as THREE from "three";
import { RenderSettings } from "../../src/engine/core/RenderSettings";

describe("skybox null", () => {
    it("clears background and environment", () => {
        const scene = new THREE.Scene();
        const tex = new THREE.Texture();
        (RenderSettings as any).skybox = { _internalThreeTexture: tex };
        RenderSettings._syncToThree(scene, true);
        expect(scene.background).toBe(tex);
        RenderSettings.skybox = null;
        RenderSettings._syncToThree(scene, true);
        expect(scene.background).toBeNull();
        expect(scene.environment).toBeNull();
    });
});
