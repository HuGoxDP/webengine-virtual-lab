import type { Application } from "../Application.ts";
import { BuildInfo, type IEngineBuildInfo } from "../BuildInfo.ts";
import { EngineObject } from "../EngineObject.ts";
import { GameObject } from "../GameObject.ts";
import { TypeRegistry } from "../reflection/TypeRegistry.ts";
import { Scenario } from "../scenario/Scenario.ts";
import { ScenarioBehaviour } from "../scenario/ScenarioBehaviour.ts";
import { SceneManager } from "../SceneManager.ts";
import { SceneSerializer, type SerializedGameObject } from "../serialization/SceneSerializer.ts";
import { Time } from "../Time.ts";
import { Debug, type LogEntry } from "./Debug.ts";
import { HostLock } from "./HostLock.ts";
import { MemoryProfiler, type MemoryReport } from "./MemoryProfiler.ts";

export type BridgeErrorCode = "no-app" | "not-found" | "no-frame" | "locked" | "error";

/** Every bridge method answers with this and never throws. `truncated` is set when a limit cut the answer short. */
export type R<T> =
    | { ok: true; value: T; truncated?: boolean }
    | { ok: false; code: BridgeErrorCode; message: string };

/** One object of the scene tree. `id` is the hierarchy path, the address `get` takes. */
export type TreeNode = {
    id: string;
    /** Session address, `n<instance id>`; stable when siblings come and go. */
    ref: string;
    name: string;
    path: string;
    active: boolean;
    components: string[];
    /** Absent at the depth cut or on a leaf. */
    children?: TreeNode[];
    /** Children exist but were left out (depth or limit). */
    truncated?: boolean;
    /** Reading this object threw; the other fields are what could be read. */
    error?: string;
};

export type Pose = { position: [number, number, number]; rotation: [number, number, number, number]; scale: [number, number, number] };

export type QueryHit = { ref: string; path: string; name: string; components: string[] };

export type BridgeQuery = {
    name?: string;
    match?: "exact" | "prefix" | "contains";
    /** Component type names the object must all have. */
    with?: string[];
    /** Component type names the object must have none of. */
    without?: string[];
    /** Compared with the object's own active flag, like `TreeNode.active`. */
    active?: boolean;
    limit?: number;
};

/** The read-only surface a host opens and an external driver queries. Version 1. */
export type WebEngineBridgeV1 = {
    readonly version: 1;
    /** Capabilities added since v1, so a driver can ask instead of guessing. */
    readonly features: readonly string[];
    tree(opts?: { depth?: number; limit?: number }): R<TreeNode[]>;
    /** `idOrRef` is a hierarchy path or an `n<id>` ref. */
    get(idOrRef: string): R<SerializedGameObject & { ref: string; parent: string | null; activeInHierarchy: boolean; world: Pose }>;
    query(q?: BridgeQuery): R<QueryHit[]>;
    /** The running scenario's class and public fields (depth 2, cycles cut, size capped). */
    scenario(): R<{ class: string; fields: Record<string, unknown> }>;
    logs(sinceSeq?: number): R<ReturnType<typeof Debug.capture.read>>;
    capture(type?: "png" | "jpeg"): Promise<R<string>>;
    memory(): R<MemoryReport>;
    types(): R<string[]>;
    build(): R<IEngineBuildInfo>;
};

const _GLOBAL = "__webengine_bridge__";
const _DEFAULT_LIMIT = 5000;
const _MAX_LIMIT = 20_000;
const _QUERY_LIMIT = 100;
const _FIELD_DEPTH = 2;
const _FIELD_KEYS = 200;
const _FIELD_ITEMS = 50;
const _FIELD_STRING = 200;
const _FIELD_NODES = 500;
const _REF = /^n\d+$/;

const _ok = <T>(value: T, truncated?: boolean): R<T> => (truncated ? { ok: true, value, truncated } : { ok: true, value });
const _fail = (code: BridgeErrorCode, message: string): { ok: false; code: BridgeErrorCode; message: string } => ({ ok: false, code, message });
const _msg = (e: unknown): string => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));

