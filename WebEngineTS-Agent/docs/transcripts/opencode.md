# opencode (headless) using webengine through a project-local config

Command (paths shortened), run in a scratch folder whose `opencode.json` was written by `opencode mcp add`
(the global opencode config and the swarm's service were not touched; `--standalone` starts a private server):

```
opencode mcp add --env WETOOLS_SCENARIO_CREATOR=<feature worktree> --env WETOOLS_API_JSON=<api.json> webengine -- node <workspace>/WebEngineTS-Agent/bin/webengine-mcp.mjs
opencode run --standalone --auto --format json "<prompt: open Kepler, scene_tree limit 5, screenshot, session_close>"
```

opencode.json it wrote (`mcp.servers.webengine`, `type: "local"`, `command` array, `environment`).
opencode exposes MCP tools to the model inside one `execute` tool as `tools.webengine.<tool>(args)`.

**assistant:** I'll call these sequentially since each depends on the previous.

**tool call** `execute`

```js
const a = await tools.webengine.scenario_open({ src: "ScenarioCreator/.claude/worktrees/ai-tooling-foundation/Scenarios/Kepler" });
return a;
```

**tool result:**

```json
{"status":"open","name":"Орбітальна механіка","source":"folder","scripts":7,"loadMs":1373,"timings":{"launchMs":2730,"loadMs":1378,"firstFrameMs":1404}}
```

**tool call** `execute`

```js
const t = await tools.webengine.scene_tree({ limit: 5 });
return t;
```

**tool result:**

```json
{"total":317,"offset":0,"count":5,"nextCursor":"5","rows":[{"id":"Main Camera","depth":0,"name":"Main Camera","active":true,"components":["Camera"],"children":0},{"id":"Ambient","depth":0,"name":"Ambient","active":true,"components":["AmbientLight"],"children":0},{"id":"Starfield","depth":0,"name":"Starfield","active":true,"components":["MeshFilter","MeshRenderer"],"children":0},{"id":"Star","depth":0,"name":"Star","active":true,"components":["MeshFilter","MeshRenderer"],"children":0},{"id":"Star light","depth":0,"name":"Star light","active":true,"components":["PointLight"],"children":0}]}
```

**tool call** `execute`

```js
const s = await tools.webengine.screenshot({});
return s;
```

**tool result:**

```json
{"type":"png","mimeType":"image/png","bytes":73971}
```

**tool call** `execute`

```js
const c = await tools.webengine.session_close({});
return c;
```

**tool result:**

```json
{"closed":true}
```

**assistant:** First rows of the tree: Main Camera, Ambient, Starfield, Star, Star light.
Screenshot size: 73971 bytes.

