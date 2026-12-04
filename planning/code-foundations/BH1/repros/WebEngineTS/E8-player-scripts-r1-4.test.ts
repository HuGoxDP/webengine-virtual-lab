import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
describe("shoot.mjs playwright resolution", () => {
  it("does not fail with module-not-found in workspace layout", () => {
    const env = { ...process.env }; delete env.SHOOT_PLAYWRIGHT_DIR;
    const r = spawnSync("node", ["scripts/shoot.mjs", "http://localhost:1", "x.png"], { env, encoding: "utf8", timeout: 60000 });
    const out = (r.stdout ?? "") + (r.stderr ?? "");
    console.log(out.slice(0, 600));
    expect(out).not.toMatch(/Cannot find module/);
  }, 70000);
});