/** `%`, `/` and `[` in a name would break the path grammar. */
const _esc = (name: string): string => name.replace(/[%/[]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0"));
const _unesc = (s: string): string => s.replace(/%(25|2F|5B)/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));

function _safe<T>(fn: () => R<T>): R<T> {
    if (!HostLock.isOpen) return _fail("locked", "the runtime bridge is closed (the host did not open it).");
    try {
        return fn();
    } catch (e) {
        return _fail("error", _msg(e));
    }
}

function _app(): Application | null {
    return ((globalThis as Record<string, unknown>).__webengine_application__ as Application | null | undefined) ?? null;
}

function _children(go: GameObject): GameObject[] {
    const t = go.transform;
    const out: GameObject[] = [];
    for (let i = 0; i < t.childCount; i++) out.push(t.getChild(i).gameObject);
    return out;
}

/** Path segments for a sibling group: the name, plus `[k]` when several share it. */
function _segments(names: string[]): string[] {
    const total = new Map<string, number>();
    for (const n of names) total.set(n, (total.get(n) ?? 0) + 1);
    const seen = new Map<string, number>();
    return names.map(n => {
        const k = seen.get(n) ?? 0;
        seen.set(n, k + 1);
        return _esc(n) + (total.get(n)! > 1 ? `[${k}]` : "");
    });
}

function _nameOf(go: GameObject): string {
    try { return go.name; } catch { return "?"; }
}

const _ref = (go: GameObject): string => "n" + go.getInstanceID();

function _typeNames(go: GameObject): string[] {
    return go.getAllComponents().map(c => TypeRegistry.getTypeName(c) ?? c.constructor.name);
}

function _node(go: GameObject, path: string, depthLeft: number, budget: { left: number; cut: boolean }): TreeNode {
    const node: TreeNode = { id: path, ref: _ref(go), name: "?", path, active: false, components: [] };
    try {
        node.name = go.name;
        node.active = go.activeSelf;
        node.components = _typeNames(go).filter(n => n !== "Transform");
        const kids = _children(go);
        if (kids.length === 0) return node;
        if (depthLeft <= 0) { node.truncated = budget.cut = true; return node; }
        const names = kids.map(_nameOf);
        const segs = _segments(names);
        node.children = [];
        for (let i = 0; i < kids.length; i++) {
            if (budget.left <= 0) { node.truncated = budget.cut = true; break; }
            budget.left--;
            node.children.push(_node(kids[i], `${path}/${segs[i]}`, depthLeft - 1, budget));
        }
    } catch (e) {
        node.error = _msg(e);
    }
    return node;
}

function _find(path: string): GameObject | null {
    if (!path) return null;
    let level: GameObject[] = SceneManager.activeScene.getRootGameObjects();
    let found: GameObject | null = null;
    for (const seg of path.split("/")) {
        const m = /^(.*?)(?:\[(\d+)\])?$/.exec(seg)!;
        const name = _unesc(m[1]);
        const k = m[2] ? Number(m[2]) : 0;
        found = level.filter(g => _nameOf(g) === name)[k] ?? null;
        if (!found) return null;
        level = _children(found);
    }
    return found;
}

function _byRef(ref: string): GameObject | null {
    if (!_REF.test(ref)) return null;
    const o = EngineObject.getObjectByInstanceID(Number(ref.slice(1)));
    return o instanceof GameObject ? o : null;
}

const _strs = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === "string");

/** Visits every object depth-first with its path; `visit` returns false to stop. */
function _walk(visit: (go: GameObject, path: string) => boolean): void {
    const go = (list: GameObject[], prefix: string): boolean => {
        const segs = _segments(list.map(_nameOf));
        for (let i = 0; i < list.length; i++) {
            const path = prefix + segs[i];
            if (!visit(list[i], path) || !go(_children(list[i]), path + "/")) return false;
        }
        return true;
    };
    go(SceneManager.activeScene.getRootGameObjects(), "");
}

