// scripts/llms-lib.mjs
// ============================================================================
// Pure formatting for the AI docs: turns a TypeDoc JSON project into the text
// an assistant reads (`llms.txt`, `llms-full.txt`) and a slimmed `api.json`.
// No file or process access here, so tests feed it hand-built projects.
//
// Rule that matters: a public export without a doc comment is listed with
// "(undocumented)" and counted. Dropping it would make the gap look like the
// API not existing, and an assistant would guess instead.
// ============================================================================

/** TypeDoc `ReflectionKind` values this module reads. */
const Kind = {
    Enum: 8, EnumMember: 16, Variable: 32, Function: 64, Class: 128, Interface: 256,
    Constructor: 512, Property: 1024, Method: 2048, Accessor: 262144,
    TypeAlias: 2097152, Reference: 4194304,
};

const KIND_LABEL = {
    [Kind.Class]: "class", [Kind.Interface]: "interface", [Kind.Enum]: "enum",
    [Kind.Function]: "function", [Kind.Variable]: "const", [Kind.TypeAlias]: "type",
    [Kind.Reference]: "re-export",
};

const MAX_DOC_CHARS = 200;
const UNDOCUMENTED = "(undocumented)";

/** Renders a TypeDoc type node as TypeScript. Unknown node kinds degrade to their name, never throw. */
export function typeToString(t) {
    if (!t) return "unknown";
    switch (t.type) {
        case "intrinsic": return t.name;
        case "literal":
            if (t.value === null) return "null";
            if (typeof t.value === "object") return `${t.value.negative ? "-" : ""}${t.value.value}n`;
            return JSON.stringify(t.value);
        case "reference": {
            const args = t.typeArguments?.length ? `<${t.typeArguments.map(typeToString).join(", ")}>` : "";
            return `${t.name}${args}`;
        }
        case "array": return `${wrapIfComposite(t.elementType)}[]`;
        case "union": return t.types.map(typeToString).join(" | ");
        case "intersection": return t.types.map(typeToString).join(" & ");
        case "tuple": return `[${(t.elements ?? []).map(typeToString).join(", ")}]`;
        case "namedTupleMember": return `${t.name}${t.isOptional ? "?" : ""}: ${typeToString(t.element)}`;
        case "optional": return `${typeToString(t.elementType)}?`;
        case "rest": return `...${typeToString(t.elementType)}`;
        case "typeOperator": return `${t.operator} ${typeToString(t.target)}`;
        case "query": return `typeof ${typeToString(t.queryType)}`;
        case "indexedAccess": return `${typeToString(t.objectType)}[${typeToString(t.indexType)}]`;
        case "predicate": return t.asserts ? `asserts ${t.name}` : `${t.name} is ${typeToString(t.targetType)}`;
        case "reflection": return reflectionToString(t.declaration);
        default: return t.name ?? "unknown";
    }
}

function wrapIfComposite(t) {
    const s = typeToString(t);
    return t && (t.type === "union" || t.type === "intersection" || t.type === "reflection" && t.declaration?.signatures) ? `(${s})` : s;
}

function reflectionToString(decl) {
    if (decl?.signatures?.length) return `(${paramsToString(decl.signatures[0])}) => ${typeToString(decl.signatures[0].type)}`;
    const members = (decl?.children ?? []).map(c => `${c.name}${c.flags?.isOptional ? "?" : ""}: ${typeToString(c.type)}`);
    for (const ix of decl?.indexSignatures ?? []) {
        members.push(`[${ix.parameters?.[0]?.name ?? "key"}: ${typeToString(ix.parameters?.[0]?.type)}]: ${typeToString(ix.type)}`);
    }
    return members.length ? `{ ${members.join("; ")} }` : "{}";
}

function paramsToString(signature) {
    return (signature.parameters ?? []).map(p => {
        const rest = p.flags?.isRest ? "..." : "";
        const opt = p.flags?.isOptional || p.defaultValue !== undefined ? "?" : "";
        return `${rest}${p.name}${opt}: ${typeToString(p.type)}`;
    }).join(", ");
}

function typeParamsToString(node) {
    return node.typeParameters?.length ? `<${node.typeParameters.map(p => p.name).join(", ")}>` : "";
}

