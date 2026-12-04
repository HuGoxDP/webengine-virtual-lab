import { describe, it, expect } from "vitest";
import E, { Space, LoadSceneMode, LOD, ScriptableObject } from "../../src/engine/index";
describe("default export", () => {
  it("has Space and LoadSceneMode like the named exports", () => {
    const d: any = E;
    expect(Space).toBeDefined();
    expect(d.Space).toBe(Space);
    expect(d.LoadSceneMode).toBe(LoadSceneMode);
    expect(d.LOD).toBe(LOD);
    expect(d.ScriptableObject).toBe(ScriptableObject);
  });
});
