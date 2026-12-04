# BH1-P3 plan: meta-form dirty, approve versionId, telemetry in flight, draft preview

**Status:** ready. **Date:** 2026-12-03. **Size:** S. **Risk:** normal. **Spec:** MS-3 AC-38. **Research:** research.md.
Tests: new `*.spec.ts` files only, except the one named edit in Phase 2. Phases 1-4 are independent and touch disjoint files (parallel OK). No hub files with other rows.

## Phase 1 - metadata form clean after saving a padded title
**File scope:** frontend/src/app/pages/admin/scenario-meta-form/scenario-meta-form.component.ts, scenario-meta-form-trim.spec.ts (new, same folder)
**AC:** AC-38 (1)
Steps: add `const comparable = (key, v) => key === 'title' && typeof v === 'string' ? v.trim() : v;` and apply it to both sides of `same(...)` in `changedFields` (l.234) and the retire filter (l.313-315).
Test (use the setup of the existing meta-form spec in that folder): title edit `'  Нова назва  '`, scenario input replaced by a row titled `'Нова назва'`, settle: `dirty()` false and the edit gone; a genuinely different title stays dirty.
**Done when:** `cd frontend && npx ng test --watch=false --include='**/scenario-meta-form*.spec.ts'` passes.
- [ ] DW-1.1 padded title no longer dirty after refetch
- [ ] DW-1.2 genuine change still dirty

## Phase 2 - approve sends the reviewed versionId
**File scope:** frontend/src/app/pages/admin/scenario-publish/scenario-publish.component.ts, scenario-publish-approve.spec.ts (new), scenario-publish.component.spec.ts (one assertion)
**AC:** AC-38 (2)
Steps: in `run()` call `this.api.transition(id, spec.action, note, spec.action === 'approve' ? this.scenario().currentVersion?.id : undefined)`.
Test edit (owner-delegated, merge needs WE_OWNER_OVERRIDE): in `scenario-publish.component.spec.ts` change only the call at ~l.114 `run('approve', 'published')` to `run('approve', 'published', { versionId: 1 })`. Touch nothing else; confirm l.172-186 pass unedited.
New test (repro `BH1/repros/virtual-lab/P2-vl-frontend-r1-1.spec.ts` is a hint): row with `currentVersion: {id: 7}` -> approve POST body `{versionId: 7}`; row without currentVersion -> `{}`; other actions keep their bodies.
**Done when:** `cd frontend && npx ng test --watch=false --include='**/scenario-publish*.spec.ts'` passes.
- [ ] DW-2.1 approve body carries versionId, other actions unchanged
- [ ] DW-2.2 only the one named assertion edited, named in the review note

## Phase 3 - telemetry: a start in flight is ended
**File scope:** frontend/src/app/services/telemetry.service.ts, telemetry-inflight.spec.ts (new, same folder)
**AC:** AC-38 (3)
Steps: fields `startToken = 0`, `inFlight = 0`, `endRequested = false`. `startSession`: `this.endSession(); const token = ++this.startToken; this.endRequested = false; this.inFlight++;` then in try: after the POST, `if (token !== this.startToken || this.endRequested) this.sendEnd(id); else this.sessionId = id;` catch as today; `finally inFlight--`. `endSession`: if `sessionId` is null and `inFlight > 0`, set `endRequested = true` and return; else `sendEnd` the stored id. Extract `private sendEnd(id)` holding today's beacon/fetch code.
Test (setup from repro `r1-2.spec.ts`): start (Subject), endSession, resolve -> beacon once with that id; two overlapping starts both resolved -> older ended once, newest kept, later `endSession()` ends it; normal start/end -> one beacon; failed POST -> no beacon.
**Done when:** `cd frontend && npx ng test --watch=false --include='**/telemetry*.spec.ts'` passes.
- [ ] DW-3.1 in-flight session ended exactly once after resolve
- [ ] DW-3.2 overlapping starts leak no session

## Phase 4 - draft preview starts no telemetry
**File scope:** frontend/src/app/pages/viewer/viewer.component.ts, viewer-draft-telemetry.spec.ts (new, same folder)
**AC:** AC-38 (4)
Steps: at l.413 `if (!this.draftHash) void this.telemetry.startSession(this.scenarioId);`.
Test: reuse the harness of the existing viewer spec in that folder: `?draft=<64 hex>` -> spy on `TelemetryService.startSession` not called once the run reaches `running`; no `draft` -> called once.
**Done when:** `cd frontend && npx ng test --watch=false --include='**/viewer*.spec.ts'` passes.
- [ ] DW-4.1 draft run: no session; normal run: one session

## Phase 5 - Integrator
**File scope:** `planning/CHANGELOG.md` virtual-lab section (one line: admin form, approve guard, telemetry). No engine change.
**Done when:** `cd frontend && npx ng test --watch=false` and `npx ng build` pass.
- [ ] DW-5.1 full frontend suite green; the one edited assertion listed in the report
