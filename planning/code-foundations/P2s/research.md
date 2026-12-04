# Research: P2s — can a prepared lesson play offline in the opaque player frame?

**One line:** P2a and P2b stand on an assumption nobody tested in a browser; this row tests it and decides what P2 becomes.
**Date:** 2026-11-30 (Claude pass). **Status:** confirmed. **Base read:** virtual-lab `ms/2` `9ded4f5`, WebEngineTS `ms/2`.

## Facts
1. The scenario runs in an iframe with `sandbox="allow-scripts allow-pointer-lock"` and the same tokens in the CSP header of `player.html`: an opaque origin. It may not run elsewhere (`PlayerRuntime.ts:83`).
2. The frame itself loads `player.html`, `player.js`, the engine bundle and the Basis files. The archive is fetched by the page and handed over as a Blob.
3. `player.html` and `player.js` are served `no-cache` (`WebEngineTS/src/player/static/player.nginx.conf`); the engine bundle is `immutable` for a year, the Basis files for 30 days.
4. From the specifications, not measured here: a service worker does not control a document with an opaque origin, nor the navigation that creates one by a sandbox attribute; browsers partition the HTTP cache by top-level and frame site, and an opaque frame site gets no persistent partition in Chromium. If this holds, neither the worker nor the HTTP cache can feed the frame.
5. `srcdoc` and `blob:` documents inherit the page's CSP, which has no `blob:` and no `'unsafe-eval'` in `script-src`, so moving the player into the page would weaken the platform policy.
6. Playwright's Chromium, Firefox and WebKit builds are on the dev machine (`e2e/` uses Playwright); persistent contexts keep caches across a restart. `context.route` disables the HTTP cache, so the spike must not use it. `http://localhost` is a secure context. Safari on a device needs the owner.

## Decisions
- **D1 A self-contained spike**, its own Node server with the production headers, no Docker, no platform build. Rejected: testing the real stack (slow, and it hides which header mattered).
- **D2 "Offline" means the server is closed**, the browser closed and started again with the same profile. Rejected: `context.setOffline` (does not prove that nothing is asked for).
- **D3 Two controls:** an unsandboxed frame through the worker must pass, a sandboxed frame never warmed must fail. A failing control voids the run.
- **D4 Cases** S1 to S5 in the plan; only S1 to S3 keep today's isolation. S4 and S5 are measured for the owner's information.
- **D5 The result is a document in virtual-lab** (`docs/offline-spike.md`, Ukrainian); the spike script stays beside the e2e suite and runs in no gate.

## Still open
- Safari on iPad and macOS: owner step, not needed for the decision (WebKit is the stand-in).
