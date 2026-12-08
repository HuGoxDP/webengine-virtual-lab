# webengine tools

Fifteen core tools, plus opt-in groups, over one live browser session, served two ways with identical names, inputs and JSON:

- `webengine-mcp` - a stdio MCP server, server id `webengine`.
- `wetools <tool> '<json>'` - the same tools as a CLI for agents without MCP.

The tools come in groups. `core` is always on; the others are named with `--caps a,b` (or `WETOOLS_CAPS=a,b`; the
flag wins):

| group | tools |
|---|---|
| `core` | `scenario_build`, `scenario_open`, `scenario_run`, `scene_tree`, `query`, `inspect`, `logs`, `screenshot`, `memory`, `visible`, `wait_frames`, `api_lookup`, `get_guide`, `batch`, `session_close` |
| `control` | `pause`, `resume`, `step`, `seed`, `input`, `click`, `record`, `replay`, `replay_to_test` |
| `test` | `scenario_test` |
| `profile` | `profile` |
| `mutate` | `mutate` (changes the live scene; the browser host opens writes only with this group) |

An unknown name stops the server (exit 2) and lists the valid groups. A tool of a group that is off answers
`not-found` naming the flag; it is also missing from the tool list.

Nothing in `core` changes a scenario. The tools build, load, run and **read**: files are edited by you, with your
own file tools. The loop is: edit scenario files, `scenario_build` (does it compile?), `scenario_open`,
`wait_frames`, then `query` / `scene_tree` / `inspect` / `logs` / `screenshot` / `memory`.

To write a scenario read first: `WebEngineTS/docs/ai/scenario-guide.md` (layout, rules, a runnable example),
`llms-full.txt` (the API) and use `api_lookup` for single symbols.

## Setup

Needs the engine bundle in `engine/` (`npm run release:local` in WebEngineTS), Playwright and Edge (see
`README.md`), and for scenario *folders* a ScenarioCreator checkout (`WETOOLS_SCENARIO_CREATOR`).
`api_lookup` reads `WebEngineTS/docs/ai/api.json` (`npm run docs:ai` writes it; `WETOOLS_API_JSON` points
elsewhere).

MCP client config (`.mcp.json` at the workspace root for Claude Code; `.mcp.example.json` is the template):

```json
{ "mcpServers": { "webengine": { "command": "node", "args": ["WebEngineTS-Agent/bin/webengine-mcp.mjs"], "env": {} } } }
```

- Claude Code: the `.mcp.json` above, or `claude --mcp-config <file>`.
- opencode: `opencode mcp add webengine -- node <path>/WebEngineTS-Agent/bin/webengine-mcp.mjs` in the project
  (writes `opencode.json`: `mcp.servers.webengine = { type: "local", command: [...], environment: {...} }`).
  opencode shows the tools to the model as `tools.webengine.<tool>(args)`.
- Codex, Gemini CLI: register a stdio server with the same command, or use `wetools`.

Server options: `--root <dir>` (repeatable), `--timeout ms` (default 60000, limit for every wait).

## Resources and prompt (MCP)

The server also publishes the AI docs, read-only, so a client does not need their paths: `resources/list` gives
`webengine://docs/scenario-guide`, `llms` (the full API), `unity-map`, `known-issues` and `tools` (this file). The engine docs
are read from the folder of `api.json` (`WETOOLS_API_JSON`, default `../WebEngineTS/docs/ai`); an unreadable file, an unknown
name or any other uri is an MCP error, never a crash. `wetools` has no resources; the `get_guide` tool returns the same text.

Six prompts (`prompts/list`, `prompts/get`) each give the tool order and the traps of one task: `write-scenario` (read the
resources, then loop `scenario_build`, `scenario_run`, `scenario_test`), `debug-invisible`, `frame-spike`, `leak-after-reload`,
`write-test` and `play-test`.

## Annotations

Every tool in `tools/list` carries MCP annotations: `title`, `readOnlyHint`, `destructiveHint`, `idempotentHint`. Read tools
(`scene_tree`, `query`, `inspect`, `logs`, `screenshot`, `memory`, `visible`, `api_lookup`, `get_guide`, `scenario_build`) are
read-only. Destructive (they replace or close the session, can overwrite a file, or change the scene): `scenario_open`, `scenario_run`, `batch`,
`record`, `replay`, `scenario_test`, `scenario_lint`, `explore` (it replaces the session and writes replay files), `screenshot_compare` (it can replace a golden), `perf_check` (it can replace a baseline), `mutate` and `session_close`.
A client can use the hints to decide what to ask the user about.

## Wrong calls

A misspelled argument name, enum value or key name is `bad-input` that names the closest valid one and prints the call shape:
`unknown argument "nmae"; did you mean "name"?. Usage: query {name?, match?, ...}`. When nothing is close only the usage line is
given. Key names (`input` events) are checked against the engine's `KeyCode` enum (read once at startup from
`engine/WebEngineTS.d.ts`; a fixed copy of the KeyboardEvent.code names is used without it): `"Spce"` is refused with `did you mean "Space"?`.
An unknown tool name gets the same treatment.

## Where `src` may point

`src` (and only `src`) names what to load: a **scenario folder** (has `scripts/`), a **`.zip`** built by
ScenarioCreator, or an **http(s) URL** of a ZIP. Paths must resolve **inside an allowed root**: `--root`
(repeatable), else `WETOOLS_ROOTS`, else the folder that holds this repo (the workspace). A relative `src`
starts at the first root. The default is the *parent folder of the checkout the server runs from*: when the Agent runs
from a git worktree (`WebEngineTS-Agent/.claude/worktrees/<name>`) that is `.../.claude/worktrees`, not the workspace, so
pass `--root <workspace>` (or set `WETOOLS_ROOTS`) to reach sibling repos such as ScenarioCreator. Anything else - `..` escapes, absolute paths elsewhere, symlinks or junctions
leading out, other URL schemes, files that are not `.zip` - is refused with `bad-input`. A path inside a root
that does not exist is `not-found`.
An http(s) URL may point at localhost and internal hosts: addresses are not filtered.

