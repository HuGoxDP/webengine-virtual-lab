# WebEngine monorepo

One repository for the whole WebEngineTS ecosystem. Each top-level folder is a project with its
own `CLAUDE.md`; its rules apply to its files.

@planning/ECOSYSTEM.md
@planning/ENGINE-GAPS.md

| Folder | Project |
|---|---|
| `WebEngineTS/` | engine + its docs |
| `virtual-lab/` | student platform (backend, frontend, nginx, db) — the production Docker stack |
| `WebEngineTSEditor/` | scenario editor (`app/` Angular) |
| `ScenarioCreator/` | scenario content + ZIP builder |
| `WebEngineTS-Benchmarks/` | benchmark harness |
| `WebEngineTS-Agent/` | AI tooling: scenario-run, webengine-mcp, wetools |
| `planning/` | plan, task cards, roadmap, changelog, gap registry |

Rules:

- Before editing a project, read **that project's** `CLAUDE.md`.
- An engine change reaches the consumers through `npm run release:local` in `WebEngineTS/`;
  the production Docker build compiles the engine from `WebEngineTS/` source.
- Plans and task cards: `planning/PLAN.md`, `planning/tasks/`.
- Build and deployment guide: `docs/BUILD.md`.
