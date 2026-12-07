# WebEngineTS-Agent

A browser driver and a one-shot CLI that let an AI assistant (or a script) run a WebEngineTS
scenario and read back what happened: logs, errors, the scene tree, memory and screenshots.

It drives the engine's read-only Runtime Bridge (`globalThis.__webengine_bridge__`) through
Playwright `page.evaluate`. No network port is opened except a static server on `127.0.0.1`.

## Setup

In the monorepo the Agent already sits next to the engine (Ukrainian version: `README.uk.md`):

```
cd WebEngineTS-Agent && npm install
cd ../WebEngineTS && npm install && npm run build && npm run release:local   # delivers engine/WebEngineTS.standalone.js + .d.ts here
cd ../virtual-lab/e2e && npm ci                                           # Playwright (borrowed, see below)
cd ../.. && cp WebEngineTS-Agent/.mcp.example.json ./.mcp.json            # repository root: MCP client config
```

Needs Node 22.2+, Microsoft Edge (or `WETOOLS_BROWSER_PATH=<chromium-based exe>`; without Edge, Playwright's own Chromium
is used, and `WETOOLS_BROWSER_CHANNEL=none` skips Edge, another value names a Playwright channel), and a Playwright
install. Playwright is borrowed from `virtual-lab/e2e` (or `testv/virtual-lab/e2e`), like the engine's smoke
scripts; set `PLAYWRIGHT_E2E_DIR` for another location. Packing a scenario *folder* uses
`../ScenarioCreator` (or `WETOOLS_SCENARIO_CREATOR`); `api_lookup` reads `../WebEngineTS/docs/ai/api.json`
(`npm run docs:ai` in the engine writes it; `WETOOLS_API_JSON` overrides). Without the engine bundle,
Playwright or a browser a tool answers `launch-failed` and says what to install.

## scenario-run

```
node bin/scenario-run.mjs <folder|zip|url> [--frames N] [--shots 0,119] [--json r.json] [--timeout ms] [--gpu] [--full]
```

| Flag | Meaning |
|---|---|
| `--frames N` | engine frames to run after the first one (default 60) |
| `--shots i,j` | frame indexes (0 = first frame, below N) saved as `<scenario>-shot-<i>.png` next to `--json`, or in `./out` |
| `--json file` | write the report there; without it the report is printed |
| `--timeout ms` | limit for each wait: load, first frame, frames (default 60000) |
| `--full` | full report: every log stack, all logs, the whole scene tree (default: compact, see `docs/tools.md`) |
| `--gpu` | headed Edge on the real GPU instead of headless software rendering |

Exit codes: `0` clean, `1` the scenario errored or timed out, `2` tool, launch or path failure
(the body is then only `{tool, version, status, errors}`).

The report is compact by default (stacks only on errors, duplicate logs folded with `count`, last 200 logs, tree cut at 2 levels with `truncatedChildren`); `--full` (MCP `detail: "full"`) restores everything.

The report (`src/types.d.ts`): `status` (`ok` / `error` / `timeout`), `build` (engine stamp),
`timings`, `logs`, `errors` (the `error` and `exception` logs, plus a load error with the stack of
the throw), `tree`, `memory`, `shots`. A scenario that throws in `awake`, a ZIP without a manifest,
any `console.error` and any uncaught exception give `status: "error"`. A scenario that never loads
or never renders a frame gives `status: "timeout"` with the logs captured so far, plus `phase`
(`launch` / `load` / `first-frame` / `frames`), `framesRun`, `reason` and a `hint`. `reason: "stalled"`: the page
answered nothing for 15 s (an `update` that never returns), so the browser was killed and the session is lost.
`reason: "too-slow"`: frames advanced but not fast enough; the session stays open. A wait for `n` frames may
take `timeout x max(1, n/60)` (at most 10 timeouts).

The browser runs in its own temp profile (`wetools-profile-<pid>-*` in the temp dir), deleted on close. SIGINT,
SIGTERM, SIGHUP and a closed stdin kill the browser at once; a profile left by a process that was killed hard
is cleaned (browser included) by the next launch. An idle session is closed after 10 minutes.

## webengine-mcp and wetools

