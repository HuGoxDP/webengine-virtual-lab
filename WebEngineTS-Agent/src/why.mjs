// "Why is it not visible": the ordered checklist behind `visible {why}`, built from one `get` answer.
/** Checks an engine without the bridge feature `render-state` cannot answer; listed as `unchecked`, never guessed. */
export const UNCHECKED = ["renderer-disabled", "layer-culled", "transparent"];

const badNumber = n => typeof n !== "number" || !Number.isFinite(n) || n === 0;
const hex = mask => `0x${(mask >>> 0).toString(16)}`;

/**
 * @param {object} value  the bridge `get` answer (active, activeInHierarchy, world.scale, and with `render-state` layer and renderer)
 * @param {{ inactiveAncestor?: string, inView: boolean | null, cameras?: {path: string, cullingMask: number}[] }} context
 *   the nearest inactive ancestor's path; whether `visible` lists the object (null: unknown); the active enabled cameras (undefined: the engine has no `render-state`)
 */
export function visibilityChecks(value, { inactiveAncestor, inView, cameras }) {
    const checks = [];
    const add = (id, ok, detail) => checks.push({ id, ok, detail });
    const selfActive = value.active !== false;
    add("inactive-self", selfActive, selfActive ? "the object is active" : "the object itself is inactive (activeSelf false)");
    const parentOk = !(selfActive && value.activeInHierarchy === false);
    add("inactive-parent", parentOk, parentOk ? "no inactive ancestor" : `inactive ancestor: ${inactiveAncestor ?? "(unknown)"}`);
    const local = value.transform?.scale;
    const scales = { world: value.world?.scale ?? [], local: local ? [local.x, local.y, local.z] : [] };
    const bad = Object.entries(scales).find(([, v]) => v.length === 3 && v.some(badNumber));
    add("zero-scale", !bad, bad ? `${bad[0]} scale ${JSON.stringify(bad[1])} has a 0, NaN or Infinity` : "scale is non-zero");
    const unchecked = [];
    if (cameras === undefined) unchecked.push(...UNCHECKED);
    else renderChecks(value, cameras, add);
    const failing = checks.find(c => !c.ok)?.id;
    if (!failing) {
        if (inView === null) unchecked.push("outside-frustum");
        else add("outside-frustum", inView, inView ? "listed by visible" : "passes the other checks but visible does not list it: outside the camera frustum, covered, or it has no renderer (inferred)");
    }
    const firstFailing = checks.find(c => !c.ok)?.id;
    return { checks, ...(firstFailing ? { firstFailing } : {}), unchecked };
}

/** renderer-disabled, layer-culled and transparent from the bridge's render state. An object without a renderer passes all three. */
function renderChecks(value, cameras, add) {
    const renderer = value.renderer;
    const none = "the object has no renderer";
    add("renderer-disabled", !renderer || renderer.enabled !== false, !renderer ? none : renderer.enabled === false ? "every renderer on the object is disabled" : "a renderer is enabled");
    const layer = value.layer;
    const culled = renderer && cameras.length > 0 && cameras.every(c => (c.cullingMask & (1 << layer)) === 0);
    const names = cameras.map(c => `${c.path} mask ${hex(c.cullingMask)}`).join(", ");
    add("layer-culled", !culled, !renderer ? none : cameras.length === 0 ? "no active enabled camera was found, so nothing culls it" : culled ? `layer ${layer} is excluded by every active camera (${names})` : `layer ${layer} is drawn by at least one active camera (${names})`);
    const materials = renderer?.materials ?? [];
    const clear = materials.length > 0 && materials.every(m => m.opacity === 0);
    add("transparent", !clear, !renderer ? none : clear ? "every material has opacity 0" : "a material has opacity above 0");
}
