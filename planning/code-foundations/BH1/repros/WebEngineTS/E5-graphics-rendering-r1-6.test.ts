import { describe, it, expect, vi } from "vitest";
const composers: any[] = [];
vi.mock("three/addons/postprocessing/EffectComposer.js", () => ({
  EffectComposer: class { passes: any[] = []; constructor(){composers.push(this);} setSize(){} addPass(p:any){this.passes.push(p);} render(){} dispose(){} },
}));
vi.mock("three/addons/postprocessing/RenderPass.js", () => ({ RenderPass: class { constructor(){} } }));
vi.mock("three/addons/postprocessing/OutputPass.js", () => ({ OutputPass: class { constructor(){} } }));
import { PostProcessing } from "../../src/engine/core/postprocessing/PostProcessing";
import { PostEffect } from "../../src/engine/core/postprocessing/PostEffect";

class Fx extends (PostEffect as any) {
  _createPass(){ return { fx: true, dispose(){} }; }
  _updatePass(){} _resize(){} _dispose(){}
}
describe("enabled toggle", () => {
  it("disabling removes pass; enabling adds", () => {
    const r: any = { getSize:(v:any)=>{v.x=10;v.y=10;return v;}, render(){} };
    const S: any = {}, C: any = {};
    const fx: any = new (Fx as any)();
    PostProcessing.addEffect(fx); PostProcessing.enabled = true;
    PostProcessing._render(r, S, C);
    const count = () => composers[composers.length-1].passes.filter((p:any)=>p.fx).length;
    expect(count()).toBe(1);
    fx.enabled = false;
    PostProcessing._render(r, S, C);
    console.log("composers", composers.length, composers.map((c:any)=>c.passes.length));
    expect(count()).toBe(0);
  });
});
