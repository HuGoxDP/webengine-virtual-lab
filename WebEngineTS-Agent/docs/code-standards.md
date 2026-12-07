<!-- base-commit: fc2e94dc09dc962dcedc5b09a9c7a8993006057d -->
<!-- generated: 2026-12-07 -->
# Code Standards

Node >= 22.2 ESM (`.mjs`), no build step, no TypeScript compile (types live in `src/types.d.ts`). Four-space indent, double quotes, semicolons.

## Forbidden Patterns

**No shell, ever.** Child processes use `execFile` with an argv array; `src` is untrusted.
```js
// DO - src/source.mjs:58-59: argv array, process.execPath, no shell string
const args = [script, "--dir", dir, "--out", out];
await execFileAsync(process.execPath, args, { cwd: creator, maxBuffer: 16 * 1024 * 1024, windowsHide: true });
// DON'T - exec(`node ${script} --dir ${dir}`) lets a crafted folder name inject commands
```

**No second socket.** The only `.listen(` in `src/` is `src/server.mjs:30`, bound to `127.0.0.1`; `tests/browser.test.mjs:38` patches `net.Server.prototype.listen` and fails on anything else.

**Never import engine source or edit `engine/`.** It holds the gitignored bundle `engine/WebEngineTS.standalone.js`; the engine is reached only inside the page, through `page.evaluate` (`globalThis.__webengine_bridge__`).

**Never read a client `src` without `resolveSrc`.**
```js
// DO - src/toolbox.mjs open(): allow-list + realpath before any fs access
const target = resolveSrc(src, allowed);
// DON'T - readFileSync(src) / resolve(src): traversal, symlinks, UNC and `file:` URLs get through
```

**Never throw a bare `Error` for a tool failure,** and never invent a code outside `ERROR_CODES`.

**Never hand a tool a new input shape without a strict schema** (`z.strictObject`), so unknown keys come back as `bad-input`.

## Code Examples

### A tool: schema, description, handler, nothing else
```js
// DO - src/toolbox.mjs:30-61: the three tables are keyed by tool name;
// mcp.mjs and wetools.mjs only adapt, they hold no tool logic
const SCHEMAS = { memory: z.strictObject({}), wait_frames: z.strictObject({ n: int(1, 600).describe("frames to let pass") }) };
const DESCRIPTIONS = { memory: "Engine memory report: objects, textures, geometry, renderer counters." };
const NEEDS_SESSION = new Set(["scene_tree", "inspect", "logs", "memory"]);
// DON'T - registering server.tool("memory", ...) in mcp.mjs: wetools would not get it
```

### Bridge call
```js
// DO - src/toolbox.mjs bridge(): unwrap {ok}, throw the mapped AgentError
const answer = await session.bridge(method, ...args);
if (!answer.ok) throw bridgeError(answer, session);
// DON'T - session.page.evaluate(...) from a handler: only session.mjs touches Playwright
```

### Comments
```js
// DO - one short line, says why (src/paths.mjs:48)
// Refused before any filesystem call, so a UNC or device path outside the roots is never touched.
// DON'T - multi-line banners, restating the next line, or task IDs
```

## Error Handling

Two channels, never mixed:
- **Session-level results** are `{ ok: true, value }` / `{ ok: false, code, message, stack? }` (`src/session.mjs:30` `fail`, `:108`). `load` returns them, `bridge` returns the bridge answer unchanged.
- **Tool-level failures** throw `AgentError(code, message)` (`src/source.mjs:14`); `toolbox.call` catches and answers `{ isError: true, content: [{ type: "text", text: '{"code","message"}' }] }` (`src/toolbox.mjs:242-246`). `call` never throws.

Codes (`ERROR_CODES`, `src/toolbox.mjs:15`): `no-session`, `session-lost`, `bad-input`, `not-found`, `timeout`, `launch-failed`. Anything else is reported as `internal` (a bug). `load-error` (pack failure, oversized ZIP) is not a tool code: `scenario_build` turns it into `status: "build-failed"` (`src/toolbox.mjs:146`).

Bridge code mapping (`bridgeError`, `src/toolbox.mjs:65`):
```js
// no-app/no-frame -> no-session; locked -> launch-failed; not-found -> not-found;
// closed/crash text or session.lost -> session-lost; "did not answer" -> timeout
if (code === "no-app" || code === "no-frame") return fail("no-session", message);
```
Playwright `TimeoutError` has no `code`: wrap with `asAgentError(e)` (`src/source.mjs:22`) before mapping. A timeout marks the session non-reusable (`state.reusable = false`).

Empty `catch` is allowed only with a one-line reason (`src/toolbox.mjs` `dropSession`: "best effort: a dead browser may refuse to close").

## Imports & Dependency Direction

Order: `node:` builtins, then packages (`zod`, `@modelcontextprotocol/sdk/...`), then relative `./x.mjs` (always with the extension). Named imports, no default exports, no barrel except `src/index.mjs` (the public API).

```
source.mjs, paths.mjs, host.mjs, server.mjs, playwright.mjs, zipinfo.mjs   leaves (paths -> source only)
session.mjs      -> source, server, host, playwright
run.mjs, report.mjs                                                    -> session/source
toolbox.mjs      -> paths, run, session, source, zipinfo, apidocs, zod
mcp.mjs, wetools.mjs, cli.mjs, mcp-main.mjs                           adapters -> toolbox / run
bin/*.mjs        -> one `main()` call from src, nothing else
```
`src` never imports `tests/` or `bin/`. Playwright is loaded lazily through `loadPlaywright` (`src/playwright.mjs:19`), never `import "playwright"`. Dependencies that adapters need (`createSession`, `env`, `stdout`) are injected as options with real defaults (`src/cli.mjs` `main(argv, { stdout, stderr, env, createSession })`).

