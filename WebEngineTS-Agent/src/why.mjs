// "Why is it not visible": the ordered checklist behind `visible {why}`, built from one `get` answer.
/** Checks the bridge's serialized data cannot answer; listed as `unchecked`, never guessed. */
export const UNCHECKED = ["renderer-disabled", "layer-culled", "transparent"];

const badNumber = n => typeof n !== "number" || !Number.isFinite(n) || n === 0;

/**
 * @param {object} value  the bridge `get` answer (active, activeInHierarchy, world.scale)
 * @param {{ inactiveAncestor?: string, inView: boolean | null }} context  the nearest inactive ancestor's path; whether `visible` lists the object (null: unknown)
 */
export function visibilityChecks(value, { inactiveAncestor, inView }) {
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
    const failing = checks.find(c => !c.ok)?.id;
    const unchecked = [...UNCHECKED];
    if (!failing) {
        if (inView === null) unchecked.push("outside-frustum");
        else add("outside-frustum", inView, inView ? "listed by visible" : "passes the other checks but visible does not list it: outside the camera frustum, covered, or it has no renderer (inferred)");
    }
    const firstFailing = checks.find(c => !c.ok)?.id;
    return { checks, ...(firstFailing ? { firstFailing } : {}), unchecked };
}
