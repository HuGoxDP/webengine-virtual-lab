# P1g research — LTI registration script: parser holes, silent re-run, docs

Summary: six open review notes on `backend/scripts/lti-add-registration.js` (the LTI trust-anchor writer); P1f fixed the first batch, these are the leftovers.
**Date:** 2026-11-30. **Status:** confirmed. **Base read:** virtual-lab `ms/2` @ `9ded4f5` (worktree `.workers/C/virtual-lab`).

## Facts (re-verified on today's code)
1. DEBT -64 open. The deployment-id branch of `lti-add-registration.js` does `value.split(/[,\s]+/).filter(Boolean)` and pushes; `--deployment-id ,` (or an empty value) pushes nothing and raises no error. As the only occurrence it later fails closed (`normaliseDeployments` empty check, exit 2); next to a valid occurrence the empty one vanishes silently.
2. DEBT -65 open. `takesValue` is a plain object; `takesValue[flag]` for a bare argv word `constructor`, `toString`, `__proto__` returns an inherited truthy value, so it passes "unknown flag" and swallows the next argv as its value.
3. DEBT -66 open. `fromMoodle(origin)` does `String(origin).replace(/\/+$/, '')` with no trim; only the issuer path trims. A trailing space builds endpoints `https://m.example /mod/lti/auth.php`, stored as `%20` paths while the issuer is clean.
4. DEBT -67 open. Header comment (lines ~20-22) still says `--issuer` overrides for a Moodle behind a different public host. Since P1f a different host always exits 2 (`lti/manual-registration.js:65`); the docs were fixed, the comment was not.
5. DEBT -39 / -57 open (one fact). `lti/store.js:15-23` `saveRegistration` is `INSERT … ON CONFLICT (issuer, client_id) DO UPDATE`: deployment ids and all three endpoints are replaced. The script prints only the saved row. A Dynamic Registration row (`lti/registration.js:145`) for the same issuer+client is overwritten silently, and a re-run with one id drops the others.
6. Existing pin: `backend/test/integration/lti-manual-registration.test.js:80` runs ids `1` then `1,9` and expects `['1','9']`: replace semantics must stay; that file cannot be edited. The stub store in `backend/test/unit/lti-add-registration-io.test.js:26` returns the previously written row from `getRegistration`.
7. Docs: `docs/self-host.md` ~638-641 says repeating `--deployment-id` stores all; ~696 troubleshooting says "додайте правильний (`--deployment-id`, можна кілька через кому)", misleading for a replace. No test in `scripts/test` matches «додайте правильний».
8. DEBT -58: `backend/Dockerfile:18` `COPY scripts ./scripts`, pinned by `backend/test/unit/lti-manual-registration.test.js:173` (`/COPY scripts \.\/scripts/`). The other four scripts (`catalog-metadata.mjs`, `import-release-assets.mjs`, `publish-release.mjs`, `verify-ktx2.mjs`) are API/CLI clients: no listener, no secret, not imported by `server.js`.
9. Already closed by P1f: -p1, -p2, -p3, -38. Nothing here is fixed by HO1h, HO1b2, HO1i, HO1j or HO1e2.

## Decisions
- D1 An occurrence that yields zero ids is refused (`<flag> needs a non-empty id`, exit 2); `a,` stays valid. Rejected: silent drop (today).
- D2 `takesValue` becomes a `Map`. Rejected: `Object.hasOwn` on the literal (the hole returns with the next edit); `Object.create(null)`.
- D3 Trim `--from-moodle`. Rejected: refusing the space (a pasted trailing space is a typo).
- D4 A re-run keeps replacing and exits 0 (pinned, fact 6) but reads the old row first and prints what is replaced. Rejected: refuse unless `--update` (breaks the pinned test); union merge (keeps stale ids on a trust anchor silently).
- D5 `--dry-run` prints the same notice (reads only).
- D6 -58 declined: pinned by an existing test (test guard) and the extra files are inert clients. Owner closes it as accepted.
- D7 Docs: one Ukrainian sentence in step 3b; fix the line ~696; no «Що нового» entry.

## Still open
- Whether Dynamic Registration rows deserve a hard stop (a flag). Not needed for the AC.
