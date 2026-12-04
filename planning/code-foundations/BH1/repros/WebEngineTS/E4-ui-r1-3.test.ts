import { test, expect, vi } from "vitest";
import { Dropdown } from "../../src/engine/core/ui/Dropdown";
import { RectTransform } from "../../src/engine/core/ui/RectTransform";
import { GameObject } from "../../src/engine/core/GameObject";
import { Input } from "../../src/engine/core/Input";
import { Vector2 } from "../../src/engine/core/math/Vector2";

test("wheel scrolls an open long dropdown", () => {
    const go = new GameObject("D");
    go.addComponent(RectTransform).sizeDelta.set(120, 24);
    const d = go.addComponent(Dropdown);
    d.options = Array.from({ length: 10 }, (_, i) => "o" + i);
    d.value = -1;
    d.open();
    vi.spyOn(Input, "mouseScrollDelta", "get").mockReturnValue(new Vector2(0, -1));
    for (const k of ["update", "lateUpdate", "onUpdate", "_onControlUpdate"]) (d as any)[k]?.(0.016);
    expect((d as any)._scroll).toBeGreaterThan(0);
});
