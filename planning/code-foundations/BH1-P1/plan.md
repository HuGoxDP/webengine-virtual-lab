# BH1-P1 plan: key re-check in bulk, placeholder token, slug ids, category label

**Status:** ready. **Date:** 2026-12-03. **Size:** M. **Risk:** auth. **Spec:** MS-3 AC-36. **Research:** research.md.
Rule: existing tests are never modified; new test files only. Tests are node:test with stubbed `db.query` (no Postgres).
Parallelism: phases 1-4 are independent; 3 and 4 both edit `backend/routes/catalog-admin.js` (different handlers), run them in sequence. No hub files shared with BH1-P2/BH1-DP.

## Phase 1 - bulk delete / set-category re-check the key
**File scope:** backend/routes/bulk.js, backend/test/unit/bulk-live-key.test.js (new)
**AC:** AC-36 (1). **Risk:** auth
Steps: import `requireLiveKey` from `../auth`; first line of `ACTIONS['set-category']` and `ACTIONS.delete`: `await requireLiveKey(db, principal);`. Leave approve/unpublish alone. Add `module.exports.ACTIONS = ACTIONS` (additive) if the router file does not already export it, so the test can call the actions with a stub db.
Test cases: stub `db.query` where the `publish_keys` row has `revoked_at` -> delete rejects with status 403 `Ключ відкликано` and no DELETE issued; same for set-category (no UPDATE); live key -> works; `keyId: null` (bootstrap) -> works with no key query.
**Done when:** `cd backend && node --test test/unit/bulk-live-key.test.js` and `npm run test:unit` pass.
- [ ] DW-1.1 requireLiveKey is the first statement in both actions
- [ ] DW-1.2 revoked key: no write query issued, 403 text exact
- [ ] DW-1.3 bootstrap principal (keyId null) unaffected

## Phase 2 - placeholder ADMIN_TOKEN refused
**File scope:** backend/auth.js, backend/server.js, backend/test/unit/bootstrap-placeholder.test.js (new)
**AC:** AC-36 (2). **Risk:** auth
Steps: in auth.js add `const BOOTSTRAP_PLACEHOLDER = 'change-me-before-deploying'`; `bootstrapToken = () => { const t = process.env.ADMIN_TOKEN || ''; return t === BOOTSTRAP_PLACEHOLDER ? '' : t; }`; `bootstrapPlaceholderError()` returns one message naming `ADMIN_TOKEN` (placeholder still set, bootstrap moderator off) or null. Export it. server.js: under `require.main === module`, if `bootstrapPlaceholderError()` -> one `console.error` and skip the "not set" warning.
Test cases (env restored in `finally`): with the placeholder, `authenticate` with `Bearer change-me-before-deploying` and a stubbed `pool` that finds no key -> not a moderator (no `next()` with a principal); `bootstrapPlaceholderError()` non-null and contains `ADMIN_TOKEN`; a 40-char real token still resolves to `{role:'moderator', keyId:null}`; unset token -> error null.
**Done when:** `cd backend && node --test test/unit/bootstrap-placeholder.test.js test/unit/auth-and-limits.test.js` pass.
- [ ] DW-2.1 placeholder yields no principal
- [ ] DW-2.2 exactly one startup error naming ADMIN_TOKEN
- [ ] DW-2.3 real token unchanged; existing B6.4 test green

## Phase 3 - POST /api/catalog validates the id
**File scope:** backend/routes/catalog-admin.js (POST handler only), backend/catalog-input.js (additive helper), backend/test/unit/catalog-id-pattern.test.js (new)
**AC:** AC-36 (3). **Risk:** normal
Steps: add `scenarioIdProblem(id)` to catalog-input.js (returns a Ukrainian message when `typeof id !== 'string' || !SCENARIO_ID_PATTERN.test(id)`, else null) and export it; in the POST handler, right after the required-fields check: `const idProblem = scenarioIdProblem(id); if (idProblem) return res.status(400).json({ error: idProblem });`.
Test cases on the helper: `'Lab 1'`, `'Моя'`, `'A-b'`, `'a'`, `''`, a 101-char id, a number -> problem; `'solar-system'`, `'ab'` -> null.
**Done when:** `cd backend && node --test test/unit/catalog-id-pattern.test.js test/unit/catalog-input.test.js` pass.
- [ ] DW-3.1 invalid ids give 400 before any DB access
- [ ] DW-3.2 valid slugs unchanged

## Phase 4 - PUT /api/catalog/:id keeps category_label in step
**File scope:** backend/routes/catalog-admin.js (PUT handler only), backend/test/unit/catalog-put-label.test.js (new)
**AC:** AC-36 (4). **Risk:** normal
Steps: add helper `syncCategoryLabel(db, id, category)` (SELECT label FROM categories WHERE slug=$1; if a row, `UPDATE scenarios SET category_label=$2 WHERE id=$1`); in the PUT tx after the main UPDATE call it when `category !== undefined && categoryLabel === undefined`. Export the helper (additive) for the test.
Test cases (stub db recording queries): category `biology` with a categories row `Біологія` -> label UPDATE with `Біологія`; no row -> no update; the PUT-level condition is covered by a source-level assertion is NOT used - instead test the helper only, and add one case that the call is skipped when `categoryLabel` is given by exporting a tiny predicate `needsLabelSync(category, categoryLabel)`.
**Done when:** `cd backend && node --test test/unit/catalog-put-label.test.js` and `npm run test:unit` pass.
- [ ] DW-4.1 author and label-less moderator category change sets category_label
- [ ] DW-4.2 explicit categoryLabel still wins

## Phase 5 - Integrator
**File scope:** `planning/CHANGELOG.md` virtual-lab section: one line each for the placeholder token refusal (operator-visible), the bulk key re-check, slug ids, label sync. No engine change.
**Done when:** full gate `cd backend && npm run test:unit` green (integration only if Postgres is available).
- [ ] DW-5.1 changelog names the placeholder ADMIN_TOKEN change
- [ ] DW-5.2 gate green
