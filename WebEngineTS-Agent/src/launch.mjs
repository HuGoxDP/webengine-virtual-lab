// Picks and starts the browser: an explicit exe, a named channel, or Edge with Playwright's Chromium as the fallback.
import { AgentError } from "./source.mjs";

export const NO_BROWSER_HELP = "Install Microsoft Edge, or Playwright's Chromium (`npx playwright install chromium` in virtual-lab/e2e), or set WETOOLS_BROWSER_PATH=<path to a Chromium-based browser>.";

/** Ordered launch attempts for `env`; each is `{ name, options }` for launchPersistentContext. */
export function launchPlans(env = process.env) {
    if (env.WETOOLS_BROWSER_PATH) return [{ name: "custom", options: { executablePath: env.WETOOLS_BROWSER_PATH } }];
    const channel = env.WETOOLS_BROWSER_CHANNEL;
    if (channel === "none") return [{ name: "chromium", options: {} }];
    if (channel) return [{ name: channel, options: { channel } }];
    return [{ name: "msedge", options: { channel: "msedge" } }, { name: "chromium", options: {} }];
}

/**
 * @returns {Promise<{ context: import("playwright").BrowserContext, browser: string }>}
 * @throws {AgentError} code "launch-failed" with one message when no plan starts
 */
export async function launchContext(chromium, userDataDir, options, env = process.env) {
    const failures = [];
    for (const { name, options: plan } of launchPlans(env)) {
        try {
            return { context: await chromium.launchPersistentContext(userDataDir, { ...plan, ...options }), browser: name };
        } catch (e) {
            failures.push(`${name}: ${String(e?.message ?? e).split("\n")[0]}`);
        }
    }
    throw new AgentError("launch-failed", `cannot start the browser (${failures.join("; ")})\n${NO_BROWSER_HELP}`);
}
