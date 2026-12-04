import { test, expect } from "vitest";
import * as THREE from "three";
import { WebGLRenderBackend } from "../../src/engine/core/rendering/WebGLRenderBackend";
import { Color } from "../../src/engine/core/math/Color";

test("clear colour displays as authored sRGB value", () => {
    let stored = new THREE.Color();
    const stub = { setClearColor: (c: THREE.Color) => { stored.copy(c); } };
    const be: any = Object.create(WebGLRenderBackend.prototype);
    be._renderer = stub;
    be.setClearColor(new Color(0.5, 0.5, 0.5, 1));
    const out: any = {};
    stored.getRGB(out, THREE.SRGBColorSpace);
    // material path for comparison
    const mat = new THREE.Color().setHex(new Color(0.5,0.5,0.5,1).getHex());
    const m: any = {}; mat.getRGB(m, THREE.SRGBColorSpace);
    console.log("clear displayed", out.r, "material displayed", m.r);
    expect(out.r).toBeCloseTo(m.r, 1);
});
