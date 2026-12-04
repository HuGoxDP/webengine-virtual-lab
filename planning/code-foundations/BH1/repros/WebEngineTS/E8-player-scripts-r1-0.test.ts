import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
describe("cjs build", () => {
  it("require() of the package main yields the engine API", () => {
    const root = resolve(__dirname, "../..");
    const out = execFileSync(process.execPath, ["-e",
      "const m=require(require('path').join(process.argv[1],'dist/WebEngineTS.cjs.js'));console.log(typeof m.GameObject, Object.getOwnPropertyNames(m).length)", root],
      { encoding: "utf8" }).trim();
    console.log("OUT:", out);
    expect(out.split(" ")[0]).toBe("function");
  });
});