/** `name<T>(a: A, b?: B): R` for one call signature. */
export function signatureToString(name, signature) {
    return `${name}${typeParamsToString(signature)}(${paramsToString(signature)}): ${typeToString(signature.type)}`;
}

/** First sentence of the summary, flattened to one line; `null` when there is no doc text. */
export function oneLineDoc(comment) {
    const raw = (comment?.summary ?? []).map(part => part.text).join("").trim();
    if (!raw) return null;
    const firstParagraph = raw.split(/\r?\n\s*\r?\n/)[0].replace(/\s+/g, " ");
    const sentence = /^(.*?[.!?])(\s|$)/.exec(firstParagraph)?.[1] ?? firstParagraph;
    return sentence.length > MAX_DOC_CHARS ? `${sentence.slice(0, MAX_DOC_CHARS - 1)}…` : sentence;
}

function docSuffix(comment) {
    return ` — ${oneLineDoc(comment) ?? UNDOCUMENTED}`;
}

/** The comment that documents a declaration: its own, or its first signature's, or its getter's. */
function commentOf(decl) {
    return decl.comment ?? decl.signatures?.[0]?.comment ?? decl.getSignature?.comment ?? decl.setSignature?.comment;
}

function memberLines(member, owner) {
    const qualified = `${owner}.${member.name}`;
    const doc = docSuffix(commentOf(member));
    const prefix = [member.flags?.isProtected ? "protected" : "", member.flags?.isStatic ? "static" : ""]
        .filter(Boolean).join(" ");
    const lead = prefix ? `${prefix} ` : "";
    const optional = member.flags?.isOptional ? "?" : "";
    const readonly = member.flags?.isReadonly ? "readonly " : "";

    if (member.kind === Kind.EnumMember) return [`${qualified} = ${member.type ? typeToString(member.type) : "?"}${doc}`];
    if (member.kind === Kind.Accessor) {
        const type = typeToString(member.getSignature?.type ?? member.setSignature?.parameters?.[0]?.type);
        const ro = member.getSignature && !member.setSignature ? "readonly " : "";
        return [`${lead}${ro}${qualified}: ${type}${doc}`];
    }
    if (member.signatures?.length) {
        const sigs = member.signatures;
        // Overloads share one doc line; each signature is listed.
        return sigs.map((s, i) => {
            const sig = member.kind === Kind.Constructor ? `new ${owner}(${paramsToString(s)})` : signatureToString(qualified, s);
            return `${lead}${sig}${i === 0 ? doc : ""}`;
        });
    }
    return [`${lead}${readonly}${qualified}${optional}: ${typeToString(member.type)}${doc}`];
}

/** Member lines read `Owner.member`, so a lookup by the qualified name finds them.
 *  Members worth listing: public/protected, declared here (inherited ones live on the base type). */
function listedMembers(decl) {
    return (decl.children ?? []).filter(c => !c.flags?.isPrivate && !c.inheritedFrom);
}

/** TypeDoc stores `type X = { ... }` and `type X = (...) => R` as the declaration itself, with no `type` node. */
function aliasBody(decl) {
    return decl.type ? typeToString(decl.type) : reflectionToString(decl);
}

/** One export as text: header line, then indented member lines. `undocumentedMembers` counts members without docs. */
export function describeExport(decl) {
    const label = KIND_LABEL[decl.kind] ?? "export";
    const doc = docSuffix(commentOf(decl));
    const undocumented = oneLineDoc(commentOf(decl)) === null;
    const lines = [];
    let undocumentedMembers = 0;

    if (decl.kind === Kind.Function) {
        const sigs = decl.signatures ?? [];
        sigs.forEach((s, i) => lines.push(`function ${signatureToString(decl.name, s)}${i === 0 ? doc : ""}`));
        if (!sigs.length) lines.push(`function ${decl.name}${doc}`);
    } else if (decl.kind === Kind.TypeAlias) {
        lines.push(`type ${decl.name}${typeParamsToString(decl)} = ${aliasBody(decl)}${doc}`);
    } else if (decl.kind === Kind.Variable) {
        lines.push(`const ${decl.name}: ${typeToString(decl.type)}${doc}`);
    } else {
        const heritage = [
            decl.extendedTypes?.length ? ` extends ${decl.extendedTypes.map(typeToString).join(", ")}` : "",
            decl.implementedTypes?.length ? ` implements ${decl.implementedTypes.map(typeToString).join(", ")}` : "",
        ].join("");
        lines.push(`${label} ${decl.name}${typeParamsToString(decl)}${heritage}${doc}`);
        for (const member of listedMembers(decl)) {
            if (oneLineDoc(commentOf(member)) === null) undocumentedMembers++;
            for (const line of memberLines(member, decl.name)) lines.push(`  ${line}`);
        }
    }
    return { name: decl.name, kind: decl.kind, area: areaOf(decl), undocumented, undocumentedMembers, lines };
}