## Results and errors

Every call answers one JSON text. Success is the tool's JSON. A failure is an MCP tool error
(`isError: true`; `wetools` exits 1) whose JSON is `{"code": "...", "message": "..."}`:

| code | meaning |
|---|---|
| `no-session` | a session tool was called before `scenario_open`, after `session_close`, or after the browser was closed for 10 minutes without a call (`WETOOLS_IDLE_MS`); `scenario_open` starts again |
| `session-lost` | the browser died; call `scenario_open` to start over |
| `bad-input` | arguments failed validation, or `src` is outside the allowed roots; the message says which |
| `not-found` | no such path inside a root, no such object id, a stale ref (re-run `query` / `scene_tree`), or `api.json` missing |
| `timeout` | a load, frame wait or read exceeded its limit (`--timeout`; `n` frames get `timeout x max(1, n/60)`, at most 10x). Carries `phase` (`launch`/`load`/`first-frame`/`frames`), `framesRun`, `reason`, `hint`. `reason: "too-slow"`: the session stays open so `logs` still work. `reason: "stalled"`: the page hung for 15 s, the browser was killed, the next call answers `session-lost` |
| `launch-failed` | no browser, engine bundle, Playwright or ScenarioCreator; the message says what to install |
| `not-supported` | the engine build behind the session lacks a bridge feature (`query`, `ref`, `scenario`, `time`, `input`, `click`, `visible`, `capture2`); run `npm run release:local` in WebEngineTS. Also the engine's own refusal: `step`/`click` on a running loop, `wait_frames` on a paused one |

Unknown arguments are rejected (`bad-input`). A bug in the tools themselves shows as `internal` with a stack.
A scenario that is itself broken is **data, not an error**: see `status` in `scenario_open`/`scenario_run`.

## Tools

One session per server process: `scenario_open` and `scenario_run` replace it. Calls run one at a time.

### `scenario_build {src}`
Packs a folder (or checks a ZIP/URL) without running it. Use it to see TypeScript errors fast.
Returns `{status:"ok", kind:"folder"|"zip"|"url", bytes, entries, scripts:[...], manifest:{id,name,version,entryPoint}}`
or `{status:"build-failed", message, diagnostics:[{file, line, col, code, message}]}`: `message` holds only the compiler's
`error TS` lines (no Node stack), `file` is relative to the scenario folder, `code` looks like `TS2307`.
`scenario_open` answers the same `build-failed` shape; `scenario_run` returns `status:"error"` with `diagnostics` in the report.
A folder that did not change since the last build, open or run is not packed again (the cache lives in the server process;
its key is the file contents and the engine `.d.ts`, so an edit always repacks).

**Inputs.** Every number and boolean may be sent as a string (`"60"`, `"true"`); only a string that is entirely a number or
`true`/`false` converts, anything else (`"30x"`, `"maybe"`) is `bad-input` naming the field. A relative `src` starts at the
first allowed root (`--root`), not at the current folder.

### `scenario_open {src, gpu?}`
Loads the scenario in the live session (starts the browser on first use). `gpu: true` uses the real GPU in a
visible window (default is headless software rendering, which is slower per frame).
Returns `{status:"open", name, source, scripts, loadMs, timings}`, or
`{status:"load-failed", code:"load-error"|"no-manifest", message, stack?}` when the scenario threw while
loading (the session stays open: read `logs`). A load that never finishes is the `timeout` error. Every `scenario_open` loads into a fresh page, so state of the previous scenario (`Time.timeScale`) does not carry over.

