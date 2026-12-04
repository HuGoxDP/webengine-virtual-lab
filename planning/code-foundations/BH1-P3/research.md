# BH1-P3 research: frontend flows (AC-38)

Base: virtual-lab origin/ms/3, `frontend/`. Evidence: findings P2-vl-frontend-r1-0, -1, -2, -3 (repros in `BH1/repros/virtual-lab/`).

**r1-0 trimmed title stays dirty.** `scenario-meta-form.component.ts`: `patch()` sends `value.title.trim()` (l.~371),
the refetched baseline holds the trimmed title, but the effect at l.302-318 retires an edit only when `same(edit, base)`
on the raw string, so `' Abc '` != `'Abc'` and `dirty()` (l.241) stays true. Fix: compare titles trimmed in the retire
filter and in `changedFields` (l.234-237). Rejected: trimming at input time (changes what the user sees while typing).

**r1-1 approve omits versionId.** `scenario-publish.component.ts:201` `run()` calls `api.transition(id, action, note)`;
`admin-api.service.ts:129` already sends `{versionId}` for approve when the 4th arg is given. Fix: pass
`this.scenario().currentVersion?.id` as the 4th arg for approve. Test edit (spec "Test edits"):
`scenario-publish.component.spec.ts` helper `run()` defaults `expectBody = {}`, so `run('approve','published')` (l.114)
asserts `{}`; adminRow has `currentVersion.id = 1` (`admin-testing.ts:18`), so that call must expect `{ versionId: 1 }`.
Lines 172-186 (approve 409, double click) must be checked not to assert the body. Review note lists this edit; the
merge needs WE_OWNER_OVERRIDE.

**r1-2 session in flight.** `telemetry.service.ts:36-60`: `startSession` calls `endSession()`, then awaits the POST;
`endSession` returns early because `sessionId` is still null, and the POST then assigns `sessionId`, never ended.
Fix: `startToken` counter, `inFlight` counter, `endRequested` flag; after the POST, a stale token or a requested
end sends the end for that id at once (extract `sendEnd(id)` from the beacon code), else store it.
Overlapping starts: the older response is ended, the newest stored.

**r1-3 draft preview telemetry.** `viewer.component.ts:413` calls `telemetry.startSession` unconditionally;
`draftHash` (l.159) is non-null for `?draft=`. Fix: skip when `draftHash` is set. LTI launches never carry a draft (l.186).

Unchanged: telemetry URLs and beacon/fetch fallback; non-draft runs; U-8 does not apply (frontend only).
Unity reference: none. Hub files: none shared with P1; P2/DP are backend only.
