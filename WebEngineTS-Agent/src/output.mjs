// Writes a tool's full output to a client-named file, only ever inside an allowed root.
import { existsSync, lstatSync, mkdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { insideAny } from "./paths.mjs";
import { AgentError } from "./source.mjs";

const MAX_PATH = 4096;
const EXTENSIONS = { text: [".json", ".txt", ".md", ".log", ".csv"], image: [".png", ".jpg", ".jpeg"] };
const DEVICE = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\..*)?$/i;
const DRIVE = /^[a-z]:[\\/]/i;
const bad = message => new AgentError("bad-input", message);

/**
 * @param {ReturnType<import("./paths.mjs").realRoots>} roots
 * @returns {{ check(file: string, kind?: "text"|"image"): void, write(file: string, content: string|Buffer, kind?: "text"|"image"): string }}
 *   `kind` picks the allowed extensions (text: .json .txt .md .log .csv; image: .png .jpg .jpeg). `write` returns the real path written. Relative paths start at the first root; a file may be replaced only if this writer created it.
 * @throws {AgentError} bad-input: `..`, UNC, drive or scheme prefixes, streams, device names, other extensions,
 *   anything resolving outside the roots (also through a symlink or junction), a directory, or a file this writer did not create
 */
export function createOutputWriter(roots) {
    const written = new Set();
    const key = path => (process.platform === "win32" ? path.toLowerCase() : path);
    const refusal = () => bad(`file must be inside the allowed folders (${roots.real.join(", ")}); a relative path starts at the first. Names: no "..", no drive or UNC path.`);

    /** Every refusal, before anything is created; `flag` is "wx" for a new file, "w" for one this writer made. */
    function plan(file, kind) {
        if (typeof file !== "string" || file.trim() === "" || file.length > MAX_PATH || file.includes("\0")) throw bad("file must be a non-empty path (at most 4096 characters)");
        if (/^[\\/]{2}/.test(file) || file.split(/[\\/]/).includes("..")) throw refusal();
        if (/^[a-z]:/i.test(file) && (process.platform !== "win32" || !DRIVE.test(file))) throw refusal();
        if (file.replace(DRIVE, "").includes(":")) throw bad("file must be a plain path, not a URL or a stream name");
        const name = basename(file);
        if (DEVICE.test(name)) throw bad(`"${name}" is a reserved device name`);
        if (!EXTENSIONS[kind].includes(extname(name).toLowerCase())) throw bad(`file must end in ${EXTENSIONS[kind].join(", ")}`);

        const target = resolve(roots.real[0], file);
        if (!insideAny(roots.lexical, target)) throw refusal();
        let ancestor = dirname(target);
        while (!existsSync(ancestor)) ancestor = dirname(ancestor);
        if (!statSync(ancestor).isDirectory()) throw bad(`${ancestor} is a file, not a folder`); // same answer on every OS
        const realAncestor = realpathSync.native(ancestor);
        if (!insideAny(roots.real, realAncestor)) throw refusal();
        const real = join(realAncestor, relative(ancestor, target));
        const info = lstatSync(real, { throwIfNoEntry: false });
        if (!info) return { real, flag: "wx" };
        if (info.isSymbolicLink() || info.isDirectory()) throw bad(`${real} is a ${info.isDirectory() ? "folder" : "link"}, not a file`);
        if (!written.has(key(real))) throw bad(`${real} already exists; pick a new name (only files written by these tools are replaced)`);
        return { real, flag: "w" };
    }

    return {
        check(file, kind = "text") {
            plan(file, kind);
        },
        write(file, content, kind = "text") {
            const { real, flag } = plan(file, kind);
            try {
                mkdirSync(dirname(real), { recursive: true });
                if (!insideAny(roots.real, realpathSync.native(dirname(real)))) throw refusal();
                writeFileSync(real, content, { flag });
            } catch (e) {
                throw e instanceof AgentError ? e : bad(`cannot write ${real} (${e.code ?? e.message})`);
            }
            written.add(key(real));
            return real;
        },
    };
}
