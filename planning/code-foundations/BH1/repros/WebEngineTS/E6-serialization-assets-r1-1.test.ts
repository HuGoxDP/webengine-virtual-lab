import { describe, it, expect } from "vitest";
const RE = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+|)(["'])(\.\.?\/[^"']+)\1/g;
describe("pre-linker regex", () => {
  it("matches both side-effect and from imports", () => {
    const src = 'import "./side.js";\nimport { b } from "./b.js";';
    const specs = [...src.matchAll(RE)].map(m => m[2]);
    expect(specs).toEqual(["./side.js", "./b.js"]);
  });
});