### `scenario_run {src, gpu?, frames?, shots?, detail?, file?}`
Use when you want a one-shot check (does it load, what does it log, what does it look like); not when you will read or step the scene afterwards (`scenario_open`) or only need to know whether it compiles (`scenario_build`).
One-shot: open (`gpu` as in `scenario_open`; omitted keeps the open session's setting), run `frames` (1-1000, default 60) frames, return the report; the session stays open afterwards.
`shots` are frame indexes (0 = first frame, below `frames`, at most 8); each also comes back as an image.
Report: `{tool, version, status:"ok"|"error"|"timeout", build, timings, logs, errors, tree, memory, shots}`.
`status` is `error` if the scenario threw or logged any `error`/`exception` (see `errors`), `timeout` if it
never loaded or rendered; a timeout report also has `phase`, `framesRun`, `reason`, `hint` (see the `timeout` error). **A scenario is clean when `status` is `ok`.** `shots` lists temporary PNG paths.
`detail` is `"compact"` (default) or `"full"`. Compact keeps `stack` only on `error`/`exception` logs, folds
consecutive identical logs into one entry with `count`, keeps the last 200 logs (`logsTruncated` = how many
older ones were dropped), and cuts `tree` at 2 levels, 8 children per node and 50 roots; `path` is omitted when it equals `id` (extra roots: `treeTruncated`; a cut node has
`truncatedChildren`; read the rest with `scene_tree` / `inspect`). `full` returns everything. The report
`version` stays 1: the shape is the same, the compact fields are additive.

**Source-mapped errors.** A folder is packed with source maps, so an `error`/`exception` entry (in `errors`, `logs` and a `load-failed` answer) whose stack reaches a scenario script has `source: {file, line, col}` (`scripts/<File>.ts`, 1-based) and the script frames of its `stack` name the `.ts` file too. A ZIP or URL without `.js.map` entries is left as it is; a malformed or over 5 MB map is ignored.

### `scene_tree {depth?, limit?, cursor?, format?, file?}`
Use when you need the hierarchy itself or want to browse it level by level; not when you look for one object or component type (`query`).
Flat rows in pre-order: `{total, offset, count, nextCursor?, cursorReset?, truncated?, rows:[{id, ref, depth, name, active, components, children, truncated?, error?}]}`.
`id` is the hierarchy path (`Root/Child[2]`; `[n]` disambiguates equal names); `ref` (`n42`) is the stable address of the
object for this session. Either goes to `inspect`.
`limit` rows per page (1-1000, default 200). The cursor is a ref: pass `nextCursor` (the last ref of the page) back as `cursor`;
the tree is re-read and the next page resumes after that object, so rows added or removed elsewhere neither repeat nor skip
rows. If the cursor object was destroyed, the page restarts at the top and says `cursorReset: true`.
`depth` cuts the tree (rows at the cut have `truncated: true`). `truncated` on the result means the engine cut the answer (the `depth` cut, or its node limit).
`format: "text"` answers plain text, about a third of the JSON size: one line per object,
`- <name> [<Component>, ...] [ref=nN]` (Transform left out), two spaces of indent per level, ` (inactive)` / ` (cut)` marks,
and `#` footer lines (`# nextCursor nN`, `# cursorReset ...`). Example: `{"format":"text","depth":2}`.

### `query {name?, match?, with?, without?, active?, limit?, cursor?, fields?, format?, file?}`
Finds objects without dumping the tree. `name` matches `exact` (default), `prefix` or `contains`; `with` / `without` are component
type names the object must all have / have none of; `active` compares the object's own flag. Returns
`{count, nextCursor?, truncated?, limitCapped?, hits:[{ref, path, name, components, fields?}]}` (Transform left out of `components`).
Use when you look for objects by name, component or active flag; not when you need the whole hierarchy (`scene_tree`) or one known object (`inspect`).
`limit` is the page size, default 250 (max 2000). More hits than a page: `nextCursor` (the last ref of the page) goes back as `cursor`
with the same query for the next page; a cursor that is not a hit of this query is `bad-input`. `truncated` means the engine's own
cap of 2000 hits cut the answer. `fields` (up to 10 keys of the `inspect` result, dotted for
nesting, e.g. `world.position`, `parent`) is filled with one engine read per hit, so `limit` is capped at 50 then (`limitCapped`).
`format: "text"` gives one line per hit and a `# N hits` footer. Example: `{"with":["LineRenderer"],"format":"text"}`.

### `inspect {id}`
The object's serialized form: name, active state, transform, components and their fields, plus `ref`, `parent` (a ref or null),
`activeInHierarchy` and `world` (`position`, `rotation`, `scale`). `id` is a hierarchy path, a ref (`n42`) or `@scenario`: the
running scenario behaviour's `{class, fields}` (`truncated` when the engine cut it). Unknown id: `not-found`. A ref is only valid in the
session that issued it: after `scenario_open` / `session_close`, or once the object is destroyed, it answers `not-found` with
the advice to query again.

### `file`
`scene_tree`, `query`, `logs`, `scenario_run`, `memory`, `visible`, `profile` and `get_guide` accept `file`: the full output (`scene_tree`,
`query` and `visible`: every row, unless `limit` is given; in `format`) is written there and the answer is `{file, summary:{bytes, ...}}`.
`screenshot` takes `file` too: the image is written (`.png` for type png, `.jpg` or `.jpeg` for jpeg) and the answer is `{file, summary:{type,
mimeType, bytes, width?, height?}}` with no image content. A text file must end in `.json`,
`.txt`, `.md`, `.log` or `.csv`. Either resolves inside an allowed root (relative: from the first). `..`, UNC, other drives, URL schemes,
stream names, device names and links leading outside are `bad-input`, and the path is checked before a scenario run starts.
Missing folders are created. A file that exists is **never** replaced unless these tools wrote it earlier in this server process.

### `logs {sinceSeq?, limit?, types?, filter?, includeStack?, detail?, file?}`
`{entries:[{seq, frame, time, level, message, count?, stack?}], nextSeq, dropped, truncated?}`: console output and uncaught errors
the scenario produced (`Debug.log/warn/error`, `console.*`). Pass the last `nextSeq` as `sinceSeq` to read only
new entries. `dropped` counts entries that fell out of the ring buffer.
Compact by default: `stack` only on `error`/`exception`, identical consecutive entries folded into one with `count`.
`types` keeps only those levels (`log`, `info`, `warn`, `error`, `exception`); `filter` keeps messages containing the text
(case-insensitive); `includeStack: true` keeps every stack; `limit` keeps the last N after folding (`truncated` = how many were cut);
`detail: "full"` returns every entry as logged, stacks included. `file` saves the answer (see `file`).

### `screenshot {type?, file?, camera?, object?, width?, height?}`
The page as an image content block (`"png"` default, or `"jpeg"`) plus `{type, mimeType, bytes}`.
With `camera` (that camera's view), `object` (the frame cropped to that object; path or ref) or a size, the engine renders
a small picture fitted into `width` x `height` (each 1-2048, default 512; `bad-input` above 2048, before the browser is
touched) and the answer also has `width`, `height`. An unknown object or camera is `not-found`.
`wetools` saves it under `--out` (default `./out`) and prints the path on stderr (in `batch`, in `images`).

### `memory {file?}`
The engine memory report (objects, textures, geometry, renderer counters, texture formats).

### `visible {camera?, limit?, cursor?, format?, file?, why?}`
Objects with a renderer that a camera (default: main) sees, nearest first: `{count, nextCursor?, truncated?, hits:[{ref, path, rect:{x,y,w,h}, depth}]}`
with canvas-pixel boxes. Use when you need what a camera sees, with screen boxes to click or crop; not when you need the whole hierarchy (`scene_tree`). `limit` is the page size, 1-1000 (default 100); `nextCursor` goes back as `cursor` for the next
page (the view is read again, so a cursor whose object is no longer visible is `bad-input`); `truncated` means the engine's cap of 1000 cut it. `format: "text"` gives `- path [ref=n3] x,y wxh depth=d` per object.
Refs can go to `inspect`, `click` and `screenshot {object}`.

**`why: <path|ref>`** answers why one object is not seen, instead of the list (exclusive with `camera`, `limit`, `cursor`, `format`, `file`):
`{ref, path, checks:[{id, ok, detail}], firstFailing?, unchecked?}`. Checks run in order: `inactive-self`, `inactive-parent` (detail names the
nearest inactive ancestor's path), `zero-scale` (world scale with a 0, NaN or Infinity), `renderer-disabled` (every renderer on the object is disabled),
`layer-culled` (the object's layer is excluded by the `cullingMask` of every active, enabled camera, found by `query`), `transparent` (every material has
opacity 0; `transparent: true` with opacity above 0 is visible), then `outside-frustum`, which is inferred: all earlier
checks pass but `visible` does not list the object (it is only added when they pass). An object without a renderer passes the three render checks.
On an engine build without the bridge feature `render-state` (read once per session) `renderer-disabled`, `layer-culled` and `transparent` are listed
in `unchecked` instead; they are never guessed. An unknown path or ref is `not-found`.

### `wait_frames {n | frames, pause?, timeScale?}`
Lets `n` (1-600) engine frames pass; `frames` is an alias (the name `scenario_run` uses), exactly one of the two,
both together is `bad-input`. Returns `{waited:n}`. `timeScale` (>= 0) sets `Time.timeScale` before the wait and is echoed;
`pause: true` pauses the loop after the wait (`paused: true` in the answer), `pause: false` resumes a paused loop first.
A paused loop never advances, so a plain wait on it is `not-supported` at once instead of a timeout: use `step`, or `pause: false`. Call it after `scenario_open` (so `update` has
run) and between a change and the next read. Software rendering is slow on heavy scenes; keep `n` small.

### `get_guide {topic, file?}`
Returns an AI guide as plain text, exactly what `resources/read` returns for `webengine://docs/<topic>`, for clients without MCP resources
(and for `wetools`). `topic`: `scenario-guide`, `llms`, `unity-map`, `known-issues`, `tools`. An unreadable engine doc is `not-found`
(run `npm run docs:ai` in WebEngineTS or set `WETOOLS_API_JSON`).

### `report_gap {title, found, evidence, workaround?, file}`
Writes a markdown draft of an engine gap: the row for the Open table of `ENGINE-GAPS.md` (`| # | Gap | Found in | Found against | Detail |`) and the detail
entry (found in, evidence, what the consumer does instead). It never edits `ENGINE-GAPS.md`: you re-verify the gap against the current build, then add it.
`file` is a `.md` path inside an allowed folder (relative to the first; `bad-input` outside or for another extension; an existing file is replaced only
if these tools wrote it). "Found against" is the engine build of the open session, else marked unknown. Answers `{file}`.

### `batch {calls, stopOnError?}`
Runs up to 25 `{tool, args}` calls in order on the one session and answers `{results:[{tool, ok, result?|error?}]}`: `result` is the
tool's JSON (the plain text for `format: "text"` calls and `get_guide`), `error` its `{code, message}`. A failing call is its own row and the
rest run, unless `stopOnError` (the results then end at the failing row). A tool of a group that is off is a `not-found` row. Images
of `screenshot` rows follow the text (`images: 1` on the row; at most 8 screenshot calls). Refused as `bad-input` before anything runs: more than 25 calls, and
`batch`, `session_close`, `scenario_open`, `scenario_run`, `record`, `replay`, `perf_check` and `explore` inside a batch (`scenario_open`, `scenario_run`, `replay`, `perf_check`, `explore` and `record start` replace the session, `session_close` ends it, and `record` is refused as a whole, `stop` included). Two things are called batch. The MCP tool `batch` (and `wetools batch '<json>'`, which calls it) refuses the tools above. `wetools batch` without an argument is the stdin-lines mode below: it calls every tool directly on one shared session, so `record`, `replay`, `perf_check` and `scenario_open` all work there, in any order.

### `api_lookup {query, limit?}`
Searches the engine API reference. All words must match a symbol's name, path or summary; exact and prefix name
matches rank first. Returns `{query, total, results, note?, hint?, staleKnownIssues?}`; `limit` is 1-50 (default 10).
Each hit is `{name, kind, path, signature, summary, inheritedBy?, knownIssue?, fallback?}`; `signature` is always set
(a class or enum gives `class Name` / `enum Name`).

- A member the subclasses only inherit is listed once, on the class that declares it; `inheritedBy` is how many re-list it.
- When no symbol matches every word, symbols matching any word are returned, best first, each with `fallback: true`
  and a `note`. Example: `"UI button onClick"` gives `Button.onClick`.
- **No match at all is `results: []` plus a `hint`, not an error.**
- `knownIssue: {gap, summary, workaround}` comes from `known-issues.json` next to `api.json`
  (`{"version":1,"issues":[{"symbol":"Input.getAxis","gap":"G10","summary":"...","workaround":"..."}]}`, `symbol` as
  `Class.member` or `Class`). A missing file means none; a malformed one is ignored with one warning on stderr.
  Symbols in it that `api.json` lacks come back as `staleKnownIssues`.

## Control group (`--caps control`)

Deterministic driving: pause the loop, run exact frames, inject input, click UI. The loop is paused per session;
`scenario_open` starts running again. Each tool needs the engine feature in brackets (else `not-supported`).

### `pause {}` / `resume {}` [time]
`pause` stops the wall-clock loop, `resume` restarts it; both are idempotent and answer `{paused, frame}`.

### `seed {value}` [random]
Seeds `Random` on the open scenario (integer, positive or negative): the sequence then repeats, so two runs with the same seed and the same
input give the same values. Answers `{seed}`. Call it after `scenario_open` (which starts a fresh page and resets it) and before anything random
happens; with `pause` and `step` the run is deterministic.

### `step {n | frames, dt?}` [time]
While paused, runs `n` (0-10000) whole frames of `dt` seconds (default the fixed timestep, at most the engine's maximum delta;
`bad-input` outside), rendering each. Answers `{frame, ran, error?}`: a frame that threw ends the batch and is reported in `error`
`{frame, message, stack?}`, not as a tool error. On a running loop: `not-supported` (call `pause` first).

### `input {events}` [input]
Queues 1-1000 events applied at the start of the next frame, also under `pause` + `step`; answers `{queued}`. Events:
`{type:"keydown"|"keyup", key}` (a `KeyCode` value: `"Space"`, `"KeyW"`), `{type:"pointermove"|"pointerdown"|"pointerup", x, y, button?}`
(canvas pixels, button 0-2), `{type:"wheel", dy}` (notches, up positive). One bad event refuses the whole batch (`bad-input`).
A button that was clicked stays selected, so a later Space also submits it.

### `click {id}` [click]
Clicks a UI element by path or ref through the real event system: pointer to its centre, down, one frame, up, one frame. Needs a paused loop
(`not-supported` otherwise). Answers `{clicked, reason?, at}`; a refusal (`reason`: `inactive`, `not-interactable`, `covered`, `not-ui`) is data
with `clicked: false`. A path or ref that names no object is not a refusal but a `not-found` error (inside `replay` it is a divergence with `actual: "not-found"`). Example: pause, `click {"id":"HUD/Panel/Grow Button"}`, `step {"n":1}`, then `inspect` the label.

### `record {action, src?, file?, seed?, checkpointEvery?, paths?}` [time]
Records a play session so it can be replayed exactly. **`start` replaces the open session**: it reopens `src` (default: the open session's
source) fresh, with `Random` seeded (`seed`, default 1) *before* the scenario loads and the loop paused at frame 0 (no wall-clock frame ever
runs), the same state `replay` starts from, so Awake/Start randomness and frame timing cannot differ. It snapshots the pose of every renderer
object at frame 0 (at most 300). Answers `{recording, scenario, seed, dt, checkpointEvery, frame, file, tracking, objects?, warnings?}`.
While recording, `input`, `step` and `click` run as usual and are logged with the frame index `f` they started at; every `checkpointEvery`
frames (default 30) and at `stop`, the world pose (`position`, `rotation` quaternion, `scale`) of up to 20 paths is stored: the given `paths`
(hierarchy paths, not refs), or the renderer objects that moved, appeared or were switched on or off (`activeSelf`) since frame 0 (once tracked, an object stays tracked). Each row also stores `active`. When the scenario changes state without moving anything that has a renderer (a counter's text, a panel, a component field), pass `paths` naming the objects that matter: a recording with 0 checkpoints checks nothing, so `stop` answers a `warning` saying so. A `click` by
ref is stored by path. `resume`, `wait_frames` with `pause: false`, `seed` and `mutate` are `not-supported` while recording: the loop must stay
paused and the scene unchanged. `stop {file?}` writes the JSON (`file` defaults to the one given at `start`, else `recording.json`; inside an
allowed folder, never over a file these tools did not write) and answers `{file, scenario, seed, frames, events, checkpoints, warnings?}`; with no
recording in progress it is `bad-input` (a `scenario_open`, `scenario_run` or `session_close` ends a recording). Refused inside the `batch` tool; run it through `wetools batch` (stdin lines), where start, the actions and stop share one session:

```
printf '%s\n' '{"tool":"record","args":{"action":"start","src":"Scenarios/Clicker","file":"run1.json","paths":["Sphere"]}}' \
              '{"tool":"click","args":{"id":"HUD/Panel/Grow Button"}}' \
              '{"tool":"step","args":{"n":40}}' \
              '{"tool":"record","args":{"action":"stop"}}' | wetools batch --caps control --root ../ScenarioCreator
```
Not covered: `Math.random`, wall-clock time, real (human) DOM input. The file:

```
{"version":1, "scenario":"Clicker", "src":"...", "build":{"version","builtAt"}, "seed":1, "dt":0.0166, "checkpointEvery":30,
 "events":[{"f":0,"call":"input","args":{"events":[...]}}, {"f":0,"call":"step","args":{"n":40}}, {"f":40,"call":"click","args":{"id":"HUD/..."}}],
 "checkpoints":[{"f":30,"path":"Sphere","position":[x,y,z],"rotation":[x,y,z,w],"scale":[x,y,z],"active":true}]}
```
`dt` is the default step; a `step` with its own `dt` carries it in its args. `active` is optional (files written before it still read; version stays 1).
A file written by `explore` has no checkpoints and an optional top-level `expect: {kind, message}`: the finding it reproduces.

### `replay {src, file}` [time]
Reopens `src` with the recording's seed, paused at frame 0 (replaces the open session), applies each event at its frame under `step` and
compares every checkpoint **exactly**. Answers `{status:"pass", frames, checkpoints}` or `{status:"diverged", frames, firstDivergence:{f, path,
field, expected, actual}}` where `field` is `position.x`, `rotation.w`, `scale.y`, `active` (switched on or off differently), `exists` (the object is missing, or new) or `click` (the
click was refused). A file with `expect` (saved by `explore`) also answers `reproduced: true|false`: the same finding kind and message was seen while replaying
(the replay stops there; `spike` is never reproduced, with a warning). `warnings` names an engine build or fixed timestep that differs from the recording's. `bad-input`: a file of another scenario
(both names are in the message), another schema version, a file that is not a recording, or outside the allowed folders. Refused inside a `batch`.
A recording lives as long as the build that made it: a different engine build can legitimately diverge.

### `capture_frames {every, count, dir}` [time, capture2]
Numbered pictures of the paused scene: `count` times (1-300, `bad-input` above) it steps `every` frames (1-600) and writes the whole
frame to `<dir>/frame-0001.png`, `frame-0002.png` and so on, so the frame counter advances by `every` x `count`. `dir` is inside an
allowed folder (relative to the first; `bad-input` outside, with `..` or when a `frame-NNNN.png` is already there, checked before any
frame runs). The loop must be paused (`not-supported` otherwise) and no recording may be running. Answers
`{dir, files, frame, ffmpeg, error?}`: `ffmpeg` is a command line that joins the frames into `frames.mp4` (60 / `every` frames a second);
it is only printed, never run. A frame that throws ends the run early: `files` counts what was written and `error` says why.

### `replay_to_test {src, file, name}` [time]
Writes `<src>/tests/<name>.ts` from a recording; needs no browser. `src` must be a scenario folder (`bad-input` for a ZIP or URL), `name` 1-64 letters,
digits, `-` or `_` (`bad-input` for path separators), a recording of another scenario or an existing file is `bad-input`. Events become
`t.press(key, hold)`, `t.frames(n)` and `t.click(path)`, every checkpoint a `toBeCloseTo` check of the object's pose, after `Random.seed(seed)`.
`not-supported`, with the reason: a `step` with a `dt` other than the default (a test steps at the fixed timestep), pointer or wheel input, a key
held while other input happens or never released. Answers `{file, frames, hint?}`. The test expects a freshly opened scenario: run it alone
(`scenario_test {names:[name]}`); a keypress costs one frame more in a test (`press` releases on the next frame) than in the recording, so
scenarios whose state depends on frame timing can differ.

Bridge failure codes become tool codes: `bad-args` and `capped` are `bad-input`; `not-supported`, `not-found` stay; `no-app` and `no-frame`
are `no-session`.

## Test group (`--caps test`)

### `scenario_test {src, name?, names?, include?, maxFrames?, format?}` [test]
Runs the scenario's own tests: `tests/*.ts` files next to `scripts/` that call `ScenarioTest.define(name, async t => ...)`
(`t.frames`, `t.press`, `t.click`, `t.find`, `t.expect(...).toBe | toBeCloseTo | toBeTruthy`; see
`WebEngineTS/docs/ai/scenario-guide.md`, "Tests for a scenario"). A folder is packed with its `tests/`
(`build-package.mjs --with-tests --source-maps`); a ZIP or URL runs the tests it carries. The scenario is opened (replacing any open
session, `scenario_open` rules for load failures), then each test, or only `name`, runs in order on the paused loop; the loop's
earlier state is restored. All tests share one loaded scenario, so a test sees what earlier ones left: write them order-independent.

```
{ "status": "pass" | "fail", "passed": 2, "failed": 1,
  "tests": [ { "name": "...", "status": "pass" | "fail" | "error" | "timeout", "frames": 3, "ms": 4.2,
               "failure": { "message": "expected 2 to be 3", "expected": 3, "actual": 2,
                            "source": { "file": "tests/Wrong.ts", "line": 7, "col": 21 } } } ] }
```

- `fail` is a missed expectation, `error` a throw, `timeout` more than `maxFrames` frames (default 3600, at most 10000) or 30 s. A
  timeout ends that test only: the next one runs and the session stays usable.
- `failure.source` is the `tests/<File>.ts` line of the failed expectation (the first stack frame that maps back through the
  source map); `expected` / `actual` longer than 500 characters are cut. The stack is not returned.
- `format: "text"` gives one line per test: `fail    name (1 frames, 0.5 ms) tests/Wrong.ts:7:21 - message; expected 3, got 2`.
- No `tests/`: `{status:"pass", passed:0, failed:0, tests:[], hint}`. A test file that does not compile: `{status:"build-failed",
  message, diagnostics}` with `tests/<File>.ts` locations; `scenario_open` and `scenario_build` never pack `tests/`, so they are unaffected.
- `names` runs only those tests (in scenario order); `name` and `names` together are `bad-input`. `include: "failing"` lists only the tests
  that did not pass; `passed` / `failed` still count the whole run.
- A `name` that is not a test: `not-found` listing the tests. A ScenarioCreator without `--with-tests`: `launch-failed`.

### `explore {src, seed?, frames?, actions?, out?, spikeFactor?}` [time, input]
Plays a scenario at random to find bugs. It reopens `src` seeded (`seed`, default 1) and paused, like `record start` (replaces the open session), and runs
`frames` frames (1-20000, default 600; `bad-input` outside) in chunks of 10. Each chunk starts with one random action chosen by a PRNG seeded from `seed`:
a key from the engine's KeyCode list that the scenario's scripts mention (`key`, held 1-3 frames), a click on a button, toggle, dropdown or slider found by
`query` (`click`), or a pointer move (`pointer`); `actions` picks the kinds (default all). A scenario with no UI and no key references still runs
(pointer moves and steps). After each chunk it checks: new bridge log entries of level `exception` or `error` (an `error` entry saying a callback threw is an
`exception`, any other is a `console-error`) and uncaught page errors; a world position that is NaN (`nan`) or beyond 1e6 (`runaway`); live-lint findings of severity `error`
(`lint`, scanned every third chunk and at frame 0 and the end, at most 200 objects); and, only with `spikeFactor` (1.1-1000), a chunk's frame time above that many
times the median (`spike`; wall-clock noisy, chunks under 5 ms never count). The first finding ends the run and is written as a replay file
`<out>/explore-<seed>-<kind>-f<frame>-<id>.json` (`out` default `explore`, inside an allowed folder; never over a file these tools did not write; checked before the run).
A finding on frame 0 gives a replay with no events. Answers `{runs:1, frames, findings:[{kind, frame, message, path?, replay}]}` (`findings` empty when the run is clean);
`message` is the first line only. A scenario that fails to load answers `status: load-failed` or `build-failed` like `scenario_open`. The same seed and options give the same run.
Not covered: several runs in one call, shrinking a failing input. Replay files that hold pointer moves cannot become tests: `replay_to_test` refuses pointer input.
Refused inside a `batch`. `wetools` exits 1 when it finds something or fails to load.

### `screenshot_compare {name, camera?, object?, threshold?, maxDiffPercent?, update?}` [capture2]
Use when a change must not alter how the scene looks; not when you only want to see the frame (`screenshot`).
Gates the open scene against `<scenario folder>/tests/__golden__/<name>.png`; `name` is letters, digits, `-` and `_` (path
separators are `bad-input`). The folder is the one `scenario_open` loaded: a ZIP or URL source is `bad-input`. The frame (the whole
canvas, or `camera`'s view, or the crop of `object`, at most 2048 px a side) is compared in the page, pixel by pixel, with a YIQ colour
distance as pixelmatch does: a pixel differs above `threshold` (0-1, default 0.1) unless it is anti-aliasing. The check passes while
`diffPercent` is at most `maxDiffPercent` (default 0.1). Pause and step first, so the frame is the same on every run.
- `update: true` writes the golden and a sidecar `<name>.json` `{build, renderer, size}` (`renderer` is `software` or `gpu`) and answers `{status:"pass", updated:true, golden, ...}`.
- Without it: `{status, diffPixels, diffPercent, width, height, files?:{actual, diff}, note?}`. A failure writes `<name>.actual.png` and `<name>.diff.png` (red = changed, yellow = anti-aliasing) beside the golden. A pass removes stale ones.
- No golden is `not-found` (the message says to call it with `update`). A golden of another size fails with both sizes in `note` and no diff PNG.
- `note` also says when the golden came from another engine build or another renderer, and when the first capture was all black (it is taken once more).

### `scenario_lint {src, baseline?, live?, frames?}` [test]
Finds problems in a scenario before it ships: `{findings:[{rule, severity: "error"|"warn", file?, path?, message, fix}], suppressed, live?}`.
`src` is a folder or ZIP (a folder is read as files, no compiler needed). A folder's `scenario.meta.json` or a ZIP's `manifest.json` is checked.

| Rule | Severity | Fires when |
|---|---|---|
| `meta-type` | error | a known field has the wrong type (`graded: "yes"`), or the file is not a JSON object |
| `meta-unknown-key` | warn | a key is not a known field (keys starting with `_` are comments) |
| `entry-missing` | error | `entryScene` names a file that is not in `assets/` |
| `tests-missing` | warn | a script uses `ScenarioTest` but there is no `tests/` file |
| `script-unused` | warn | a script is not reachable from the entry script through relative imports |
| `asset-missing` | error | a manifest asset is not in the ZIP (ZIP only: a folder has no manifest) |
| `not-found` | error | a ZIP has no `manifest.json` |
| `dup-sibling` | warn | live: two siblings share a name (`path` is the second) |
| `bad-scale` | error | live: a local scale with NaN, Infinity or 0 |
| `no-camera` / `no-light` | error / warn | live: no `Camera` / no `*Light` in the scene |
| `missing-component` | error | live: a component whose script is not registered |
| `texture-budget` | warn | live: estimated texture memory over 256 MB (env `WETOOLS_LINT_TEXTURE_MB`) |
| `drawcall-budget` | warn | live: more than 1500 draw calls (env `WETOOLS_LINT_DRAWCALLS`) |

- `live: true` opens the scenario (replacing the open session), runs `frames` frames (1-600, default 5) and checks the scene; `live` in the
  answer is `{status:"checked", scanned, truncated?}`, or `{status:"load-failed" | "build-failed", code, message}` with the static findings kept.
  At most 2000 objects are scanned for scale.
- `baseline` is a JSON file inside an allowed folder: a list of `{rule, file?, path?}`. A finding is suppressed when the rule matches and every
  given `file` / `path` is equal; `suppressed` counts them. A file outside the roots or not a list is `bad-input`, a missing one `not-found`.

## Profile group (`--caps profile`)

### `perf_check {src, frames?, baseline?, update?, tolerancePercent?, floorMs?}` [profile]
Use when a change must not make a scenario heavier or slower; not when you want the numbers of the running scene (`profile`, `memory`).
Opens the scenario folder `src` (replacing the open session; a ZIP or URL is `bad-input`), runs 5 warm-up frames, measures `frames`
(1-600, default the baseline's, else 300) with the bridge `profile` and `memory`, and compares with `tests/perf.baseline.json`
(`baseline` names another `.json` inside the folder). The baseline is `{build, frames, meanMs, p95Ms, drawCalls, triangles, textures, vramMb}`
(`textures` is `renderer.textures`, `vramMb` the estimated texture VRAM in MB). `drawCalls`, `triangles` and `textures` must match
exactly, `vramMb` within 1 %, `meanMs` and `p95Ms` pass when they rose by at most `tolerancePercent` (default 25) **or** by at most `floorMs` (default 2 ms; a faster run passes). The floor is the noise floor of a small scene: a sub-millisecond baseline would otherwise fail on any scheduler hiccup, and software rendering swings p95 by milliseconds. Pass `floorMs: 0` for a strict percent gate. A call takes 10-60 s (browser start plus the frames), so give a shell step more than 120 s.
Answers `{status:"pass"|"fail", metrics:[{name, baseline, actual, ok}], failed?:[name], note?}`; `note` says when the baseline came from
another engine build or measured another frame count. `update: true` writes the baseline from this run and answers `{status:"pass", updated:true, file, metrics}`.
No baseline is `not-found`. Times belong to the machine that measured them: record the baseline where the check runs.

### `profile {frames, file?}` [profile]
Use when frames are slow or uneven and you need numbers; not when you need memory counters (`memory`) or one field (`inspect`).
Measures the open scenario for `frames` frames (1-600) and answers a few hundred bytes (Kepler, 60 frames: under 4 KB, pinned by a test):
`{frames, frameMs:{mean,p95}, phases:{fixedUpdate,update,lateUpdate,render}, top:[{name,ms,calls}], drawCalls, triangles, heapMb}`.
Milliseconds are means per frame (`phases`) or totals over the run (`top`: the costliest script callbacks, as `Class.update`, and
`Profiler.sample` regions). The loop is paused for the run and put back as found. `no-session` before `scenario_open`.

## Mutate group (`--caps mutate`)

Changes the live scene. **Off by default**: without the group the tool is missing from the list and a call answers `not-found`
naming `--caps mutate`, and the browser host never opens writes (the engine refuses `set` and the others with `locked`). Each call
needs the bridge feature `write`.

### `mutate {op, ...}` [write]
| `op` | fields | does | answers |
|---|---|---|---|
| `set` | `path`, `value` | writes one field; `path` is `<object path or ref>/<Component>.<field>[.sub]`, `value` the serialized form | `{diff:{path,before,after}}` |
| `call` | `id`, `component`, `method`, `args?` | calls a public method declared on a script of the scenario (not an engine component, not `_`-prefixed) | `{returned}` |
| `add` | `id`, `type` | adds a registered component | `{diff:{path,before:null,after}}` |
| `remove` | `id`, `type` | removes the first (or `Type[k]`) component of that type | `{diff:{path,before,after:null}}` |

`before` is the field as serialized, so writing it back undoes a `set`. Fields an op does not use, or a missing one, are
`bad-input` before any browser work; an unknown object, component or field is `not-found`. Example, on Kepler: `{"op":"set",
"path":"UI Canvas/Slider <speed slider>/Slider.value","value":0.9}`, then `inspect {"id":"@scenario"}` shows `_speedFactor: 0.9`
(the slider's handler ran). A ref in `id` or `path` must come from this session's `scene_tree`, `query` or `visible`.

### `session_close {}`
Closes the browser and frees its files. Returns `{closed:true}` (`false` after a lost session);
`no-session` when nothing is open.

## `wetools`

```
wetools <tool> ['<json arguments>' | -] [--root dir]... [--timeout ms] [--out dir]
wetools batch [options]      one {"tool","args"} JSON object per stdin line, one JSON line out per request
wetools --list
wetools doctor [--engine-dir dir] [--no-launch]
```

Prints exactly the JSON the MCP tool returns. Exit 0 on success, 1 on a tool error or when `scenario_run`/`scenario_open`/`scenario_build` answer a status other than
`ok`/`open` (`error`, `timeout`, `load-failed`, `build-failed`), or when a gate fails: `replay` `diverged`, `perf_check`, `screenshot_compare` or `scenario_test` with a status other than `pass` (`fail`, `build-failed`, `load-failed`), `scenario_lint` with an `error`-severity finding (warnings exit 0). 2 on a usage error. A CI step can rely on the exit code. `batch` stops after the first failing call and exits 1;
`--keep-going` runs every line. A `batch` row's `result` is the parsed JSON, or the plain string for a `format: "text"` call (what `wetools <tool>` prints).
**Each `wetools <tool>` call is its own process**, so there is no session between two calls: `scene_tree`
after a separate `scenario_open` answers `no-session`. Every stateful sequence needs one `batch` call: `record` start, actions, stop; `screenshot_compare` after `scenario_open` + `pause` + `step`; `click` after `pause`. Use `wetools batch`, which keeps one session for all its lines:

```
printf '%s\n' '{"tool":"scenario_open","args":{"src":"Scenarios/Kepler"}}' \
              '{"tool":"scene_tree","args":{"limit":5}}' \
              '{"tool":"session_close","args":{}}' | wetools batch --root ../ScenarioCreator
```

A scenario folder outside the Agent repo: `scenario_open` and `scenario_test` take it as `src`, and `--root` must
cover it. A relative `src` starts at the first `--root` (default: the folder that holds this repo), not at the current folder.

```
node bin/wetools.mjs --caps test scenario_test '{"src":"my/scenario"}' --root ..
node bin/wetools.mjs scenario_open '{"src":"my/scenario"}' --root ..
```

(With `--root ..`, `my/scenario` is `../my/scenario`. `--caps test` turns on `scenario_test`.)

Each output line is `{"tool", "isError", "result", "images"?}`. `scenario_build`, `scenario_run` and
`api_lookup` do not need a session and work as single calls.

### wetools doctor

Checks what a run needs and prints one line per check, with a `fix:` line under each failure:
the engine bundle in `engine/` (its `BuildInfo` version and build time), the declaration file, where Playwright
was found, a quick start and close of the browser (Edge, bundled Chromium or `WETOOLS_BROWSER_PATH`),
the ScenarioCreator (`WETOOLS_SCENARIO_CREATOR` or the sibling folder) and whether its `build-package` supports
`--with-tests`, and `api.json` (`WETOOLS_API_JSON` or the sibling WebEngineTS). Exit 1 when the engine
bundle, Playwright or the browser is missing, otherwise 0; a missing ScenarioCreator, `--with-tests` or `api.json` is a
`warn` (ZIPs still run). `--engine-dir` looks for the bundle elsewhere; `--no-launch` skips the browser start (offline or CI).
With no browser the fix line names the three remedies: install Edge, `npx playwright install chromium` in
`virtual-lab/e2e`, or set `WETOOLS_BROWSER_PATH`.

## The P3 workflow

`scenario_lint` (static, then `live: true`) before a run; `scenario_open` and `scenario_run` to see it work;
`record` / `replay` while playing, `replay_to_test` to turn a good run into a test; `screenshot_compare` and
`perf_check` to gate how it looks and how fast it is (under `wetools`, record and screenshot_compare sequences go in one `wetools batch`); `scenario_test` last, with `include: "failing"` while fixing.
When a step cannot start at all, run `wetools doctor` first.

## Reading the evidence

- Scenario does not appear or `status` is not `ok`: read `errors` (scenario_run) or `logs`, then fix the file
  at the `stack` location; the TypeScript compiler's complaints come from `scenario_build`.
- Blank or black screenshot: no `Camera` tagged `MainCamera`, or nothing in front of it; check `scene_tree`
  for the object and `inspect` it for `active` and its components.
- A behavior over time: `wait_frames`, then `inspect` again and compare.
