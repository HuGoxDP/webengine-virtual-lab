import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
const src = fs.readFileSync(new URL("../../build-manifest.mjs", import.meta.url), "utf8");
const s = src.indexOf("function globToRegExp"); const e = src.indexOf("function matchPriority"); const m = [src.slice(s, e)];
const globToRegExp = new Function(m[0] + "; return globToRegExp;")();
test("**/earth.jpg whole segments", () => {
  const r = globToRegExp("**/earth.jpg");
  assert.ok(r.test("earth.jpg"));
  assert.ok(r.test("a/b/earth.jpg"));
  assert.ok(!r.test("textures/notearth.jpg"), "matched notearth.jpg");
});
test("a/**/b", () => {
  const r = globToRegExp("a/**/b");
  assert.ok(!r.test("a/xb"), "matched a/xb");
});
