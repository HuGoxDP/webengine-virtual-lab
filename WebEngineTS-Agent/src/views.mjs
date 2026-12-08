// Pure views of the scene: flat rows, ref-based paging, and the compact text format.
const COMPONENTS_HIDDEN = "Transform";
const oneLine = value => String(value).replace(/\s+/g, " ");
const brackets = list => (list.length ? ` [${list.join(", ")}]` : "");

/** Pre-order rows of a bridge tree; `depth` is the nesting level. */
export function flatten(nodes, level = 0, rows = []) {
    for (const n of nodes) {
        rows.push({
            id: n.id, ref: n.ref, depth: level, name: n.name, active: n.active, components: n.components, children: n.children?.length ?? 0,
            ...(n.truncated ? { truncated: true } : {}), ...(n.error ? { error: n.error } : {}),
        });
        flatten(n.children ?? [], level + 1, rows);
    }
    return rows;
}

/** The page after `cursor` (the last ref of the previous page); a ref that is gone restarts at the top with `cursorReset`. */
export function pageRows(rows, cursor, limit) {
    const at = cursor === undefined ? -1 : rows.findIndex(r => r.ref === cursor);
    const offset = at + 1;
    const page = rows.slice(offset, offset + limit);
    const more = offset + page.length < rows.length;
    return { page, offset, ...(more ? { nextCursor: page.at(-1).ref } : {}), ...(cursor !== undefined && at < 0 ? { cursorReset: true } : {}) };
}

const line = (indent, { name, components = [], ref, active = true, truncated, extra = "" }) =>
    `${"  ".repeat(indent)}- ${oneLine(name)}${brackets(components.filter(c => c !== COMPONENTS_HIDDEN))} [ref=${ref}]${active ? "" : " (inactive)"}${truncated ? " (cut)" : ""}${extra}`;

/** `meta` is the page's bookkeeping (total, nextCursor, cursorReset, truncated), printed as `#` footer lines. */
export function treeText(rows, { total, nextCursor, cursorReset, truncated }) {
    const notes = [`# ${rows.length} of ${total} rows`];
    if (nextCursor) notes.push(`# nextCursor ${nextCursor}`);
    if (cursorReset) notes.push("# cursorReset: the cursor ref no longer exists, restarted from the top");
    if (truncated) notes.push("# truncated: the engine cut the answer (depth or node limit)");
    return [...rows.map(r => line(r.depth, r)), ...notes].join("\n");
}

export function hitsText(hits, { nextCursor, truncated, limitCapped }) {
    const rows = hits.map(h => line(0, { ...h, extra: h.fields ? ` ${oneLine(JSON.stringify(h.fields))}` : "" }));
    return [...rows, `# ${hits.length} hits${nextCursor ? `, nextCursor ${nextCursor}` : ""}${truncated ? " (more exist: raise limit or narrow the query)" : ""}${limitCapped ? " (limit capped because of fields)" : ""}`].join("\n");
}

/** One line per visible object: `- path [ref=n3] x,y wxh depth=d`. */
export function visibleText(hits, { nextCursor, truncated }) {
    const rows = hits.map(({ path, ref, rect: r, depth }) => `- ${oneLine(path)} [ref=${ref}] ${r.x},${r.y} ${r.w}x${r.h} depth=${depth}`);
    return [...rows, `# ${hits.length} visible${nextCursor ? `, nextCursor ${nextCursor}` : ""}${truncated ? " (more exist: raise limit)" : ""}`].join("\n");
}

/** `get` value reduced to the requested top-level or dotted keys; a missing key is omitted. */
export function pickFields(value, fields) {
    const out = {};
    for (const f of fields) {
        const v = f.split(".").reduce((o, k) => (o !== null && typeof o === "object" ? o[k] : undefined), value);
        if (v !== undefined) out[f] = v;
    }
    return out;
}
