# AGENTS.md: working on WebEngineTS scenarios

For any AI assistant (Claude, GPT/Codex, Gemini, opencode). Vendor-neutral; no tool-specific syntax.
WebEngineTS is a Unity-like 3D engine in TypeScript. Scenario code imports only from `"WebEngineTS"`.

## Rule one: do not guess the API from Unity

The names look like Unity's but are not the same (`go.getComponent(Camera)`, `Transform.rotate(Vector3)`,
`EngineObject.Instantiate`, no `Random`, no `OnCollisionEnter`). Look it up first.

Docs ship in the engine package under `docs/ai/` (in the engine repo: `WebEngineTS/docs/ai/`, built by
`npm run docs:ai`; also inside the packed tarball at `node_modules/WebEngineTS/docs/ai/`):

| File | Use it for |
|---|---|
| `llms.txt` | Map: what exists, exports grouped by area |
| `llms-full.txt` | Every public export: signature plus one-line doc. Members read `Class.member`. `(undocumented)` marks a missing doc comment |
| `api.json` | Same API as TypeDoc JSON, for tools (the `api_lookup` tool reads it) |
| `unity-map.md` | Unity API to WebEngineTS equivalent, or "missing" |
| `scenario-guide.md` | Folder layout, build rules, one minimal runnable scenario, host-side Debug and RuntimeBridge |
| `example-scenario/` | That scenario as files |

Read `scenario-guide.md` before writing a scenario and `unity-map.md` before using any Unity name.
Search `llms-full.txt` for a method before calling it.

## Hard rules

- Never import `three` or expose Three.js types. The engine hides it.
- Data flows one way: engine, then tarball or standalone bundle, then consumers. The engine imports from no consumer.
- A scenario never embeds benchmark or diagnostics harnesses, and never opens `Debug.capture` or `RuntimeBridge`; those are host-only.
- If the engine cannot do something, do not work around it silently: add a row to `planning/ENGINE-GAPS.md` and write the full entry in your repo's own gap list. Re-check the current build first; the list ages quickly.
- An engine change reaches consumers only through `npm run release:local` in `WebEngineTS/`.
- Comments in code are few and short; code, identifiers and comments are English.

## Observing a running scenario (hosts)

Both facilities are closed unless the host opens them before scenario scripts run.

- `Debug.capture.allowHost()` then `Debug.capture.start(capacity)`: ring buffer of console output and uncaught errors; `Debug.capture.read(sinceSeq)` returns `{ entries, nextSeq, dropped }`.
- `RuntimeBridge.enable()` publishes `globalThis.__webengine_bridge__` (v1, read-only): `tree`, `get(path)`, `logs`, `capture`, `memory`, `types`, `build`. Every call returns `{ ok, value }` or `{ ok: false, code, message }`; objects are addressed by hierarchy path (`Root/Child[2]`). `RuntimeBridge.lockHost()` freezes the lock.

Details and an example: `scenario-guide.md`, section "Seeing what ran".

## Agent tools: WebEngineTS-Agent

A separate repo (`WebEngineTS-Agent/`) builds and runs a scenario headlessly and lets an
assistant read what happened. Read-only: it never changes a running scenario. Full reference:
`WebEngineTS-Agent/docs/tools.md`.

- `webengine-mcp`: stdio MCP server, id `webengine`, registered by the root `.mcp.json`
  (`node WebEngineTS-Agent/bin/webengine-mcp.mjs`; copy `WebEngineTS-Agent/.mcp.example.json` to `.mcp.json`). Tools: `scenario_build`,
  `scenario_open`, `scenario_run`, `scene_tree`, `query`, `inspect`, `logs`, `screenshot`, `memory`, `wait_frames`,
  `api_lookup`, `session_close`.
- `wetools <tool> '<json>'`: the same tools as a CLI for agents without MCP. Each call is its own process, so
  use `wetools batch` (JSON lines on stdin) to keep one session across calls. `wetools` exits 1 on a failed
  scenario (`error`, `timeout`, `load-failed`, `build-failed`); `batch` stops at the first failure (`--keep-going` to continue).
- `scenario-run <folder|zip|url> [--frames N] [--shots 0,119] [--json r.json]`: one-shot run, report with
  `status`, logs, errors, scene tree, memory, screenshots. Exit 0 clean, 1 scenario error or timeout, 2 tool failure.

The loop: edit scenario files with your own file tools, `scenario_build`, `scenario_open`, `wait_frames`, then
`query` / `scene_tree` / `inspect` / `logs` / `screenshot`. A scenario is clean when `status` is `ok`.

Reading the scene:
- `query` finds objects by name (`exact`/`prefix`/`contains`), required components (`with`/`without`) or `active`.
  Hits and `scene_tree` rows carry a ref (`nN`), which `inspect` and `scene_tree` accept in place of a path. `inspect` of a ref
  adds the world pose, `parent` and `activeInHierarchy`. A ref is valid only in the session that issued it.
- `inspect {id:"@scenario"}` shows the scenario's own fields, `_private` ones included.
- `format:"text"` (about 4x smaller than JSON) and `file` (write the full answer to a file inside an allowed root) work on
  `scene_tree`, `query`, `logs` and `scenario_run`.
- `api_lookup` lists an inherited member once, always gives the signature, and adds `knownIssue` from
  `WebEngineTS/docs/ai/known-issues.json`.

Failures:
- An error carries `source: {file, line, col}` (`scripts/<File>.ts:<line>`); a failed build returns `diagnostics`.
- A hung scenario (an `update` that never returns) is detected in 15 s: `session-lost`. Every timeout carries `phase`,
  `framesRun`, `reason` and a `hint`.

Limitation: the tools cannot inject clicks or key presses (planned, see `PLAN.md`).

Setup: `npm run release:local` in `WebEngineTS/` (delivers the engine bundle), Edge or
`WETOOLS_BROWSER_PATH`, Playwright borrowed from `virtual-lab/e2e` (`npm ci` there). Env knobs:
`WETOOLS_SCENARIO_CREATOR` (packer for scenario folders), `WETOOLS_BROWSER_PATH`, `WETOOLS_API_JSON`
(default `WebEngineTS/docs/ai/api.json`), `WETOOLS_ROOTS` (allowed `src` roots), `WETOOLS_BROWSER=0` (tests only).
`src` must be inside an allowed root or an http(s) URL; a URL may reach localhost and internal hosts, so run it
only on a machine where that is acceptable.
