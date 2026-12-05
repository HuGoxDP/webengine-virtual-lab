import { describe, test, expect, beforeEach, afterEach, vi } from "vitest";
import { GameObject } from "../src/engine/core/GameObject";
import { Behaviour } from "../src/engine/core/Behaviour";
import { SceneManager } from "../src/engine/core/SceneManager";
import { Serializable, SerializedField } from "../src/engine/core/reflection/Decorators";
import { SceneSerializer, type SerializedScene } from "../src/engine/core/serialization/SceneSerializer";
import { MissingComponent } from "../src/engine/core/serialization/MissingComponent";

@Serializable({ typeName: "G9.Good" })
class Good extends Behaviour {
    @SerializedField() public speed: number = 1;
}

@Serializable({ typeName: "G9.BadGetter" })
class BadGetter extends Behaviour {
    @SerializedField() public ok: number = 7;
    @SerializedField() public get boom(): number { throw new Error("getter exploded"); }
    public set boom(_v: number) {}
}

let throwInCtor = false;
@Serializable({ typeName: "G9.BadCtor" })
class BadCtor extends Behaviour {
    constructor(go: GameObject) {
        super(go);
        if (throwInCtor) throw new Error("ctor exploded");
    }
}

function clear(): void {
    for (const r of [...SceneManager.activeScene.getRootGameObjects()]) r.destroyImmediate();
}

beforeEach(() => {
    clear();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => { throwInCtor = false; clear(); vi.restoreAllMocks(); });

describe("G9: one broken component does not abort the scene", () => {
    test("DW-2.5 serialize: a throwing field is marked, every other component and object is written", () => {
        const a = new GameObject("A");
        a.addComponent(BadGetter);
        a.addComponent(Good).speed = 9;
        new GameObject("B").addComponent(Good);

        const json = SceneSerializer.serializeScene(SceneManager.activeScene);

        expect(json.roots.map(r => r.name)).toEqual(["A", "B"]);
        const [bad, good] = json.roots[0].components;
        expect(bad.fields.ok).toBe(7);
        expect("boom" in bad.fields).toBe(false);
        expect(bad.error).toContain("boom: getter exploded");
        expect(good.fields.speed).toBe(9);
        expect(good.error).toBeUndefined();
        expect(json.roots[1].components[0].type).toBe("G9.Good");
    });

    test("DW-2.5 deserialize: a constructor that throws becomes MissingComponent holding its data; the rest loads", () => {
        const scene: SerializedScene = {
            name: "S", version: 1,
            roots: ["A", "B"].map(name => ({
                name, active: true,
                transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 }, scale: { x: 1, y: 1, z: 1 } },
                components: [{ type: "G9.BadCtor", fields: { keep: 1 } }, { type: "G9.Good", fields: { speed: 4 } }],
                children: [],
            })),
        };
        throwInCtor = true;

        const roots = SceneSerializer.deserializeScene(scene);

        expect(roots.map(r => r.name)).toEqual(["A", "B"]);
        for (const r of roots) {
            const missing = r.getComponent(MissingComponent)!;
            expect(missing.originalType).toBe("G9.BadCtor");
            expect(missing.originalFields).toEqual({ keep: 1 });
            expect(r.getComponent(Good)!.speed).toBe(4);
        }
        expect(SceneSerializer.serializeGameObject(roots[0]).components[0]).toMatchObject({ type: "G9.BadCtor", fields: { keep: 1 } });
    });
});
