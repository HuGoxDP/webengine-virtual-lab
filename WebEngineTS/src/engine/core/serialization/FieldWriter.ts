import type { Component } from "../Component";
import { getAllFields } from "../reflection/Decorators";
import { FieldType, type FieldMeta } from "../reflection/Types";
import { Color } from "../math/Color";
import { Quaternion } from "../math/Quaternion";
import { Vector2 } from "../math/Vector2";
import { Vector3 } from "../math/Vector3";
import { MissingComponent } from "./MissingComponent";
import { SceneSerializer } from "./SceneSerializer";
import { ValueSerializer } from "./ValueSerializer";

export type FieldWrite =
    | { ok: true; before: unknown; after: unknown }
    | { ok: false; reason: "not-found" | "bad-args"; message: string };

/** Keys a compound value is made of, in the order an array form lists them. */
const _KEYS: Partial<Record<FieldType, readonly string[]>> = {
    [FieldType.Vector2]: ["x", "y"],
    [FieldType.Vector3]: ["x", "y", "z"],
    [FieldType.Vector4]: ["x", "y", "z", "w"],
    [FieldType.Quaternion]: ["x", "y", "z", "w"],
    [FieldType.Color]: ["r", "g", "b", "a"],
    [FieldType.Rect]: ["x", "y", "width", "height"],
};
/** How many leading keys are required when not all are (Color's alpha). */
const _REQUIRED: Partial<Record<FieldType, number>> = { [FieldType.Color]: 3 };
const _UNSAFE = new Set(["__proto__", "constructor", "prototype"]);

const _fail = (reason: "not-found" | "bad-args", message: string): FieldWrite => ({ ok: false, reason, message });
const _show = (v: unknown): string => JSON.stringify(v) ?? String(v);
const _num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const _enumNames = (meta: FieldMeta | null): string[] => Object.keys(meta?.enumValues ?? {}).filter(k => Number.isNaN(Number(k)));

/** One valid value of `type`, for an error message. */
function _example(type: FieldType, meta: FieldMeta | null, current: unknown): unknown {
    const keys = _KEYS[type];
    if (keys) return Object.fromEntries(keys.slice(0, _REQUIRED[type] ?? keys.length).map(k => [k, k === "w" || k === "width" || k === "height" ? 1 : 0]));
    if (type === FieldType.Number) return 1.5;
    if (type === FieldType.Boolean) return true;
    if (type === FieldType.String) return "text";
    if (type === FieldType.Enum) return _enumNames(meta)[0] ?? current;
    return undefined;
}

/** The value in the JSON form `ValueSerializer.deserialize` reads, or the problem. */
function _coerce(type: FieldType, meta: FieldMeta | null, current: unknown, value: unknown): { json: unknown } | { error: string } {
    const bad = (): { error: string } => ({ error: `${_show(value)} is not a valid ${type}; an example: ${_show(_example(type, meta, current))}` });
    const keys = _KEYS[type];
    if (keys) {
        const need = keys.slice(0, _REQUIRED[type] ?? keys.length);
        if (Array.isArray(value) && (value.length === need.length || value.length === keys.length)) {
            value = Object.fromEntries(value.map((v, i) => [keys[i], v]));
        }
        const o = value as Record<string, unknown> | null;
        if (typeof o !== "object" || o === null || !need.every(k => _num(o[k])) || keys.some(k => o[k] !== undefined && !_num(o[k]))) return bad();
        return { json: { ...o } };
    }
    switch (type) {
        case FieldType.Number: return _num(value) ? { json: value } : bad();
        case FieldType.Boolean: return typeof value === "boolean" ? { json: value } : bad();
        case FieldType.String: return typeof value === "string" ? { json: value } : bad();
        case FieldType.Enum: {
            const table = meta?.enumValues;
            if (!table) return typeof value === "string" || typeof value === "number" ? { json: value } : bad();
            const names = _enumNames(meta);
            if (typeof value === "string" && names.includes(value)) return { json: table[value] };
            return names.some(n => table[n] === value) ? { json: value } : { error: `${_show(value)} is not one of ${names.join(", ")}; an example: ${_show(names[0])}` };
        }
        default:
            return { error: `a ${type} field cannot be set through the bridge.` };
    }
}

/** The type of an undeclared field, from its current value (how `Transform.position` is reached). */
const _typeOf = (v: unknown): FieldType | null =>
    typeof v === "number" ? FieldType.Number : typeof v === "boolean" ? FieldType.Boolean : typeof v === "string" ? FieldType.String
        : v instanceof Vector3 ? FieldType.Vector3 : v instanceof Vector2 ? FieldType.Vector2
        : v instanceof Quaternion ? FieldType.Quaternion : v instanceof Color ? FieldType.Color : null;

/**
 * Sets one field of a live component from JSON, through the same field metadata and
 * `ValueSerializer` a scene load uses, so a setter (`BoxCollider.center`) still runs.
 * @internal
 */
export class FieldWriter {
    /** @param sub keys below the field (`["x"]` for `position.x`); the leaf must already exist in the field's JSON. */
    public static set(comp: Component, field: string, sub: readonly string[], value: unknown): FieldWrite {
        if (comp instanceof MissingComponent) return _fail("bad-args", "the component's type is missing; its fields cannot be set.");
        if (!field || field.startsWith("_") || _UNSAFE.has(field) || sub.some(k => _UNSAFE.has(k) || k.startsWith("_"))) {
            return _fail("bad-args", `"${[field, ...sub].join(".")}" is not a settable field name.`);
        }
        const current = (comp as unknown as Record<string, unknown>)[field];
        const meta = getAllFields(comp.constructor as never).find(f => f.name === field && f.serialize) ?? null;
        const type = meta?.type ?? _typeOf(current);
        if (type === null || (!meta && !(field in comp))) return _fail("not-found", `${comp.constructor.name} has no settable field "${field}".`);

        let json: unknown;
        if (sub.length === 0) {
            const c = _coerce(type, meta, current, value);
            if ("error" in c) return _fail("bad-args", c.error);
            json = c.json;
        } else {
            const top = ValueSerializer.serialize(current, type) as Record<string, unknown> | null;
            let node: unknown = top;
            for (const k of sub.slice(0, -1)) node = typeof node === "object" && node !== null ? (node as Record<string, unknown>)[k] : undefined;
            const leaf = sub[sub.length - 1];
            const holder = typeof node === "object" && node !== null ? (node as Record<string, unknown>) : null;
            const leafType = _typeOf(holder?.[leaf]);
            if (!holder || leafType === null) return _fail("not-found", `${field} has no number, boolean or string at ".${sub.join(".")}".`);
            const c = _coerce(leafType, null, holder[leaf], value);
            if ("error" in c) return _fail("bad-args", c.error);
            holder[leaf] = c.json;
            json = top;
        }

        const before = ValueSerializer.serialize(current, type);
        SceneSerializer._assign(comp, field, ValueSerializer.deserialize(json, type));
        return { ok: true, before, after: ValueSerializer.serialize((comp as unknown as Record<string, unknown>)[field], type) };
    }
}
