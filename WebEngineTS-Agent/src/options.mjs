// Options shared by `webengine-mcp` and `wetools`: allowed roots and the per-wait timeout.
import { delimiter, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const COMMON_OPTIONS = {
    root: { type: "string", multiple: true },
    timeout: { type: "string" },
    caps: { type: "string" },
};

export const COMMON_USAGE = `  --root <dir>    folder a scenario src may point into (repeatable; env WETOOLS_ROOTS, ';' or ':' separated).
                  Default: the folder that holds this repo. Relative src starts at the first root.
  --timeout ms    limit for each wait: load, first frame, frames (default 60000)
  --caps a,b      tool groups beyond core: control, test, profile, mutate (env WETOOLS_CAPS). Default: core only`;

/** @returns {{ roots: string[], timeoutMs: number, caps: string[] }}  throws Error with a readable message on bad values */
export function commonOptions(values, env = process.env) {
    const fromEnv = env.WETOOLS_ROOTS ? env.WETOOLS_ROOTS.split(delimiter).filter(Boolean) : [];
    const roots = values.root?.length ? values.root : fromEnv.length ? fromEnv : [dirname(REPO)];
    const text = values.timeout ?? "60000";
    if (!/^\d+$/.test(text) || Number(text) < 100 || Number(text) > 3_600_000) throw new Error(`--timeout must be an integer 100..3600000, got "${text}"`);
    const caps = (values.caps ?? env.WETOOLS_CAPS ?? "").split(",").map(c => c.trim()).filter(Boolean);
    return { roots, timeoutMs: Number(text), caps };
}
