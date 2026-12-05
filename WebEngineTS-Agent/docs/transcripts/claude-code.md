# Claude Code (headless) using webengine through an MCP config

Command (paths shortened):

```
claude -p "<prompt: open Kepler, scene_tree limit 5, screenshot, session_close>" --mcp-config <mcp.json> --strict-mcp-config --allowedTools "mcp__webengine__*"
# <mcp.json> = the workspace .mcp.json with WETOOLS_SCENARIO_CREATOR and WETOOLS_API_JSON added to env (this checkout runs on the feature worktrees)
```

MCP servers at start: webengine: connected

**tool call** `ToolSearch` {"query":"select:mcp__webengine__scenario_open,mcp__webengine__scene_tree,mcp__webengine__screenshot,mcp__webengine__session_close"}

**tool result:** (tool schemas loaded)

**tool result:** (tool schemas loaded)

**tool result:** (tool schemas loaded)

**tool result:** (tool schemas loaded)

**tool call** `mcp__webengine__scenario_open` {"src":"ScenarioCreator/.claude/worktrees/ai-tooling-foundation/Scenarios/Kepler"}

**tool result:**

```json
{
  "status": "open",
  "name": "Орбітальна механіка",
  "source": "folder",
  "scripts": 7,
  "loadMs": 1138,
  "timings": {
    "launchMs": 2939,
    "loadMs": 1143,
    "firstFrameMs": 1171
  }
}
```

**tool call** `mcp__webengine__scene_tree` {"limit":5}

**tool result:**

```json
{
  "total": 317,
  "offset": 0,
  "count": 5,
  "nextCursor": "5",
  "rows": [
    {
      "id": "Main Camera",
      "depth": 0,
      "name": "Main Camera",
      "active": true,
      "components": [
        "Camera"
      ],
      "children": 0
    },
    {
      "id": "Ambient",
      "depth": 0,
      "name": "Ambient",
      "active": true,
      "components": [
        "AmbientLight"
      ],
      "children": 0
    },
    {
      "id": "Starfield",
      "depth": 0,
      "name": "Starfield",
      "active": true,
      "components": [
        "MeshFilter",
        "MeshRenderer"
      ],
      "children": 0
    },
    {
      "id": "Star",
      "depth": 0,
      "name": "Star",
      "active": true,
      "components": [
        "MeshFilter",
        "MeshRenderer"
      ],
      "children": 0
    },
    {
      "id": "Star light",
      "depth": 0,
      "name": "Star light",
      "active": true,
      "components": [
        "PointLight"
      ],
      "children": 0
    }
  ]
}
```

**tool call** `mcp__webengine__screenshot` {}

**tool result:**

```json
{
  "type": "png",
  "mimeType": "image/png",
  "bytes": 73928
}
```

**tool result (image):** image/png, 73929 bytes

**tool result:**

```json
[Image: screenshot]
```

**tool call** `mcp__webengine__session_close` {}

**tool result:**

```json
{
  "closed": true
}
```

**assistant:** First tree rows (5 of 317): Main Camera, Ambient, Starfield, Star, Star light
Screenshot size: 73,928 bytes (PNG)

**final answer:** First tree rows (5 of 317): Main Camera, Ambient, Starfield, Star, Star light
Screenshot size: 73,928 bytes (PNG)