function _query(q: BridgeQuery | undefined): R<QueryHit[]> {
    const o = q ?? {};
    const mode = o.match ?? "exact";
    if (typeof o !== "object" || (o.name !== undefined && typeof o.name !== "string")
        || !["exact", "prefix", "contains"].includes(mode)
        || (o.with !== undefined && !_strs(o.with)) || (o.without !== undefined && !_strs(o.without))
        || (o.active !== undefined && typeof o.active !== "boolean")) {
        return _fail("error", "invalid query: name/match/with/without/active have the wrong type.");
    }
    const limit = typeof o.limit === "number" && o.limit >= 1 ? Math.min(Math.floor(o.limit), _MAX_LIMIT) : _QUERY_LIMIT;
    const hits: QueryHit[] = [];
    let cut = false;
    _walk((go, path) => {
        try {
            const name = go.name;
            if (o.name !== undefined && !(mode === "exact" ? name === o.name : mode === "prefix" ? name.startsWith(o.name) : name.includes(o.name))) return true;
            if (o.active !== undefined && go.activeSelf !== o.active) return true;
            const types = _typeNames(go);
            if (o.with?.some(t => !types.includes(t)) || o.without?.some(t => types.includes(t))) return true;
            if (hits.length >= limit) return !(cut = true);
            hits.push({ ref: _ref(go), path, name, components: types.filter(n => n !== "Transform") });
        } catch { /* an unreadable object cannot match */ }
        return true;
    });
    return _ok(hits, cut);
}

type FieldBudget = { nodes: number; cut: boolean };

function _field(v: unknown, depth: number, seen: Set<object>, b: FieldBudget): unknown {
    if (v === null || v === undefined || typeof v === "boolean") return v ?? null;
    if (typeof v === "number") return Number.isFinite(v) ? v : String(v);
    if (typeof v === "bigint") return v.toString();
    if (typeof v === "string") return v.length > _FIELD_STRING ? (b.cut = true, v.slice(0, _FIELD_STRING) + "...") : v;
    if (typeof v === "function" || typeof v === "symbol") return undefined;
    if (v instanceof GameObject) return `[GameObject ${_ref(v)}]`;
    if (v instanceof EngineObject) return `[${v.constructor.name}]`;
    const obj = v as Record<string, unknown>;
    if (seen.has(obj)) return "[Circular]";
    if (b.nodes-- <= 0) return (b.cut = true, "[Truncated]");
    const isArr = Array.isArray(obj);
    if (depth >= _FIELD_DEPTH) return isArr ? `[Array(${obj.length})]` : `[${obj.constructor?.name ?? "Object"}]`;
    seen.add(obj);
    try {
        if (isArr) {
            if (obj.length > _FIELD_ITEMS) b.cut = true;
            return obj.slice(0, _FIELD_ITEMS).map(x => _field(x, depth + 1, seen, b) ?? null);
        }
        return _fields(obj, depth + 1, seen, b);
    } finally {
        seen.delete(obj);
    }
}

const _isPrivate = (k: string): boolean => k.startsWith("_");

let _baseKeys: ReadonlySet<string> | undefined;
/** Own fields a bare engine behaviour carries; everything else on a scenario behaviour is the author's state. */
const _engineKeys = (): ReadonlySet<string> => (_baseKeys ??= new Set(Object.keys(new ScenarioBehaviour())));

function _fields(obj: object, depth: number, seen: Set<object>, b: FieldBudget, hidden: (k: string) => boolean = _isPrivate): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    let n = 0;
    for (const k of Object.keys(obj)) {
        if (hidden(k)) continue;
        if (n++ >= _FIELD_KEYS) { b.cut = true; break; }
        try {
            const val = _field((obj as Record<string, unknown>)[k], depth, seen, b);
            if (val !== undefined) out[k] = val;
        } catch (e) {
            out[k] = `[unreadable: ${_msg(e)}]`;
        }
    }
    return out;
}

const _arr3 = (v: { x: number; y: number; z: number }): [number, number, number] => [v.x, v.y, v.z];

function _pose(go: GameObject): Pose {
    const t = go.transform, r = t.rotation;
    return { position: _arr3(t.position), rotation: [r.x, r.y, r.z, r.w], scale: _arr3(t.lossyScale) };
}

