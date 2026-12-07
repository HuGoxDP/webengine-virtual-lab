// Turns a client-supplied `src` into something safe to read: an http(s) URL, or a real folder / .zip inside an allowed root.
import { realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { AgentError } from "./source.mjs";

const MAX_SRC = 4096;
const OTHER_SCHEME = /^[a-z][a-z0-9+.-]+:/i; // two or more characters, so `C:\` is not a scheme

const inside = (root, path) => {
    const rel = relative(root, path);
    return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
};
export const insideAny = (roots, path) => roots.some(root => inside(root, path));
const bad = message => new AgentError("bad-input", message);

/**
 * The allowed folders: `real` are their real paths, `lexical` also the spelling they were given in (a symlinked root).
 * Throws if one does not exist.
 */
export function realRoots(roots) {
    if (!roots.length) throw new Error("at least one allowed root is required");
    const real = roots.map(root => realpathSync.native(resolve(root)));
    return { real, lexical: [...new Set([...real, ...roots.map(root => resolve(root))])] };
}

/**
 * @param {string} src  relative paths are taken from the first root
 * @param {ReturnType<typeof realRoots>} roots
 * @returns {string} the URL, or the real path of a folder or .zip file inside a root
 * @throws {AgentError} bad-input (outside the roots, wrong kind, bad URL), not-found (inside a root but missing)
 */
export function resolveSrc(src, roots) {
    if (typeof src !== "string" || src.trim() === "" || src.length > MAX_SRC || src.includes("\0")) throw bad("src must be a non-empty path or http(s) URL (at most 4096 characters)");
    if (/^https?:\/\//i.test(src)) {
        try {
            const url = new URL(src);
            if (url.protocol === "http:" || url.protocol === "https:") return url.href;
        } catch { /* falls through to the refusal below */ }
        throw bad(`not a valid http(s) URL: ${src}`);
    }
    if (OTHER_SCHEME.test(src)) throw bad(`only http(s) URLs and paths are accepted, got "${src.split(":")[0]}:"`);

    const relativeHint = isAbsolute(src) ? "" : ` Relative paths start at the first root (${roots.real[0]}), not at the current folder.`;
    const refusal = () => bad(`src is outside the allowed folders (${roots.real.join(", ")}).${relativeHint} Pass a path inside one of them, or an http(s) URL.`);
    const lexical = resolve(roots.real[0], src);
    // Refused before any filesystem call, so a UNC or device path outside the roots is never touched.
    if (!insideAny(roots.lexical, lexical)) throw refusal();
    let real;
    try {
        real = realpathSync.native(lexical);
    } catch (e) {
        if (e.code === "ENOENT" || e.code === "ENOTDIR") throw new AgentError("not-found", `no such file or folder: ${lexical}`);
        throw bad(`cannot resolve src (${e.code ?? e.message})`);
    }
    if (!insideAny(roots.real, real)) throw refusal();
    if (!statSync(real).isDirectory() && !/\.zip$/i.test(real)) throw bad("src must be a scenario folder or a .zip file");
    return real;
}
