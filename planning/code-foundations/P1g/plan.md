# Plan: P1g — LTI registration script: parser holes, visible re-run, docs

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Phase 2: the replacement notice is written AFTER the JSON block and the 'dry-run: would save' line; output chunk 0 stays the JSON (pinned by `lti-add-registration-io.test.js:69` and `lti-manual-registration-issuer.test.js:145`).
> 2. Phase 2, dry run: a failure of `getRegistration` (no database) prints `Не вдалося перевірити наявний запис: <message>` and the exit code stays 0. Only a real run keeps the failure path. Add a test for the dry-run failure.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 1
**Check-ins:** quiet
**Size:** S (about 90 non-test lines). **Base:** `ms/2` @ `9ded4f5`. Covers DEBT -39, -57, -64, -65, -66, -67. Research: `code-foundations/P1g/research.md`.
---
## Context
**Problem:** `lti-add-registration.js` writes the LTI trust anchor. Its parser accepts inherited names and drops an empty id, a trailing space breaks the endpoints, a header comment lies, and a re-run silently replaces a row (possibly a Dynamic Registration one).
**Success:** each case refused or reported as in the phases; a first run prints exactly what it printed before; every existing test stays green.

## Constraints
- Test guard: no existing test, runner config or `test*` script edited. New tests only: `backend/test/unit/lti-add-registration-p1g.test.js`, `scripts/test/selfhost-doc-lti-p1g.test.mjs`. No skip/todo, no date or version pin, no `planning` dependency.
- Not touched: `backend/lti/store.js`, `backend/lti/manual-registration.js`, `backend/Dockerfile` (-58 declined, research D6).
- Docs in Ukrainian; no new «Що нового» entry.
- `main(argv, io)` stays the test seam.

## Implementation Phases

### Phase 1: Parser fixes (-64, -65, -66, -67)
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** virtual-lab: backend/scripts/lti-add-registration.js, backend/test/unit/lti-add-registration-p1g.test.js
**AC:** MS-3 (to be assigned): a bare `constructor`/`__proto__`/`toString` argument, an all-empty `--deployment-id` and a space-padded `--from-moodle` base are handled as specified and nothing is saved when refused.
**Risk:** risk
**Security-sensitive:** yes

**Goal:** the parser refuses every input it cannot interpret and stores no wrong endpoint.

**Scope:**
- IN: `takesValue` becomes `new Map([['--issuer','issuer'], ['--client-id','clientId'], ['--auth-login-url','authLoginUrl'], ['--auth-token-url','authTokenUrl'], ['--jwks-uri','jwksUri'], ['--from-moodle','fromMoodle']])`, read with `.get(flag)`. In the deployment branch, when `value.split(/[,\s]+/).filter(Boolean)` is empty throw `new Error(`${flag} needs a non-empty id`)`. `fromMoodle` starts with `String(origin).trim().replace(/\/+$/, '')`. Header comment: delete the sentence saying `--issuer` overrides it for a Moodle behind a different public host; say `--issuer` is for a sub-path issuer on the same host and that endpoints must share the issuer origin.
- OUT: store, docs, Dockerfile, `normaliseRegistration`.

**Edge cases:** `--deployment-id a --deployment-id ,` exits 2; `--deployment-id a,` stores `['a']`; `--deployment-id=` (empty inline) exits 2; bare `constructor`, `toString`, `__proto__`, `hasOwnProperty` give `unknown flag: <word>`; `--from-moodle " https://m.example/ "` gives endpoints `https://m.example/mod/lti/auth.php` etc.; an inner space still exits 2 through the origin rules.

**Done when:**
- [ ] DW-1.1: `parseArgs(['constructor','x'])`, `['__proto__','x']`, `['toString','x']` each throw `/unknown flag: /`; fails on base.
- [ ] DW-1.2: `main([...,'--deployment-id','a','--deployment-id',','], {store})` returns 2, stderr names `--deployment-id`, `store.written.length === 0`; fails on base.
- [ ] DW-1.3: `fromMoodle('  https://m.example/  ')` deep-equals `fromMoodle('https://m.example')`; a padded run stores `authLoginUrl === 'https://m.example/mod/lti/auth.php'`; fails on base.
- [ ] DW-1.4 (dirty): `--deployment-id a,` stores `['a']`; `--deployment-id=` exits 2.
- [ ] DW-1.5: the script text no longer contains `overrides it for a Moodle behind a different public host` (test reads the file).
**Done when (command):** `cd backend && node --test test/unit/lti-add-registration-p1g.test.js test/unit/lti-add-registration-p1f.test.js test/unit/lti-add-registration-io.test.js`