## Testing Patterns

Runner: `node --test --test-concurrency=1 tests/*.test.mjs` (serial: one browser, shared temp dirs and ports). No Jest/Vitest.

- `tests/tools.test.mjs`, `tests/mcp.test.mjs`, `tests/units.test.mjs`: no browser. `tests/browser.test.mjs`: real Edge, `describe(..., { skip: NO_BROWSER })`; set `WETOOLS_BROWSER=0` to skip (`tests/helpers.mjs:8`).
- Sessions are faked with `fakeSession(over)` (`tests/fakes.mjs`): records `calls`, overrides per-method answers through `answers`, errors through `framesError` / `screenshotError`. Build a toolbox with `fakeToolbox`, a sandbox with `workspace()` (root, an `outside` sibling, an `ok.zip`).
- Scenario fixtures are hand-built stored ZIPs: `zip({ "manifest.json": "..." })` in `tests/helpers.mjs`; never need a compiler. `tempDir()` for scratch.
- Tools are exercised through one table-driven suite: `TOOLS`, `VALID`, `INVALID` per tool (`tests/tools.test.mjs:25-47`). A new tool adds a row to each.
```js
// DO - assert the structured error, not message prose alone
assert.equal(parse(result).code, "bad-input");
```
Child-process and MCP-wire tests spawn `process.execPath` with argv arrays, same rule as `src`.

## Naming

- Files: lowercase single word `.mjs` (`toolbox.mjs`, `paths.mjs`); the adapter pair is `mcp.mjs` (server factory) + `mcp-main.mjs` (stdio `main`); `bin/<tool>.mjs` matches the `package.json` `bin` key.
- Tools: `snake_case` (`scene_tree`, `wait_frames`); CLI flags `--kebab` / lowercase; env vars `WETOOLS_*` (`WETOOLS_BROWSER`, `WETOOLS_BROWSER_PATH`, `WETOOLS_SCENARIO_CREATOR`, `WETOOLS_API_JSON`) plus `PLAYWRIGHT_E2E_DIR`.
- Constants `UPPER_SNAKE` (`MAX_ZIP_BYTES`, `NEEDS_SESSION`); errors `AgentError`; timeouts carry the unit: `timeoutMs`, `loadMs`.
- Terms: "session" (live browser), "toolbox" (tool set), "bridge" (engine Runtime Bridge), "report" (run result).

## File Organization

```
src/toolbox.mjs   all tools: SCHEMAS + DESCRIPTIONS + handlers + NEEDS_SESSION
src/session.mjs   browser lifecycle, load/frames/bridge/screenshot
src/host.mjs      host page HTML (bridge + log capture opened before the scenario)
src/report.mjs    pure report building, compact/full, exit codes
src/cli.mjs       scenario-run flags;  src/wetools.mjs  wetools CLI;  src/mcp*.mjs  MCP
src/types.d.ts    Session, Report, LogEntry (keep stable)
bin/              thin entry points;  tests/  *.test.mjs + helpers/fakes;  docs/tools.md
```
- **New MCP/wetools tool:** schema, description and handler in `src/toolbox.mjs` (add to `NEEDS_SESSION` if it needs one), a row in `docs/tools.md`, rows in `TOOLS`/`VALID`/`INVALID` in `tests/tools.test.mjs`. Do not touch `mcp.mjs` / `wetools.mjs`.
- **New `scenario-run` flag:** `OPTIONS` + `USAGE` + `parseCli` in `src/cli.mjs` (validate with `toInt`), then the README flag table.
- **New report field:** type in `src/types.d.ts`, built in `src/report.mjs`, README report list; decide its compact behavior.

## Technology Decisions

- **No Playwright in `package.json`.** It is borrowed at runtime from `virtual-lab/e2e` (or `testv/virtual-lab/e2e`, or `PLAYWRIGHT_E2E_DIR`) via `createRequire` (`src/playwright.mjs`), so one install serves the ecosystem; a missing one answers `launch-failed` with the hint.
- **Engine bundle is delivered, not built here:** `npm run release:local` in WebEngineTS copies `engine/WebEngineTS.standalone.js` + `.d.ts`; both are gitignored. Verify the build through `build` (`BuildInfo`), not by grepping.
- **`page.evaluate` bridge, no CDP/network.** The host page (`src/host.mjs`) enables `RuntimeBridge` and `Debug.capture` before `loadScenarioFromBuffer`, because the engine freezes the lock when `Scenario.run()` starts.
- **Allow-listed roots:** `createToolbox({ roots })`; relative `src` resolves from the first root; both lexical and real paths must be inside (`src/paths.mjs:36-57`). URLs are http(s) only.
- **Folders are packed by ScenarioCreator** (`build-package.mjs --dir --out --engine-types`) against this repo's `engine/WebEngineTS.d.ts`, so the compile matches the bundle that will run it.
- **Tool calls are serialized** on one promise queue (`src/toolbox.mjs:86`, `:270`): one live session, no interleaving.
- **Exact-pinned deps** (`@modelcontextprotocol/sdk`, `zod`); `Server` (low-level) rather than `McpServer` so bad input stays a structured `bad-input` (`src/mcp.mjs:1`).

## Exemplar Files

**`src/toolbox.mjs`** - schemas as data, error-code mapping, injected `createSession`, serialized calls.
**`src/paths.mjs`** - untrusted-input validation with JSDoc `@throws`, lexical-then-real checks.
**`src/session.mjs`** - the only Playwright-touching module; `{ok}` results plus `AgentError` for launch failures.
**`tests/fakes.mjs`** - the fake-session pattern every browserless test builds on.