/** Source folder under `src/engine/` — `core/graphics/Mesh.ts` → `core/graphics`. */
function areaOf(decl) {
    const file = decl.sources?.[0]?.fileName ?? decl.signatures?.[0]?.sources?.[0]?.fileName ?? "";
    const parts = file.split("/");
    return parts.length > 1 ? parts.slice(0, -1).join("/") : "(root)";
}

/** Every top-level export, sorted by name so diffs between builds stay small. */
export function collectExports(project) {
    if (!Array.isArray(project?.children) || project.children.length === 0) {
        throw new Error("TypeDoc project has no exports: wrong entry point or a failed conversion.");
    }
    return project.children.map(describeExport).sort((a, b) => a.name.localeCompare(b.name));
}

/** `llms-full.txt`: every export with signature and one-line doc, plus the undocumented tally. */
export function renderLlmsFull(project, { version = "unknown" } = {}) {
    const exports = collectExports(project);
    const undocumentedExports = exports.filter(e => e.undocumented).length;
    const undocumentedMembers = exports.reduce((n, e) => n + e.undocumentedMembers, 0);
    const text = [
        `# WebEngineTS ${version} — full API`,
        "",
        "Every public export: signature, then its first doc sentence. `(undocumented)` marks a missing doc comment.",
        `Exports: ${exports.length}. Undocumented exports: ${undocumentedExports}. Undocumented members: ${undocumentedMembers}.`,
        "Import everything from \"WebEngineTS\". Unity names usually exist; see unity-map.md for the exceptions.",
        "",
        ...exports.flatMap(e => [...e.lines, ""]),
    ].join("\n");
    return { text, total: exports.length, undocumentedExports, undocumentedMembers };
}

/** `llms.txt`: a map — what the docs are and which exports live in which area. */
export function renderLlms(project, { version = "unknown", guides = [] } = {}) {
    const byArea = new Map();
    for (const e of collectExports(project)) {
        if (!byArea.has(e.area)) byArea.set(e.area, []);
        byArea.get(e.area).push(e.name);
    }
    return [
        `# WebEngineTS ${version}`,
        "",
        "> Unity-like 3D engine in TypeScript over Three.js. Scenario code imports only from \"WebEngineTS\".",
        "",
        "## Docs (all under docs/ai/)",
        "- llms-full.txt: every public export with signature and one-line doc",
        "- api.json: the same API as TypeDoc JSON (slimmed), for tools",
        ...guides.map(g => `- ${g.file}: ${g.about}`),
        "",
        "## Exports by area",
        ...[...byArea].sort(([a], [b]) => a.localeCompare(b)).map(([area, names]) => `- ${area}: ${names.join(", ")}`),
        "",
    ].join("\n");
}

/** TypeDoc JSON minus bulk the lookup tools do not read (source links, grouping tables, id map). */
export function slimProject(project) {
    const drop = new Set(["sources", "groups", "categories", "symbolIdMap", "files", "target"]);
    return JSON.parse(JSON.stringify(project, (key, value) => (drop.has(key) && typeof value === "object" ? undefined : value)));
}

/** Known-issue symbols (`Class` or `Class.member`) that api.json does not contain: stale entries, reported rather than dropped. */
export function staleKnownIssues(api, issues) {
    const classes = new Map((api.children ?? []).map(c => [c.name, c]));
    return issues.filter(({ symbol }) => {
        const [cls, member, ...rest] = String(symbol).split(".");
        const c = classes.get(cls);
        if (!c || rest.length) return true;
        return member !== undefined && !(c.children ?? []).some(m => m.name === member);
    }).map(i => i.symbol);
}
