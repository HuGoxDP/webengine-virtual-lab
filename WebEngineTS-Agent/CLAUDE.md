# CLAUDE.md

@../planning/ECOSYSTEM.md
@../planning/ENGINE-GAPS.md

# WebEngineTS-Agent

Browser driver (`createSession`), the `scenario-run` CLI, the `webengine-mcp` stdio server and its `wetools`
CLI twin for AI tooling over WebEngineTS scenarios. Usage: `README.md`; tool reference: `docs/tools.md`.

## Rules

1. **Data flows one way: engine -> `engine/` -> here.** `engine/WebEngineTS.standalone.js` and `.d.ts`
   arrive through `npm run release:local` in WebEngineTS and are gitignored. Never import engine
   source, never edit `engine/`.
2. **The bridge is reached only through Playwright `page.evaluate`.** The one socket this repo opens
   is the static server in `src/server.mjs`, bound to `127.0.0.1`. A test greps `src/` for any other
   `.listen(`.
3. **No shell.** Child processes use `execFile` with an argv array. `src` (path, ZIP, URL) is untrusted.
4. **The host page opens the bridge and log capture before the scenario loads** (`src/host.mjs`);
   the engine freezes the lock when `Scenario.run()` starts.
5. **Keep `Session` and `Report` as in `src/types.d.ts`** - the tools build on them.
6. A folder is packed by `ScenarioCreator/build-package.mjs --dir --out --engine-types`, which
   compiles against this repo's fresh `engine/WebEngineTS.d.ts`, not ScenarioCreator's engine copy.
7. **`src/toolbox.mjs` is the one tool set.** `mcp.mjs` and `wetools.mjs` are thin adapters; a new tool
   goes in `toolbox.mjs` (schema, description, handler) and `docs/tools.md`. `src` is checked by
   `paths.mjs` (allowed roots, realpath) before anything reads it; tool errors use the seven codes of `ERROR_CODES` (`no-session`, `session-lost`, `bad-input`, `not-found`, `timeout`, `launch-failed`, `not-supported`).

## Tests

`npm test`. Real-browser tests skip with `WETOOLS_BROWSER=0`. Fixtures are hand-built ZIPs
(`tests/helpers.mjs`), so no compiler is needed. `tests/tools.test.mjs` needs no browser (fake session, `tests/fakes.mjs`);
`tests/mcp.test.mjs` drives the server with the SDK client. `api_lookup` tests use a small fixture api.json. For Kepler outside the sibling layout set
`WETOOLS_SCENARIO_CREATOR`.
