import { describe, it, expect } from "vitest";
import * as E from "../../src/engine/index";
describe("public exports", () => {
  for (const n of ["HideFlags","MeshTopology","IndexFormat","SubMesh"])
    it(n, () => { expect((E as any)[n]).toBeDefined(); });
});
