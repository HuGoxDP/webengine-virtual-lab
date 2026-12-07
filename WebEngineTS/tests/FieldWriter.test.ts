import { describe, test, expect } from "vitest";
import { GameObject } from "../src/engine/core/GameObject";
import { Behaviour } from "../src/engine/core/Behaviour";
import { Color } from "../src/engine/core/math/Color";
import { Rect } from "../src/engine/core/math/Rect";
import { Vector2 } from "../src/engine/core/math/Vector2";
import { Serializable, SerializedField } from "../src/engine/core/reflection/Decorators";
import { FieldType } from "../src/engine/core/reflection/Types";
import { FieldWriter } from "../src/engine/core/serialization/FieldWriter";
import { MissingComponent } from "../src/engine/core/serialization/MissingComponent";

enum Mode { Idle = 0, Run = 1 }

@Serializable({ typeName: "FW.Sample" })
class Sample extends Behaviour {
    @SerializedField({ type: FieldType.Color }) public tint = new Color(1, 0.5, 0.25, 1);
    @SerializedField({ type: FieldType.Rect }) public box = new Rect(0, 0, 10, 20);
    @SerializedField({ type: FieldType.Vector2 }) public uv = new Vector2(1, 1);
    @SerializedField({ type: FieldType.Enum, enumValues: Mode as unknown as Record<string, number> }) public mode = Mode.Idle;
    @SerializedField({ type: FieldType.Enum }) public loose: string | number = "a";
    @SerializedField({ type: FieldType.GameObject }) public other: GameObject | null = null;
    public plain = 5;
}

const sample = (): Sample => new GameObject("S").addComponent(Sample);

describe("FieldWriter", () => {
    test("Color accepts an object with or without alpha, and an array of 3 or 4", () => {
        const s = sample();
        expect(FieldWriter.set(s, "tint", [], { r: 0, g: 1, b: 0 })).toMatchObject({ ok: true, after: { r: 0, g: 1, b: 0 } });
        expect(FieldWriter.set(s, "tint", [], [1, 1, 1])).toMatchObject({ ok: true });
        expect(FieldWriter.set(s, "tint", [], [1, 1, 1, 0.5])).toMatchObject({ ok: true, after: { a: 0.5 } });
        expect(s.tint.a).toBe(0.5);
        const bad = FieldWriter.set(s, "tint", [], { r: 1 });
        expect(bad).toMatchObject({ ok: false, reason: "bad-args" });
        expect((bad as { message: string }).message).toContain('{"r":0,"g":0,"b":0}');
    });

    test("Rect and Vector2 fields", () => {
        const s = sample();
        expect(FieldWriter.set(s, "box", [], { x: 1, y: 2, width: 3, height: 4 })).toMatchObject({ ok: true });
        expect(s.box.width).toBe(3);
        expect(FieldWriter.set(s, "uv", [], [2, 3])).toMatchObject({ ok: true });
        expect(s.uv.y).toBe(3);
        expect((FieldWriter.set(s, "box", [], "x") as { message: string }).message).toContain('"width":1');
    });

    test("enum by name, by value, and the error lists the names", () => {
        const s = sample();
        expect(FieldWriter.set(s, "mode", [], "Run")).toMatchObject({ ok: true, before: 0, after: 1 });
        expect(FieldWriter.set(s, "mode", [], 0)).toMatchObject({ ok: true, after: 0 });
        const bad = FieldWriter.set(s, "mode", [], "Fly") as { message: string };
        expect(bad.message).toContain("Idle, Run");
        expect(FieldWriter.set(s, "mode", [], 7)).toMatchObject({ ok: false });
    });

    test("an enum without a value table takes a string or a number only", () => {
        const s = sample();
        expect(FieldWriter.set(s, "loose", [], "b")).toMatchObject({ ok: true, after: "b" });
        expect(FieldWriter.set(s, "loose", [], 3)).toMatchObject({ ok: true, after: 3 });
        expect(FieldWriter.set(s, "loose", [], true)).toMatchObject({ ok: false, reason: "bad-args" });
    });

    test("a reference field cannot be set, an undeclared primitive can", () => {
        const s = sample();
        expect(FieldWriter.set(s, "other", [], 1)).toMatchObject({ ok: false, reason: "bad-args" });
        expect(FieldWriter.set(s, "plain", [], 9)).toMatchObject({ ok: true, before: 5, after: 9 });
        expect(FieldWriter.set(s, "plain", [], "x")).toMatchObject({ ok: false, reason: "bad-args" });
    });

    test("a sub field on a non-compound value, a deep missing key and an unsafe key are refused", () => {
        const s = sample();
        expect(FieldWriter.set(s, "plain", ["x"], 1)).toMatchObject({ ok: false, reason: "not-found" });
        expect(FieldWriter.set(s, "tint", ["g", "z"], 1)).toMatchObject({ ok: false, reason: "not-found" });
        expect(FieldWriter.set(s, "tint", ["__proto__"], 1)).toMatchObject({ ok: false, reason: "bad-args" });
        expect(FieldWriter.set(s, "tint", ["g"], "x")).toMatchObject({ ok: false, reason: "bad-args" });
        expect(FieldWriter.set(s, "tint", ["g"], 0.1)).toMatchObject({ ok: true });
        expect(s.tint.g).toBeCloseTo(0.1);
    });

    test("a MissingComponent and an unknown field are refused", () => {
        const go = new GameObject("M");
        const missing = go._attachComponent(MissingComponent);
        expect(FieldWriter.set(missing, "x", [], 1)).toMatchObject({ ok: false, reason: "bad-args" });
        expect(FieldWriter.set(sample(), "ghost", [], 1)).toMatchObject({ ok: false, reason: "not-found" });
        expect(FieldWriter.set(sample(), "", [], 1)).toMatchObject({ ok: false, reason: "bad-args" });
    });
});
