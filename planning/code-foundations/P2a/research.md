# Research: P2 — offline lessons

**One line:** a hand-written cache-first Service Worker for the platform page, a "Підготувати урок" action and `storage.persist()`; the sandboxed player frame is the unknown, so a spike comes first.
**Date:** 2026-11-30 (Claude pass). **Status:** confirmed. **Base read:** virtual-lab `ms/2` `9ded4f5`.

## Facts
1. No Service Worker exists (grep `serviceWorker|sw.js` in `frontend/src`, `angular.json`, `nginx`: nothing). `index.html` is a bare shell with `<base href="/">`.
2. CSP (`nginx/csp.conf`) already allows `worker-src 'self' blob:`, `script-src 'self'`, `connect-src 'self'`: a same-origin `/sw.js` registers without a CSP change.
3. nginx gives every `.js` the 30-day `immutable` header (regex block `~* \.(js|css|…)$`). A `/sw.js` served so would never update. It needs its own `location = /sw.js` with `Cache-Control: no-cache`, the CSP include and `Service-Worker-Allowed: /`.
4. The host downloads the ZIP itself (`scenario.service.ts` streamed download with progress), keeps a `Blob` and hands it to `PlayerHost`. That fetch is made by the platform page, so a Service Worker controls it.
5. Everything the frame needs is fetched by the frame itself: `/player/player.html`, `player.js`, `/engine/<v>/…`, `/assets/basis/…`, and for a streamed run `/a/…`. The frame is sandboxed without `allow-same-origin` (opaque origin); browsers do not give such documents a controlling Service Worker. So SW fetch interception probably does NOT reach the frame's requests. Those files are immutable (`Cache-Control … immutable`, 1 year), so the HTTP cache can serve them offline if they were fetched once with the default cache mode. Unverified: hence the spike.
6. Archives are immutable and content-addressed (`/scenarios/<sha256>.zip`, 1-year immutable), safe to cache forever; the catalog JSON and `index.html` are `no-cache` and must be network-first.
7. Safari deletes script-writable storage after 7 days without a visit; `navigator.storage.persist()` is a request only, and installed web apps are exempt (card text).
8. P4 changes the URLs: a scenario's engine/player path comes from `item.engine` (P4c) with a default fallback, so "prepare lesson" must take them from the item, not from a constant.

## Decisions
- **D1 Hand-written `sw.js`, no `@angular/service-worker`.** Rejected: ngsw (new dependency, a generated file list that fights content-addressed objects).
- **D2 Pure cache policy in `frontend/public/sw-policy.js`-style module testable with plain `node`** (classify a URL into `cache-first | network-first | pass`); `sw.js` imports it via `importScripts`.
- **D3 Cache name is versioned by a constant `CACHE_PREFIX` + `-v1`; activation deletes caches with the prefix but another name.**
- **D4 Frame resources go through the HTTP cache, not the SW:** "prepare lesson" warms them with `fetch(url, {cache: 'force-cache'})` from the page (same URLs the frame will request, so same cache key). Decision confirmed or reversed by the P2a spike (Phase 1).
- **D5 Cache budget:** refuse to prepare when `navigator.storage.estimate()` free space is below archive bytes x 1.2; per-lesson limit none.
- **D6 Only scenarios the teacher selects are stored; GC is "forget this lesson" (delete cache entries), no automatic eviction beyond the browser's.**

## Still open
- Spike result (D4). If the HTTP cache does not survive offline, the fallback is an in-page engine loaded as a blob, which weakens isolation: do NOT do that without owner decision.
- B5's separate player origin was superseded (ROADMAP B5), so the quota note in the card (cross-origin frames ~1/10) does not apply.
