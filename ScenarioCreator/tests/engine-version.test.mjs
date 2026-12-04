import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { rootDir } from "./helpers.mjs";

// DW-1.2 (AC-23): the dependency URL, the lock and the installed package must
// all name the same engine version. Every version below is READ FROM THE FILES
// — this test contains no engine-version literal on purpose, so the engine
// bump itself cannot silently leave the test behind.

/** The monorepo engine's own version: what a `file:` tarball packed by release:local is built from. */
const engineSourceVersion = () =>
    JSON.parse(readFileSync(path.join(rootDir, "..", "WebEngineTS", "package.json"), "utf8")).version;

/** Tarball version from a release URL like .../WebEngineTS-<version>.tgz, or the engine source for a `file:` spec. */
function versionFromTarballUrl(url) {
    if (String(url ?? "").startsWith("file:")) return engineSourceVersion();
    const m = /WebEngineTS-(\d+\.\d+\.\d+)\.tgz$/.exec(String(url ?? ""));
    return m ? m[1] : undefined;
}

/**
 * Reads the four places the engine version is recorded under `dir`:
 * package.json's dependency URL, the lock's root dependency URL, the lock's
 * node_modules/WebEngineTS entry (version/resolved/integrity) and the
 * installed node_modules/WebEngineTS/package.json.
 */
export function engineVersions(dir) {
    const pkg = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8"));
    const lock = JSON.parse(readFileSync(path.join(dir, "package-lock.json"), "utf8"));
    const depUrl = pkg.dependencies?.WebEngineTS;
    const entry = lock.packages?.["node_modules/WebEngineTS"];
    const installedPkg = path.join(dir, "node_modules", "WebEngineTS", "package.json");
    return {
        depUrl,
        depVersion: versionFromTarballUrl(depUrl),
        lockDepUrl: lock.packages?.[""]?.dependencies?.WebEngineTS,
        lockVersion: entry?.version,
        lockResolved: entry?.resolved,
        lockResolvedVersion: versionFromTarballUrl(entry?.resolved),
        lockIntegrity: entry?.integrity,
        installed: existsSync(installedPkg)
            ? JSON.parse(readFileSync(installedPkg, "utf8")).version
            : undefined,
    };
}

/** Shared comparison helper: throws unless every recorded version agrees. */
export function assertEngineVersionsAgree(dir) {
    const v = engineVersions(dir);
    assert.ok(v.depUrl, "package.json must depend on the WebEngineTS tarball URL");
    assert.strictEqual(v.lockDepUrl, v.depUrl, "lock root dependency must equal package.json's URL");
    assert.strictEqual(v.lockResolved, v.depUrl, "lock resolved URL must equal package.json's URL");
    assert.ok(v.depVersion, "dependency URL must name a WebEngineTS-<version>.tgz tarball");
    assert.strictEqual(v.lockVersion, v.depVersion, "lock version must equal the URL's version");
    assert.strictEqual(v.lockResolvedVersion, v.depVersion, "lock resolved URL must carry the same version");
    const local = String(v.depUrl).startsWith("file:");
    assert.ok(local || (typeof v.lockIntegrity === "string" && v.lockIntegrity.length > 0),
        "lock must pin the tarball's integrity");
    // release:local installs `<version>-local.<stamp>`; the base must still be the engine's.
    assert.strictEqual(local ? v.installed?.replace(/-local\..*$/, "") : v.installed, v.depVersion,
        "installed node_modules/WebEngineTS must report the same version");
    return v;
}

test("DW-1.2 dependency URL, lock and installed package agree on the engine version", () => {
    assertEngineVersionsAgree(rootDir);
});

test("DW-1.2 dirty leg: a hand-made package/lock pair with different versions fails the same helper", () => {
    const v = engineVersions(rootDir);
    // Derive a mismatching lock version arithmetically — still no version literal.
    const lastDigit = v.depVersion.slice(-1);
    const bumped = v.depVersion.slice(0, -1) + (lastDigit === "9" ? "0" : String(Number(lastDigit) + 1));
    assert.notStrictEqual(bumped, v.depVersion);
    const dir = mkdtempSync(path.join(tmpdir(), "engine-version-dirty-"));
    writeFileSync(path.join(dir, "package.json"), JSON.stringify({
        name: "dirty", version: "1.0.0", dependencies: { WebEngineTS: v.depUrl },
    }));
    writeFileSync(path.join(dir, "package-lock.json"), JSON.stringify({
        name: "dirty", version: "1.0.0", lockfileVersion: 3, requires: true,
        packages: {
            "": { name: "dirty", version: "1.0.0", dependencies: { WebEngineTS: v.depUrl } },
            "node_modules/WebEngineTS": {
                version: bumped, resolved: v.depUrl, integrity: "sha512-dirty",
            },
        },
    }));
    assert.throws(() => assertEngineVersionsAgree(dir), /lock version/);
});

function manifestOf(zip) {
    const tar = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
    return JSON.parse(execFileSync(existsSync(tar) ? tar : "tar", ["-xOf", zip, "manifest.json"], { encoding: "utf8" }));
}

test("DW-1.2 built GuidFromMeta archive stamps the agreed version as engineVersion",
    { timeout: 300000 }, () => {
        const v = assertEngineVersionsAgree(rootDir);
        execFileSync(process.execPath, ["build-package.mjs", "--scenario", "GuidFromMeta"], {
            cwd: rootDir, stdio: "pipe",
        });
        const manifest = manifestOf(path.join(rootDir, "ReleaseScenarios", "test", "GuidFromMeta.zip"));
        assert.strictEqual(manifest.engineVersion, String(v.depUrl).startsWith("file:") ? v.installed : v.depVersion);
    });
