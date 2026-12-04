# Plan: P2s — spike: a prepared lesson, offline, in the opaque player frame

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Outcome C is 'anything else'.
> 2. DW-1.3: or exits 2 and reports `not run`.


**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 1
**Check-ins:** quiet
**Size:** S, one phase of about 300 lines and one of about 60
**Base:** virtual-lab `ms/2` `9ded4f5`

## Context
**Problem:** P2a and P2b assume the sandboxed frame can be fed without a network. **Success:** a measured yes or no per browser, with the case that works, and a decision table for P2a and P2b. Research: `code-foundations/P2s/research.md`.

## Constraints
- Product code, nginx and compose are not touched. No install, no download of browsers, no Docker, no deploy: a browser that is not on the machine is reported as "not run".
- New files only under `e2e/spikes/`; `testDir` of both Playwright configs is elsewhere, so no suite picks it up. `docs/self-host.md` is not touched.

## Chosen Approach
A Node server that mimics the production headers, real Playwright browsers with persistent profiles, the server closed for the playing half. **Fallback:** run the same page by hand in Edge and write the same table.

## Rejected Approaches
- **`setOffline` and `context.route`:** the first does not prove the absence of requests, the second disables the HTTP cache.

## Implementation Phases

### Phase 1: the spike
**Skills:** code-foundations:cc-quality-practices
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** virtual-lab: e2e/spikes/p2s-offline.mjs, e2e/spikes/p2s-server.mjs, e2e/spikes/p2s-server.test.mjs
**AC:** MS-3 (to be assigned): `node e2e/spikes/p2s-offline.mjs --browser <name>` prints, for each case, how many of five offline runs reached "running", and whether both controls held.
**Risk:** normal

**Goal:** evidence, not opinion.
**Scope:**
- IN `p2s-server.mjs`: `startServer({variant})` on `127.0.0.1` and a free port, the port kept between the online and the offline half; a request log; `close()` that also destroys open sockets. It serves a host page (registers `/sw.js`, has a "warm" and a "play" function), `/player/player.html` with the exact production CSP and headers, `/player/player.js` (reports `running` to the parent after it imported the engine, read one byte of the archive Blob and fetched the Basis file), `/engine/1.0.0/engine.js` (`immutable`), `/assets/basis/x.wasm` (30 days), `/scenarios/<sha>.zip` (`immutable`). `/sw.js` answers `/`, the host script and the archive from Cache Storage and logs whether it ever saw a request for `/player/` or `/engine/`.
- Cases, each from a new profile: **S1** today's headers, the page warms with `fetch(url, {cache: 'force-cache'})`; **S2** today's headers, warmed by playing once online; **S3** like S2, with a versioned player URL served `immutable` (`/player/1.0.0/player.html`, as P4b could); **S4** the worker answers the frame's navigation and scripts itself; **S5** the page passes the player document as a `blob:` URL (measured only, needs a weaker policy).
- Controls: **C1** S4 with an unsandboxed frame and no sandbox CSP must reach "running" offline; **C2** a sandboxed frame never warmed must not.
- Order per run: start, warm, close the browser, `close()` the server, start the browser with the same profile, load `/`, play, wait 20 seconds for "running", record the result and the failed URLs. Five runs per case. `--browser chromium|firefox|webkit`. Exit code 2 when a control failed or the browser is missing, otherwise 0.
- OUT: the real engine and player, UI.

**Edge cases:** a port taken between the halves (void run, repeated once); a browser that cannot start (exit 2, "not run").
**Produces:** one JSON line per case: `{browser, version, case, runs, running, failedUrls, swSawFrame}`.
**Done when:**
- [ ] DW-1.1: `p2s-server.test.mjs` (plain `node --test`, no browser): each path answers with the headers named above; the CSP of `player.html` equals the `add_header Content-Security-Policy` value of the installed `player.nginx.conf` after replacing `$scheme://$http_host`, when that file exists (return early otherwise); fails on the base (module missing).
- [ ] DW-1.2 (dirty): after `close()` a request is refused although a keep-alive socket was open, and the server can start again on the same port.
- [ ] DW-1.3: a Chromium run prints all five cases and both controls held.

**Done when (command):** `cd e2e && node --test spikes/p2s-server.test.mjs`

### Phase 2: the result and the decision
**Skills:** none -- a measured table and one decision, no code
**Model:** sonnet
**Gate:** Minimal
**Depends on:** Phase 1
**File scope:** virtual-lab: docs/offline-spike.md
**AC:** MS-3 (to be assigned): `docs/offline-spike.md` states per browser and case `n/5`, the controls, the browser versions and one outcome A, B or C.
**Risk:** normal

**Goal:** P2a and P2b can be rewritten or closed without guessing.
**Scope:**
- IN: the table from Phase 1's JSON lines, in Ukrainian, with the date and machine; the outcome by this rule, Chromium **and** one of Firefox or WebKit deciding; a case passes in a browser at 5/5, anything less is a fail.
- **Outcome A** (S1 or S2 passes): today's headers are enough. P2a and P2b are rewritten with that case as their warming step.
- **Outcome B** (only S3 passes): offline needs versioned, immutable player URLs. P2a and P2b are rewritten after P4b and P4c; a row changes the per-version player's `Cache-Control`; scenarios on the default player are not offline.
- **Outcome C** (S1 to S3 fail in either deciding browser): P2a and P2b stay blocked. Owner decision, with these options listed and none taken: a second real origin for the player, a player that receives its engine as bytes from the page (engine row, policy change, S5 as evidence), a local server in the classroom, or dropping P2. S4 and S5 never unblock anything by themselves.
- OUT: writing those plans, any change of policy or headers.

**Edge cases:** a control failed: the outcome is "void", not A, B or C; Safari on a device is listed as "власник".
**Done when:**
- [ ] DW-2.1: the document has the table, the versions, the controls and exactly one line `Результат: A`, `Результат: B`, `Результат: C` or `Результат: недійсний`.
- [ ] DW-2.2: the raw JSON lines are in the document, so the outcome can be derived again.

**Done when (command):** `grep -cE '^Результат: (A|B|C|недійсний)$' docs/offline-spike.md`

## Test Coverage
**Level:** Per-phase. The spike's own server is tested; the browser half is its controls.

## Test Plan
- [ ] DW-1.1, DW-1.2 (`node --test`).
- [ ] Integration: DW-1.3, the two controls. Manual: none; Safari on a device is the owner's, later.

## Assumptions
| Assumption | Confidence | Verify Before Phase | Fallback If Wrong |
|---|---|---|---|
| Persistent contexts keep the HTTP cache and Cache Storage over a restart | high | 1 (control C1) | run by hand in Edge |

## Decision Log
| Decision | Alternatives Considered | Rationale | Phase |
|---|---|---|---|
| Closed server | setOffline | research D2 | 1 |
| 5/5 in two browsers | one browser, best of five | a lesson must not fail in class | 2 |

## Notes
- Needs `e2e/node_modules` and the browsers already on the machine; run under `heavy.lock`, one browser at a time. Predecessor of P2a and P2b, which carry `Status: blocked on P2s`. No other row touches these files.