The same `Session` as a stdio MCP server (`bin/webengine-mcp.mjs`, server id `webengine`) and as a CLI
(`bin/wetools.mjs`): `scenario_build`, `scenario_open`, `scenario_run`, `scene_tree`, `query`, `inspect`, `logs`,
`screenshot`, `memory`, `visible`, `wait_frames`, `api_lookup`, `session_close`. These core tools run and observe, they
never change a running scenario. `--caps control` (or `WETOOLS_CAPS=control`) adds `pause`, `resume`, `step`, `input` and `click` to drive it
deterministically; `--caps test` adds `scenario_test` (runs the scenario's `tests/*.ts`, failures with `tests/File.ts:line`), `--caps profile` adds `profile` (a compact frame-time summary) and `--caps mutate` adds `mutate` (changes the live scene; off by default); `screenshot` takes `camera`, `object` and a size for a small picture of one thing. `scene_tree`/`query`/`inspect` take refs, `format:"text"` and `file`; errors carry `source {file,line,col}`; `api_lookup` hits carry `signature` and `knownIssue`. Add the server to a client with `.mcp.example.json` (copy it to the workspace
`.mcp.json`). `src` is limited to the allowed roots (default: the folder that holds this repo; `--root`,
`WETOOLS_ROOTS`) or an http(s) URL. The server also lists the engine's AI docs as MCP resources (`webengine://docs/...`) and a `write-scenario` prompt. Schemas, errors and examples: `docs/tools.md`. Verified runs from Claude
Code and opencode: `docs/transcripts/`.

`wetools` exits 1 when a scenario tool reports a status other than ok; `batch` stops at the first failure (`--keep-going` to continue).
Numbers and booleans may be sent as strings (`"60"`, `"true"`). A folder unchanged since the last build/open/run is not packed again.

Env knobs: `WETOOLS_SCENARIO_CREATOR`, `WETOOLS_BROWSER_PATH`, `WETOOLS_BROWSER=0` (tests), `WETOOLS_ROOTS`,
`WETOOLS_API_JSON` (default `../WebEngineTS/docs/ai/api.json`), `WETOOLS_IDLE_MS` (idle close, default 600000, 0 = off),
`WETOOLS_STALL_MS` (hang threshold, default 15000).

## Session API

```js
import { createSession } from "webengine-agent";
const session = await createSession({ gpu: false, timeoutMs: 60000 });
await session.load("path/to/scenario");   // { ok, value: LoadInfo } | { ok: false, code, message, stack? }
await session.frames(30);
await session.bridge("tree", { depth: 2 });
const png = await session.screenshot();         // PNG; screenshot("jpeg") for JPEG
session.lost;                       // true once the browser has gone away
await session.close();
```

`load` errors use the codes `not-found`, `no-manifest`, `load-error`, `timeout`, `launch-failed`.
`createSession` throws an `AgentError` (`code: "launch-failed"`) when the engine bundle, Playwright
or the browser is missing.

## Security

`src` is untrusted: a path, a ZIP or an `http(s)` URL (fetched by Node, capped at 512 MB). **An http(s) `src` may point at localhost or internal hosts** (no address filtering); run the tools only where that is acceptable. Child
processes get argument arrays, never a shell string, so metacharacters in a path stay literal. The
static server binds `127.0.0.1` only and refuses any other `Host` header.

## First-frame time: software GL or the GPU (DW-4.5)

Measured on 2026-12-05 for the Kepler scenario (ZIP, 1280x720 canvas, Edge, Windows 11), engine
standalone build, `scripts/measure-first-frame.mjs`, two runs each:

| Mode | Browser launch | Load to first frame (engine) | Page open to first frame (wall) |
|---|---|---|---|
| Software GL (headless, SwiftShader) | 0.4 - 0.8 s | 0.64 - 0.85 s | 2.3 - 3.2 s |
| `--gpu` (headed, real GPU) | 0.4 - 1.0 s | 0.86 s | 1.4 - 1.5 s |

Software GL is far under the ~15 s threshold, so **software rendering stays the default** and
`--gpu` is opt-in. Running frames is where the two differ: 120 frames of Kepler take about 25 s
end to end in software GL against about 6 s with `--gpu`. Prefer `--gpu` for long `--frames`, or
keep `--frames` small.

## Tests

```
npm test                    # node --test; needs Edge, Playwright and the engine bundle
WETOOLS_BROWSER=0 npm test  # skips the real-browser tests
```

The Kepler tests also need `ScenarioCreator/Scenarios/Kepler` and a ScenarioCreator that has
`build-package.mjs --dir/--out`; they skip without Kepler.
