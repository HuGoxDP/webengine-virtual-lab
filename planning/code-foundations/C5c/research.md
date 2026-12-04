# Research: C5c — pure modules for Play: Game view geometry and the play package

**One line:** the two parts of stage 13 that are the same in every branch of the spike, written as modules plain `node` can test.
**Date:** 2026-11-30. **Status:** confirmed. **Base read:** WebEngineTSEditor `14e00ec`, WebEngineTS `db8aa0f`, ScenarioCreator `build-package.mjs:355-380`.

## Facts
1. Node 24 imports a `.ts` with erasable syntax from an `.mjs` test (C4r17 fact 20): no enum, no parameter property, no Angular or engine import.
2. The loader accepts a ZIP with `manifest.json`, `scripts/**/*.js`, `assets/**`. Required manifest fields: `manifestVersion`, `id`, `name`, `version`, `entryPoint`
   (`Scenario._validateManifest`); `entryPoint` is relative to `scripts/`; `assets` is optional (`ScenarioTypes.ts`).
3. The editor has no ZIP library of its own (jszip is inside the engine bundle, not exported). A **stored** ZIP needs a CRC-32 and three record types.
4. A project's identity is `scenario.meta.json` (`services/project-templates.ts` `metaJson`); a hand-edited one can hold anything.
5. Module proxies: C5 research, fact 11. A name that is not an identifier cannot be re-exported; `default` is re-exported apart.

## Decisions
- **D1** An own stored-ZIP writer (~90 lines). Rejected: a new npm dependency; an engine export the tarball does not have. B7 may replace the inside when it needs
  compression; the signature stays.
- **D2** The package builder takes finished entries and knows nothing of proxies versus compiled code (the branch decides); the proxy source has its own helper.
- **D3** `assets: []` in the manifest: asset identities matter for a published package, not for Play. Rejected: copying ScenarioCreator's id rules here (B7's work).
- **D4** Game view presets and geometry are data plus one function; the component (C5g) only applies the numbers.
- **D5** Nothing is wired in this row. Accepted: C5f, C5g and B7 name both modules in every branch.

## Still open
Nothing.
