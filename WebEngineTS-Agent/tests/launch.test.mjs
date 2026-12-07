// DW-4.4: which browser starts, and the one message when none does. A fake `chromium` stands in for Playwright.
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { launchContext, launchPlans } from "../src/launch.mjs";

/** A chromium whose launches succeed only for the listed plans ("msedge", "chromium", "custom" or a channel). */
function fakeChromium(works) {
    const calls = [];
    return {
        calls,
        async launchPersistentContext(dir, options) {
            calls.push({ dir, ...options });
            const name = options.executablePath ? "custom" : options.channel ?? "chromium";
            if (!works.includes(name)) throw new Error(`browserType.launchPersistentContext: Executable doesn't exist for ${name}\n  extra detail line`);
            return { name };
        },
    };
}
const BASE = { headless: true, viewport: { width: 1, height: 1 } };

describe("DW-4.4 browser launch plans", () => {
    test("default: Edge first, then Playwright's Chromium", () => {
        assert.deepEqual(launchPlans({}).map(p => p.name), ["msedge", "chromium"]);
    });

    test("WETOOLS_BROWSER_CHANNEL=none means the bundled Chromium only; another value is that channel only", () => {
        assert.deepEqual(launchPlans({ WETOOLS_BROWSER_CHANNEL: "none" }), [{ name: "chromium", options: {} }]);
        assert.deepEqual(launchPlans({ WETOOLS_BROWSER_CHANNEL: "chrome" }), [{ name: "chrome", options: { channel: "chrome" } }]);
    });

    test("WETOOLS_BROWSER_PATH wins over the channel and has no fallback", () => {
        assert.deepEqual(launchPlans({ WETOOLS_BROWSER_PATH: "C:/b.exe", WETOOLS_BROWSER_CHANNEL: "none" }), [{ name: "custom", options: { executablePath: "C:/b.exe" } }]);
    });
});

describe("DW-4.4 launchContext", () => {
    test("Edge present: Edge starts and Chromium is never tried", async () => {
        const chromium = fakeChromium(["msedge", "chromium"]);
        const { browser } = await launchContext(chromium, "dir", BASE, {});
        assert.equal(browser, "msedge");
        assert.equal(chromium.calls.length, 1);
        assert.deepEqual(chromium.calls[0], { dir: "dir", channel: "msedge", ...BASE });
    });

    test("DW-4.4 Edge missing: Playwright's Chromium starts, without a channel", async () => {
        const chromium = fakeChromium(["chromium"]);
        const { browser, context } = await launchContext(chromium, "dir", BASE, {});
        assert.deepEqual([browser, context.name], ["chromium", "chromium"]);
        assert.deepEqual(chromium.calls.map(c => c.channel), ["msedge", undefined]);
    });

    test("DW-4.4 WETOOLS_BROWSER_CHANNEL=none launches Chromium directly, never Edge", async () => {
        const chromium = fakeChromium(["msedge", "chromium"]);
        const { browser } = await launchContext(chromium, "dir", BASE, { WETOOLS_BROWSER_CHANNEL: "none" });
        assert.equal(browser, "chromium");
        assert.deepEqual(chromium.calls.map(c => c.channel), [undefined]);
    });

    test("DW-4.4 neither available: one launch-failed error naming both attempts and every remedy", async () => {
        const chromium = fakeChromium([]);
        await assert.rejects(launchContext(chromium, "dir", BASE, {}), e => {
            assert.equal(e.code, "launch-failed");
            assert.match(e.message, /msedge: .*Executable doesn't exist/);
            assert.match(e.message, /chromium: .*Executable doesn't exist/);
            assert.match(e.message, /Install Microsoft Edge/);
            assert.match(e.message, /playwright install chromium/);
            assert.match(e.message, /WETOOLS_BROWSER_PATH/);
            assert.ok(!e.message.includes("extra detail line"), "only the first line of each failure");
            return true;
        });
        assert.equal(chromium.calls.length, 2);
    });

    test("a missing WETOOLS_BROWSER_PATH is a single attempt with the same remedies", async () => {
        const chromium = fakeChromium([]);
        await assert.rejects(launchContext(chromium, "dir", BASE, { WETOOLS_BROWSER_PATH: "C:/none.exe" }), e => e.code === "launch-failed" && /WETOOLS_BROWSER_PATH/.test(e.message) && /custom:/.test(e.message));
        assert.equal(chromium.calls.length, 1);
        assert.equal(chromium.calls[0].executablePath, "C:/none.exe");
    });

    test("caller options (headless, args, viewport) reach every attempt", async () => {
        const chromium = fakeChromium(["chromium"]);
        await launchContext(chromium, "dir", { ...BASE, args: ["--x"] }, {});
        for (const call of chromium.calls) assert.deepEqual([call.headless, call.args, call.viewport], [true, ["--x"], BASE.viewport]);
    });
});