async function _dataUrl(blob: Blob): Promise<string> {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${blob.type || "application/octet-stream"};base64,${btoa(bin)}`;
}

const _bridge: WebEngineBridgeV1 = Object.freeze({
    version: 1 as const,
    features: Object.freeze(["query", "ref", "pose", "scenario"]),

    tree(opts?: { depth?: number; limit?: number }): R<TreeNode[]> {
        return _safe(() => {
            if (!_app()) return _fail("no-app", "no running application.");
            const depth = typeof opts?.depth === "number" && opts.depth >= 0 ? Math.floor(opts.depth) : Infinity;
            const limit = typeof opts?.limit === "number" && opts.limit >= 1 ? Math.min(Math.floor(opts.limit), _MAX_LIMIT) : _DEFAULT_LIMIT;
            const roots = SceneManager.activeScene.getRootGameObjects();
            const segs = _segments(roots.map(_nameOf));
            const budget = { left: limit, cut: false };
            const out: TreeNode[] = [];
            for (let i = 0; i < roots.length && budget.left > 0; i++) {
                budget.left--;
                out.push(_node(roots[i], segs[i], depth, budget));
            }
            return _ok(out, out.length < roots.length || budget.cut);
        });
    },

    get(idOrRef: string) {
        return _safe(() => {
            if (!_app()) return _fail("no-app", "no running application.");
            const go = typeof idOrRef === "string" ? (_find(idOrRef) ?? _byRef(idOrRef)) : null;
            if (!go) return _fail("not-found", `no object at "${String(idOrRef)}".`);
            const parent = go.transform.parent;
            return _ok({
                ...SceneSerializer.serializeGameObject(go),
                ref: _ref(go),
                parent: parent ? _ref(parent.gameObject) : null,
                activeInHierarchy: go.activeInHierarchy,
                world: _pose(go),
            });
        });
    },

    query(q?: BridgeQuery): R<QueryHit[]> {
        return _safe(() => (_app() ? _query(q) : _fail("no-app", "no running application.")));
    },

    scenario(): R<{ class: string; fields: Record<string, unknown> }> {
        return _safe(() => {
            const b = Scenario.current?._entryBehaviour;
            if (!b) return _fail("not-found", "no scenario behaviour is running.");
            const budget: FieldBudget = { nodes: _FIELD_NODES, cut: false };
            const engine = _engineKeys();
            const fields = _fields(b, 0, new Set([b]), budget, k => engine.has(k));
            return _ok({ class: b.constructor.name, fields }, budget.cut);
        });
    },

    logs(sinceSeq?: number): R<ReturnType<typeof Debug.capture.read>> {
        return _safe(() => _ok(Debug.capture.read(sinceSeq)));
    },

    async capture(type: "png" | "jpeg" = "png"): Promise<R<string>> {
        const gate = _safe<string>(() => {
            if (!_app()) return _fail("no-app", "no running application.");
            if (Time.frameCount === 0) return _fail("no-frame", "the scenario has not rendered a frame yet.");
            return _ok("");
        });
        if (!gate.ok) return gate;
        try {
            const blob = await _app()!.captureFrame({ type: type === "jpeg" ? "image/jpeg" : "image/png" });
            return _ok(await _dataUrl(blob));
        } catch (e) {
            return _fail("error", _msg(e));
        }
    },

    memory(): R<MemoryReport> {
        return _safe(() => _ok(MemoryProfiler.snapshot()));
    },

    types(): R<string[]> {
        return _safe(() => _ok([...TypeRegistry.all]));
    },

    build(): R<IEngineBuildInfo> {
        return _safe(() => _ok({ ...BuildInfo }));
    },
});

/**
 * Host-opened, read-only window onto a running scenario for an external driver (tests, AI tooling).
 * Closed by default; a scenario can never open it (see {@link HostLock}).
 */
export class RuntimeBridge {
    /**
     * Opens the lock and publishes `globalThis.__webengine_bridge__` once (non-writable, non-configurable; it reads the current app, so it survives dispose/reload). Call it before the scenario loads.
     * Returns false, with a warning, once scenario code is running.
     */
    public static enable(): boolean {
        if (!HostLock.open()) {
            console.warn("[RuntimeBridge] enable refused: the host lock is frozen (scenario code is running or the player froze it).");
            return false;
        }
        if (!(_GLOBAL in globalThis)) {
            Object.defineProperty(globalThis, _GLOBAL, { value: _bridge, writable: false, configurable: false, enumerable: false });
        }
        return true;
    }

    /** Host or player: freezes the lock as it is, so no later code can open it. Harmless if called by a scenario. */
    public static lockHost(): void {
        HostLock.freeze();
    }
}

export type { LogEntry };