**Difficulty:** LOW · **Uncertainty:** low.

### Phase 2: A re-run names what it replaces (-39, -57) and the docs
**Skills:** code-foundations:cc-defensive-programming, code-foundations:code-clarity-and-docs
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** virtual-lab: backend/scripts/lti-add-registration.js, docs/self-host.md, backend/test/unit/lti-add-registration-p1g.test.js, scripts/test/selfhost-doc-lti-p1g.test.mjs
**AC:** MS-3 (to be assigned): a re-run over an existing row prints which deployment ids and endpoint fields it replaces, still saves, and the docs say a re-run replaces the whole list.
**Risk:** risk
**Security-sensitive:** yes

**Goal:** an admin can never overwrite a registration without being told.

**Scope:**
- IN: in `main`, after `registration` is built, before the save and also on `--dry-run`: `const before = store.getRegistration ? await store.getRegistration(registration.issuer, registration.clientId) : null` (the store is created before the dry-run branch for this; with no `io.store` a dry run builds `createStore(pool)` as today's save path does). If `before` exists: write `Запис для цього issuer і client_id вже існує і буде замінено.` (dry-run and real run alike), then `deployment_id, яких більше немає: <ids>` when old ids are missing from the new list, then `змінено: <field names>` for each of `authLoginUrl`, `authTokenUrl`, `jwksUri` whose value differs (use the DB names `auth_login_url`, `auth_token_url`, `jwks_uri`). If the row is identical write `Запис уже збережений без змін.` and still save. No `before` → no extra output (first run byte-identical). A rejecting `getRegistration` → the existing failure path, nothing saved.
- Docs: `docs/self-host.md` step 3b, after the `--deployment-id` paragraph, add: «Повторний запуск **замінює** запис цілком (усі deployment id й адреси), навіть якщо його створила динамічна реєстрація; скрипт перелічує, що саме замінено. Тому вказуйте всі deployment id одразу.» Troubleshooting «403 Невідоме розгортання»: replace «додайте правильний (`--deployment-id`, можна кілька через кому)» with «вкажіть **усі** deployment id (`--deployment-id`, можна кілька через кому): повторний запуск замінює список».
- OUT: «Що нового», store SQL, any refuse/merge semantics.

**Edge cases:** stub store without `getRegistration` → no notice; ids reordered only → no "яких більше немає" line; Windows CRLF irrelevant.

**Done when:**
- [ ] DW-2.1: stub store holding ids `['1','2']`; re-run with `--deployment-id 1` → stdout contains `deployment_id, яких більше немає: 2`, exit 0, the new row is in `written`; fails on base.
- [ ] DW-2.2: a differing endpoint → stdout contains `змінено: auth_login_url`; fails on base.
- [ ] DW-2.3 (dirty): first run on an empty stub store → stdout lines deep-equal the pre-change lines (no notice); `getRegistration` rejecting → no save, non-zero path.
- [ ] DW-2.4: dry-run over an existing row prints the notice, writes nothing.
- [ ] DW-2.5: `selfhost-doc-lti-p1g.test.mjs` finds «замінює» and «усі deployment id» in `docs/self-host.md` and no «додайте правильний».
- [ ] DW-2.6: `npm run test:scripts` and `cd backend && npm run test:unit` green; the pinned integration re-run test is untouched.
**Done when (command):** `npm run test:scripts && cd backend && npm run test:unit`

**Difficulty:** MEDIUM · **Uncertainty:** low.

---
## Test Coverage
**Level:** 100% of changed routines (`parseArgs`, `fromMoodle`, `main`).
## Test Plan
- [ ] Backend cases in `backend/test/unit/lti-add-registration-p1g.test.js` with a local copy of the `stubStore`/`recorder` helpers (never imported from another test file); doc check in the `.mjs` file.
- [ ] Must fail on base: DW-1.1, 1.2, 1.3, 2.1, 2.2.
## Notes
- Serial-file conflicts: `docs/self-host.md` with HO1i (Windows section only; keep hunks apart); `backend/scripts/lti-add-registration.js` with no open row.
- -58 declined (research D6); the owner closes it as accepted.
- Pre-merge review (security): the notice prints ids and field names only, never a secret.
