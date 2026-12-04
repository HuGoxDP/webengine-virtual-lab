# BH1-P1 research: platform keys and catalog writes (AC-36)

Base: virtual-lab origin/ms/3. Evidence: BH1/findings.md P1-vl-backend-r1-0, -1, -4, -5.

**r1-0 bulk skips the live-key check.** `backend/routes/bulk.js` ACTIONS `set-category` (l.29) and `delete` (l.41)
never call `requireLiveKey` (`backend/auth.js:223`); `approve`/`unpublish` get it through `transition()` ->
workflow. The loop (l.~66) runs one `inTransaction` per id, so a key revoked mid-run keeps deleting.
Fix: `await requireLiveKey(db, principal)` as the FIRST statement of both actions (lock-order rule in auth.js doc).
The thrown 403 `Ключ відкликано` lands in `results[i].error` per item via `describeError`, giving the
required "remaining items get 403 and are unchanged". Rejected: one check before the loop (does not see a
revoke between items).

**r1-5 placeholder token.** `resolvePrincipal` (`auth.js:81`) trusts `bootstrapToken()` (`auth.js:48`,
`process.env.ADMIN_TOKEN`). `.env.example:28` ships `change-me-before-deploying`. Fix: export
`BOOTSTRAP_PLACEHOLDER`; `bootstrapToken()` returns `''` when the env value equals it; add
`bootstrapPlaceholderError()` returning one message naming `ADMIN_TOKEN`, and `server.js` (l.36-44,
`require.main === module` guard) logs it once with `console.error`. Rejected: throwing at startup (would stop
operators whose personal keys still work; the spec says "no moderator principal; one startup error").
server.js l.36 prints "ADMIN_TOKEN is not set" when `bootstrapToken()` is empty; with the placeholder returning ''
that warning would also fire, so server.js must print only the placeholder error in that case.

**r1-4 unslugged id.** `catalog-admin.js` POST (l.~83) checks only `!id`. `SCENARIO_ID_PATTERN`
(`backend/catalog-input.js:162`, `/^[a-z0-9][a-z0-9-]{1,99}$/`, already used by `routes/archives.js:187`). Fix: after
the required-fields check, `typeof id !== 'string' || !SCENARIO_ID_PATTERN.test(id)` -> 400 with a Ukrainian message.
Runs before any DB call. U-8: valid slugs unchanged.

**r1-1 stale label.** PUT (`catalog-admin.js` ~l.150-245): `categoryLabel` is forced undefined for authors and a
moderator may omit it; `addField('categoryLabel', ...)` then skips. For moderators `ensureCategory(db, category,
categoryLabel)` runs inside the tx. Fix: inside the tx, when `category !== undefined` and no label was given,
SELECT `label FROM categories WHERE slug=$1` and write it to `category_label`. The fields array and its
placeholder indexes are built before the tx, so the label goes in a separate `UPDATE scenarios SET category_label`
after the main UPDATE (the bulk `set-category` action sets both together the same way). A given `categoryLabel`
still wins (moderator rename).

Unity reference: none. Unchanged: U-8 (other bulk actions, valid-slug catalog routes, non-placeholder token).
Test style: node:test in `backend/test/unit/*.test.js` (see `auth-and-limits.test.js`); new tests use stubbed
`db.query`, so they run without Postgres.

Hub files with other virtual-lab rows: BH1-P2 touches `backend/scripts/import-release-assets.mjs` and
`nginx/editor.conf`; BH1-DP touches the restore script and `lti-add-registration`. None overlap P1's files
(`routes/bulk.js`, `routes/catalog-admin.js`, `auth.js`, `server.js`, optionally `catalog-input.js`).
