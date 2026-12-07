// Reads the TypeScript compiler's complaints out of a failed pack's output.
const DIAGNOSTIC = /^(.+?)\((\d+),(\d+)\):\s*error\s+(TS\d+):?\s*(.*)$/;
const STACK_FRAME = /^\s+at /;
const FALLBACK_LINES = 20;

const slashes = path => path.replaceAll("\\", "/");

/** `file` relative to `dir` with forward slashes; a path outside `dir` stays absolute. */
function relativeTo(dir, file) {
    const base = `${slashes(dir).replace(/\/+$/, "")}/`;
    const path = slashes(file);
    return path.toLowerCase().startsWith(base.toLowerCase()) ? path.slice(base.length) : path;
}

/**
 * @param {string} output  stdout + stderr of the pack script
 * @param {string} dir  the scenario folder (diagnostic files are made relative to it)
 * @returns {{ diagnostics: { file: string, line: number, col: number, code: string, message: string }[], message: string }}
 *   `message` holds only the `error TS` and `[build]` lines; with none of those, the output's last lines without Node stack frames.
 */
export function parseDiagnostics(output, dir) {
    const lines = output.split(/\r?\n/).map(l => l.trimEnd()).filter(l => l.trim() !== "");
    const diagnostics = [];
    const kept = [];
    for (const line of lines) {
        const m = DIAGNOSTIC.exec(line.trim());
        if (m) {
            diagnostics.push({ file: relativeTo(dir, m[1]), line: Number(m[2]), col: Number(m[3]), code: m[4], message: m[5] });
            kept.push(line.trim());
        } else if (line.trim().startsWith("[build]")) {
            kept.push(line.trim());
        }
    }
    const fallback = lines.filter(l => !STACK_FRAME.test(l)).slice(-FALLBACK_LINES);
    return { diagnostics, message: (kept.length ? kept : fallback).join("\n") };
}
