# Plan: P2a — Service Worker core and nginx (virtual-lab)

**Created:** 2026-11-30
**Status:** blocked on P2s
**Complexity:** medium
**Review cadence:** 2
**Check-ins:** quiet
**Size:** M, ~250 changed lines
**Base:** virtual-lab `ms/2` `9ded4f5`

## Requirements for the rewrite after the spike (fresh review 2026-11-30)
The text below this section is the old draft. It is **not** buildable; after P2s it is rewritten to meet every line here.
1. The player pages are `no-cache` (`player.nginx.conf`), so research fact 5 and D4 (warm the HTTP cache) are refuted as written; the design follows the case P2s found to work.
2. The worker is an allow-list: network-first only for `/`, `/index.html`, the app shell files, `/api/catalog` and `/api/catalog/<id>` without a `version` query; everything else (`/api/**`, `/admin/**`, `/lti/**`, `/editor/**`, `/player/**`, `/a/**`) is `pass`. Responses with `no-store` or `private`, requests with `Authorization`, non-GET and Range requests are never stored.
3. `classify(url, {method, hasAuth, hasRange, origin})`; any other `/scenarios/` path, and any query on it, is `pass` (the draft contradicted its own DW-1.2).
4. The worker never writes archives. Lessons live in a separate cache whose name is not versioned, written only by `prepareLesson`, never deleted by `activate`; a failed `cache.put` never breaks the answer.
5. The whole app shell (index, hashed bundles, lazy viewer chunk, fonts) is available offline and navigations fall back to the cached `/index.html`; the first page load is not controlled by the worker.
6. Kill switch: the operator can replace `/sw.js` on the server with one that unregisters itself and clears its caches, without a working page; tested.
7. No `test*` script is added or changed; the policy test is `backend/test/unit/sw-policy.test.js` (it runs in `test:unit`).
8. `= /sw.js` stays `no-cache` with the CSP include and never `immutable`.

## Context
First of P2a, P2b. Research `code-foundations/P2a/research.md`. Caching and headers are the risk: a bad `sw.js` header or a cache-first rule on mutable files strands students on stale pages.

## Constraints
New test files only; plain `node --test` for pure logic (`frontend/scripts/` pattern, `test:scripts`); no Docker needed. Do not edit `check-csp-assumptions.mjs` tests. Ukrainian UI text.

## Chosen Approach
Policy module + `sw.js` + registration only in production builds + nginx `= /sw.js` location.

## Rejected Approaches
`@angular/service-worker` (D1).

## Implementation Phases

### Phase 1: policy and sw.js
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** virtual-lab: frontend/src/sw/sw-policy.js, frontend/src/sw/sw.js, frontend/scripts/sw-policy.test.mjs, frontend/angular.json, frontend/package.json
**AC:** MS-3 (to be assigned): `classify('/scenarios/<64 hex>.zip')` is `cache-first`, `/api/catalog` and `/index.html` are `network-first`, `/api/admin/…`, anything with an `Authorization`-bearing request and non-GET are `pass`.
**Risk:** risk

**Goal:** a worker whose behaviour is fully decided by one pure function.
**Scope:** IN: `sw-policy.js` is a UMD-style file (`module.exports` when `typeof module` is defined, else `self.SWPolicy`) exporting `classify(urlString, method, hasAuth)` and `CACHE_NAME = 'vl-offline-v1'`; rules, in order: non-GET or `hasAuth` or cross-origin or path under `/api/admin`, `/api/lti`, `/api/auth`, `/editor/`, `/player/` is `pass`; `/scenarios/<64 hex>.zip`, `/previews/…`, `/engine/…` is `cache-first`; `/api/catalog…`, `/index.html`, `/` and any other same-origin GET is `network-first`. `sw.js`: `importScripts('/sw-policy.js')`; `install` calls `skipWaiting`; `activate` deletes caches that start with `vl-offline-` but are not `CACHE_NAME`, then `clients.claim`; `fetch` follows `classify`: cache-first = cache then network (store only `status 200`, never partial `206`); network-first = network then cache on failure (store 200 only). `angular.json`: add both files from `src/sw` to `assets` with output `/` (not hashed). `package.json`: script `"test:sw": "node --test scripts/sw-policy.test.mjs"` (add to `test:scripts` too only if that does not change an existing test; otherwise leave it separate).
OUT: registration, UI.
**Edge cases:** a Range request (`Range` header) is `pass` so a partial body is never cached; query strings on `/scenarios/…` count as `pass`; uppercase hex is not a valid hash.
**Done when:**
- [ ] DW-1.1: tests cover the table above and fail on base (file missing).
- [ ] DW-1.2: dirty tests: `/scenarios/../api/admin`, `/scenarios/abc.zip`, `POST /api/catalog`, `https://other.example/scenarios/<hash>.zip` are `pass`.
**Done when (command):** `cd virtual-lab/frontend && node --test scripts/sw-policy.test.mjs`

### Phase 2: nginx and registration
**Skills:** none -- config and bootstrap, no matching skill
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** virtual-lab: nginx/nginx.conf, frontend/src/main.ts, frontend/src/app/services/offline.service.ts, backend/test/unit/sw-nginx.test.js
**AC:** MS-3 (to be assigned): `/sw.js` and `/sw-policy.js` are served `no-cache` with the CSP include and the app registers the worker in production only.
**Risk:** risk
**Security-sensitive:** yes

**Goal:** the worker can update and cannot be cached by the browser's HTTP cache.
**Scope:** IN: nginx exact locations `= /sw.js` and `= /sw-policy.js` (before the regex block): `Cache-Control "no-cache" always`, `Service-Worker-Allowed "/"`, nosniff, Referrer-Policy, `X-Frame-Options`, `include /etc/nginx/csp.conf;`; `offline.service.ts` with `register()` (guarded by `'serviceWorker' in navigator`, `isDevMode()` false, `try/catch` swallowing errors like telemetry); call it from `main.ts` after bootstrap. OUT: UI.
**Edge cases:** `ng serve` never registers; a registration failure never breaks the page; unregister helper `unregisterAll()` exported for support.
**Done when:**
- [ ] DW-2.1: nginx test asserts both blocks contain `no-cache`, `Service-Worker-Allowed "/"`, `csp.conf` and appear before the regex `~* \.(js|css` block.
- [ ] DW-2.2: dirty test: the file has no `immutable` inside those two blocks.
**Done when (command):** `cd virtual-lab/backend && node --test test/unit/sw-nginx.test.js`

## Test Coverage
Pure policy 100%; nginx text; browser behaviour is P2b's spike.

## Test Plan
Node tests only; both fail on base.

## Notes
Serial files: `nginx/nginx.conf` (P4b also edits it; build P4b first or rebase), `frontend/angular.json` (A10b Phase 2 edits `:32` and is parked), `frontend/package.json` (A10b parked on #31). Successor P2b.
