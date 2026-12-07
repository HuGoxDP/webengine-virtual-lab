# webengine tools

Twelve tools over one live browser session, served two ways with identical names, inputs and JSON:

- `webengine-mcp` - a stdio MCP server, server id `webengine`.
- `wetools <tool> '<json>'` - the same tools as a CLI for agents without MCP.

Nothing here changes a scenario. The tools build, load, run and **read**: files are edited by you, with your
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

## Where `src` may point

`src` (and only `src`) names what to load: a **scenario folder** (has `scripts/`), a **`.zip`** built by
ScenarioCreator, or an **http(s) URL** of a ZIP. Paths must resolve **inside an allowed root**: `--root`
(repeatable), else `WETOOLS_ROOTS`, else the folder that holds this repo (the workspace). A relative `src`
starts at the first root. Anything else - `..` escapes, absolute paths elsewhere, symlinks or junctions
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
| `not-supported` | the engine build behind the session lacks a bridge feature (`query`, `ref`, `scenario`); run `npm run release:local` in WebEngineTS |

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

### `scenario_run {src, gpu?, frames?, shots?, detail?}`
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

### `query {name?, match?, with?, without?, active?, limit?, fields?, format?, file?}`
Finds objects without dumping the tree. `name` matches `exact` (default), `prefix` or `contains`; `with` / `without` are component
type names the object must all have / have none of; `active` compares the object's own flag. Returns
`{count, truncated?, limitCapped?, hits:[{ref, path, name, components, fields?}]}` (Transform left out of `components`).
`limit` defaults to 250 (max 2000); `truncated` means more exist. `fields` (up to 10 keys of the `inspect` result, dotted for
nesting, e.g. `world.position`, `parent`) is filled with one engine read per hit, so `limit` is capped at 50 then (`limitCapped`).
`format: "text"` gives one line per hit and a `# N hits` footer. Example: `{"with":["LineRenderer"],"format":"text"}`.

### `inspect {id}`
The object's serialized form: name, active state, transform, components and their fields, plus `ref`, `parent` (a ref or null),
`activeInHierarchy` and `world` (`position`, `rotation`, `scale`). `id` is a hierarchy path, a ref (`n42`) or `@scenario`: the
running scenario behaviour's `{class, fields}` (`truncated` when the engine cut it). Unknown id: `not-found`. A ref is only valid in the
session that issued it: after `scenario_open` / `session_close`, or once the object is destroyed, it answers `not-found` with
the advice to query again.

### `file`
`scene_tree`, `query`, `logs` and `scenario_run` accept `file`: the full output (`scene_tree` and `query`: every row, unless
`limit` is given; in `format`) is written there and the answer is `{file, summary:{bytes, ...}}`. The file must end in `.json`,
`.txt`, `.md`, `.log` or `.csv` and resolve inside an allowed root (relative: from the first). `..`, UNC, other drives, URL schemes,
stream names, device names and links leading outside are `bad-input`, and the path is checked before a scenario run starts.
Missing folders are created. A file that exists is **never** replaced unless these tools wrote it earlier in this server process.

### `logs {sinceSeq?, limit?, types?, filter?, includeStack?, detail?}`
`{entries:[{seq, frame, time, level, message, count?, stack?}], nextSeq, dropped, truncated?}`: console output and uncaught errors
the scenario produced (`Debug.log/warn/error`, `console.*`). Pass the last `nextSeq` as `sinceSeq` to read only
new entries. `dropped` counts entries that fell out of the ring buffer.
Compact by default: `stack` only on `error`/`exception`, identical consecutive entries folded into one with `count`.
`types` keeps only those levels (`log`, `info`, `warn`, `error`, `exception`); `filter` keeps messages containing the text
(case-insensitive); `includeStack: true` keeps every stack; `limit` keeps the last N after folding (`truncated` = how many were cut);
`detail: "full"` returns every entry as logged, stacks included. `file` saves the answer (see `file`).

### `screenshot {type?}`
The page as an image content block (`"png"` default, or `"jpeg"`) plus `{type, mimeType, bytes}`.
`wetools` saves it under `--out` (default `./out`) and prints the path on stderr (in `batch`, in `images`).

### `memory {}`
The engine memory report (objects, textures, geometry, renderer counters, texture formats).

### `wait_frames {n | frames}`
Lets `n` (1-600) engine frames pass; `frames` is an alias (the name `scenario_run` uses), exactly one of the two,
both together is `bad-input`. Returns `{waited:n}`. Call it after `scenario_open` (so `update` has
run) and between a change and the next read. Software rendering is slow on heavy scenes; keep `n` small.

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

### `session_close {}`
Closes the browser and frees its files. Returns `{closed:true}` (`false` after a lost session);
`no-session` when nothing is open.

## `wetools`

```
wetools <tool> ['<json arguments>' | -] [--root dir]... [--timeout ms] [--out dir]
wetools batch [options]      one {"tool","args"} JSON object per stdin line, one JSON line out per request
wetools --list
```

Prints exactly the JSON the MCP tool returns. Exit 0 on success, 1 on a tool error or when `scenario_run`/`scenario_open`/`scenario_build` answer a status other than
`ok`/`open` (`error`, `timeout`, `load-failed`, `build-failed`), 2 on a usage error. `batch` stops after the first failing call and exits 1;
`--keep-going` runs every line. A `batch` row's `result` is the parsed JSON, or the plain string for a `format: "text"` call (what `wetools <tool>` prints).
**Each `wetools <tool>` call is its own process**, so there is no session between two calls: `scene_tree`
after a separate `scenario_open` answers `no-session`. Use `batch`, which keeps one session for all its lines:

```
printf '%s\n' '{"tool":"scenario_open","args":{"src":"Scenarios/Kepler"}}' \
              '{"tool":"scene_tree","args":{"limit":5}}' \
              '{"tool":"session_close","args":{}}' | wetools batch --root ../ScenarioCreator
```

Each output line is `{"tool", "isError", "result", "images"?}`. `scenario_build`, `scenario_run` and
`api_lookup` do not need a session and work as single calls.

## Reading the evidence

- Scenario does not appear or `status` is not `ok`: read `errors` (scenario_run) or `logs`, then fix the file
  at the `stack` location; the TypeScript compiler's complaints come from `scenario_build`.
- Blank or black screenshot: no `Camera` tagged `MainCamera`, or nothing in front of it; check `scene_tree`
  for the object and `inspect` it for `active` and its components.
- A behavior over time: `wait_frames`, then `inspect` again and compare.
