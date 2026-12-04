# Plan: C4r17c — the editor on its own origin, with the way to take projects along (MS-3)

> **Second review (2026-11-30). Binding.**
> 1. `foreign()` takes the store, looks the row up by `store.id` and reads IndexedDB directly: `openRecent` and `createInBrowser` call `_adopt` before `projectId.set`, so a lookup by `projectId` would ask about every existing project. DW: a pre-feature row reopens without a dialog.
> 2. Phase 2 File scope also has `app/src/app/services/script-trust.service.ts`.
> 3. Only the exact lower-case `.d.ts` suffix is a declaration (`x.D.ts` runs today).
> 4. The first confirm writes the trust record, so the author is not asked twice.
> 5. In `importArchive` the memory flag is `imported`. DW: IndexedDB off, import → foreign.


> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Import asks for every path whose lower-case form ends in `.ts` or `.js` and is not `.d.ts`, in any folder (`Scripts/Evil.ts` on a case-insensitive backing would run unasked). DW: `Scripts/Evil.ts` asks.
> 2. SECURITY: an imported project is not own storage. `importArchive` stores `imported: true` on the recents row before `_settle`; `ProjectService.foreign()` is true for such rows and for a missing or unreadable row (for `createInBrowser` without IndexedDB a flag in memory says it is ours). C4r17's `admit` and C4r17a's mark use `!own || foreign`. Phase 2 File scope also has `app/src/app/services/script-runtime.service.ts`. DW: import, confirm, Close → the page reloads; a patched `FileSystemDirectoryHandle.prototype.resolve` does not survive into the next project.
> 3. `_rememberOpfs` and `_remember` never evict rows of kind `browser` (the 11th imported project would make the first unreachable). DW: import 11, all 11 are listed.
> 4. `packArchive` applies every refusal of `unpackArchive` and throws `ArchiveError`; `moved.ts` runs `unpackArchive` on the result before saving and, on refusal, shows the problem and offers the files one by one. Drop 'ignoring case' for twins. One DW each.
> 5. `EDITOR_ORIGIN`: refuse bare `localhost`; http only for `*.localhost`. DW-4.3 and D2 say so. A whitespace-only value renders `set $vl_editor_url "";`.
> 6. Redirects use `return 302 $vl_forwarded_proto://$http_host/editor/;` (the published port). The move page forwards only after a successful listing with zero entries.
> 7. `importArchive` failing after `_adopt` does `await close()` before rethrowing. Standalone `index.html` also gets COOP.
> 8. Fact 3: the API answers CORS `*`; only `connect-src 'self'` keeps the editor host away from it.

**Created:** 2026-11-30
**Status:** draft (two reviews found blocking holes; to be rewritten as a whole before a third)
**Complexity:** medium
**Review cadence:** 1
**Check-ins:** quiet
**Size:** M (≈ 520 non-test lines, 6 phases). **Base:** `ms/2`, WebEngineTSEditor `14e00ec`, virtual-lab `9ded4f5`.
**Rows:** C4r17c1 = Phases 1–2, C4r17c2 = Phase 3, C4r17c3 = Phases 4–5, C4r17c4 = Phase 6.
**Predecessors:** Phase 2: C4r17 Phase 4, C4r17a Phase 2. Phase 4: C4r17 Phase 5. Phase 5: HO1i (`docs/self-host.md`). Phases 1, 3, 6: none outside this plan.
---
## Context
**Problem:** `/editor/` shares the catalog's origin, so project scripts reach the admin token, the API and catalog windows. Moving the editor to
another origin would leave every browser project behind.
**Success:** with `docker-compose.editor-origin.yml` the editor answers only on `EDITOR_ORIGIN`; the old `/editor/` runs no project code and gives every browser
project as a `.zip` the editor can import; without the overlay nothing changes; no publish key code exists in the editor.
Facts 1–13, decisions D1–D11: `code-foundations/C4r17c/research.md`. **Read it first.**

## Constraints
- **Test guard:** every file named in research fact 12 stays unedited and green. New test files only. A test that needs `sh` returns early without it.
- Not touched: `nginx/nginx.conf`, `nginx/csp.conf`, `docker-compose.yml`, `docker-compose.editor.yml`, `docker-compose.https.yml`,
  `docker-compose.selfcheck*.yml`, `scripts/selfhost-check.mjs`, `install.ps1`, `backend/**`, any `package.json`, lockfile or `tsconfig`.
- No new dependency, no CORS, no cookie, no key. Project text and names are never written with `innerHTML`.
- No deploy, no DNS, no certificate by a builder. Docker is not needed for any command below.

## Chosen Approach
**Second nginx server by overlay + file hand-over** (D1–D6). **Fallback:** drop the overlay from `COMPOSE_FILE`: the old editor is back at `/editor/` with its
data intact (the move page deletes nothing).

## Rejected Approaches
- **Frame or `postMessage` migration**, **redirect of `/editor/`**, **CORS + key in the editor**, **own port**: research options table, D5, D8, D9.

---
## Implementation Phases

### Phase 1: The project archive module (C4r17c1)
**Skills:** code-foundations:cc-defensive-programming, code-foundations:aposd-designing-deep-modules
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/services/project-archive.ts, app/e2e/lib/project-archive.test.mjs
**AC:** MS-3 (to be assigned): a project packed into an archive comes back byte-identical, and a damaged or hostile archive is refused as a whole.
**Risk:** risk
**Security-sensitive:** yes

**Goal:** a dependency-free module (no import, no DOM beyond `Blob`/`TextEncoder`; erasable TypeScript: no enum, no parameter property).

**Scope:**
- IN, exported exactly:
  - `interface ArchiveFile { path: string; data: Blob }`
  - `type ArchiveProblem = 'not-archive' | 'compressed' | 'bad-path' | 'too-large' | 'damaged' | 'no-project'`
  - `class ArchiveError extends Error { readonly problem: ArchiveProblem }` (constructor takes the problem; message = problem)
  - `MAX_ARCHIVE_FILES = 5000`, `MAX_ARCHIVE_TOTAL = 1073741824`
  - `crc32(bytes: Uint8Array, seed?: number): number` (unsigned)
  - `isSafePath(path: string): boolean` — 1 to 512 chars, no leading `/`, no `\`, `:`, NUL or control character, no empty, `.` or `..` segment
  - `packArchive(files: readonly ArchiveFile[]): Promise<Blob>` — method 0, UTF-8 flag (bit 11), date fixed to 1980-01-01, sorted by path, type `application/zip`
  - `unpackArchive(zip: Blob): Promise<ArchiveFile[]>` — reads the end record (searched in the last 65557 bytes), then the central directory, then each local header
  - `archiveName(name: string): string` — characters outside letters, digits, space, `-`, `_` become `-`; trimmed; max 60; empty → `project`; plus `.zip`
- Refusals of `unpackArchive` (nothing is returned, the error is thrown): no end record or bad signature → `not-archive`; method ≠ 0 → `compressed`;
  `!isSafePath` or the same path twice ignoring case → `bad-path`; more files or bytes than the limits (sum of declared sizes, checked before any data is
  read) → `too-large`; zip64 markers, encrypted bit, stored size ≠ size, offset outside the blob, local name ≠ central name, invalid UTF-8, CRC
  mismatch → `damaged`; no root file `scenario.meta.json` → `no-project`. An entry ending in `/` with size 0 is skipped.
- OUT: UI, OPFS, compression.

**Edge cases:** empty file; a Cyrillic path; a 0-file input; an archive with a trailing comment; a truncated blob.

**Produces:** the exports above (`./project-archive`; Phases 2 and 3 import them).

**Done when:**
- [ ] DW-1.1: `crc32` of `123456789` is `0xcbf43926`; of nothing `0`.
- [ ] DW-1.2: pack → unpack of `scenario.meta.json`, `scripts/Сцена.ts`, an empty file and 70 000 random bytes is byte-identical; packing twice gives equal bytes.
- [ ] DW-1.3 (dirty): one test per problem, built by editing bytes of a good archive; `../x`, `/x`, `a\b`, `C:x`, `a//b`, `a/./b` are `bad-path`.
- [ ] DW-1.4 (dirty): an entry that declares 2 GiB throws `too-large` and the blob's `slice` was not called for its data (counting `Blob` stub).
- [ ] DW-1.5: `archiveName('a/b:c')` is `a-b-c.zip`, `archiveName('')` is `project.zip`. Source guard: the module has no `import` statement.
**Done when (command):** `cd app && node --test e2e/lib/project-archive.test.mjs && npx tsc -p tsconfig.app.json --noEmit`

### Phase 2: Import on the start screen (C4r17c1)
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTSEditor: app/src/app/services/project-store.ts, app/src/app/services/project.service.ts, app/src/app/services/file-io.service.ts, app/src/app/services/commands.service.ts, app/src/app/screens/start/start-screen.component.ts, app/src/app/i18n/en.ts, app/src/app/i18n/uk.ts, app/e2e/checks/C4r17c.mjs
**AC:** MS-3 (to be assigned): an author imports a project archive into the browser's store, and a refused archive leaves nothing behind.
**Risk:** risk
**Security-sensitive:** yes

**Goal:** *Import a project…* makes a new browser project from an archive.

**Scope:**
- IN, `project-store.ts`: `static async discard(id: string): Promise<void>` on `OpfsStore` — removes `projects/<id>` recursively, a missing one is not an error.
- IN, `project.service.ts`: `importArchive(files: readonly ArchiveFile[], fallbackName: string): Promise<void>` — new `OpfsStore.create()` + `keepAcrossRestarts()`; writes every file
  through `store.file(path, true)` **before** `_adopt`; on any error `OpfsStore.discard(store.id)` and rethrow; name = `name` of the parsed `scenario.meta.json` when it is a
  non-empty string, else `fallbackName`; then `_adopt(store, name)`, `projectId.set(await this._rememberOpfs(store))`. Imported text is never added to `authored()`.
- IN, `file-io.service.ts`: `openFile(accept: string): Promise<File | null>` (same hidden input as `openText`, returns the `File`).
- IN, `commands.service.ts`: `importProject(): void` → `run`: first `if (this._realm.used) { await this._leaveRealm(); return; }`; `openFile('.zip')`, null → return; `unpackArchive`, an
  `ArchiveError` → `fail(t('import.' + problem))`; the files with `isScriptPath(path)` (from `script-trust.ts`), if any: `dialog.confirm` with `trust.importTitle`, `trust.importMessage`
  (`files` = the first eight paths joined with `, `), `trust.run`, `danger: true`, false → return; `status.set('closed')`; `importArchive`; `_settle()`.
- IN, `start-screen.component.ts`: after `.start-actions`, shown when `project.browserStoreAvailable`: `<button class="start-import" (click)="cmd.importProject()">{{ 'start.import' | t }}</button>`
  with one inline `styles` entry. **Never the class `start-action`** (research fact 12).
- IN, keys (en / uk): `start.import` "Import a project archive…" / «Імпортувати архів проєкту…»; `import.not-archive` "This file is not a project archive." / «Цей файл не є архівом проєкту.»;
  `import.compressed` "The archive was made by another program. Use the file the editor saved." / «Архів створено іншою програмою. Використайте файл, збережений редактором.»;
  `import.bad-path` "The archive contains a file name that is not allowed." / «Архів містить недозволену назву файлу.»; `import.too-large` "The archive is too large." / «Архів завеликий.»;
  `import.damaged` "The archive is damaged." / «Архів пошкоджено.»; `import.no-project` "The archive has no scenario.meta.json." / «В архіві немає scenario.meta.json.».
- OUT: an export command, the workspace menu, disk projects, C4r17's services.

**Edge cases:** quota exceeded halfway (discard, then the error dialog); cancel in the picker; the same archive twice (two projects); invalid JSON in `scenario.meta.json` (fallback name).

**Done when** (`C4r17c.mjs` builds its archives with `packArchive`, imported in node; uploads through the file chooser event):
- [ ] DW-2.1: import of a project with a scene object `Moved`, `scripts/Mark.ts` and `assets/a.png`: the question names `scripts/Mark.ts`; confirm → workspace, hierarchy has `Moved`; `opfsRead` gives the exact
  bytes of all three; the recent list shows the name from `scenario.meta.json`.
- [ ] DW-2.2 (dirty): declined question → no `projects/*` folder appeared, start screen stays.
- [ ] DW-2.3 (dirty): a CRC error, a deflated entry and `../evil.ts` → the matching text; no `projects/*` folder appeared.
- [ ] DW-2.4 (dirty): `createWritable` patched to throw on the second file: an error dialog; `projects/` has no new entry.
- [ ] DW-2.5: an archive without scripts imports with no question. `button.start-action:not(.primary)` still matches exactly one element.
- [ ] DW-2.6: `node e2e/run-checks.mjs http://localhost:4200/` all green.
**Done when (command):** `cd app && npx tsc -p tsconfig.app.json --noEmit && ONLY=C4r17c node e2e/run-checks.mjs http://localhost:4200/`

### Phase 3: The move page and the container's own policy (C4r17c2)
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTSEditor: app/src/moved/moved.ts, docker/moved/index.html, docker/moved/moved.css, docker/nginx.conf, Dockerfile, app/e2e/lib/moved-page.test.mjs, app/e2e/checks/C4r17moved.mjs
**AC:** MS-3 (to be assigned): at the old address an author sees every browser project and can save each as an archive; that page can run no project code.
**Risk:** risk
**Security-sensitive:** yes

**Goal:** the editor image also carries `/moved/`, a static page that only reads the old store.

**Scope:**
- IN, `docker/moved/index.html`: `<link rel="stylesheet" href="/editor/moved.css">`, `<main id="app">`, `<script type="module" src="/editor/moved.js">` (absolute: the page answers every path under `/editor/`); no inline script or style, `lang="uk"`.
- IN, `moved.ts` (plain DOM, `textContent` only; imports only `../app/services/project-archive`): fetch `/editor/moved.json` (`{"editor": "<url>"}`), accept it only when `new URL` gives `https:` or a
  `localhost`/`*.localhost` host; list `projects/*` of OPFS with the names from IndexedDB `wets-editor`/`recents` (opened **without** a version; `onupgradeneeded` aborts the transaction, so a
  missing database is not created); per project a button that reads all files, `packArchive`, saves `archiveName(name)`; a link to the editor; a line that disk folders are opened again there.
  No project and a valid address → `location.replace(editor)`. No valid address → the list without a link. Text in Ukrainian, or English when `navigator.language` does not start with `uk`.
  Nothing is deleted or written; no `import()`, no `eval`, no Blob module.
- IN, `Dockerfile`, after the `ng build` line: `COPY docker/moved/ /app/moved/` and `RUN npx esbuild src/moved/moved.ts --bundle --format=esm --minify --outfile=/app/moved/moved.js`; in stage 2
  `COPY --from=build /app/moved /usr/share/nginx/html/moved`.
- IN, `docker/nginx.conf`: `location /moved/ { try_files $uri =404; }`; in `location /editor/` and `location /moved/` `add_header` of CSP, `X-Content-Type-Options "nosniff"`, `X-Frame-Options "SAMEORIGIN"`,
  `Cache-Control "no-cache"`. CSP of `/editor/`: `default-src 'self'; script-src 'self' blob:; script-src-attr 'none'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob:;
  connect-src 'self'; worker-src 'self' blob:; font-src 'self' https://fonts.gstatic.com; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'`. CSP of `/moved/`:
  `default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. Header comment updated: the front nginx replaces these.
- OUT: `angular.json`, virtual-lab, the app's own code.

**Edge cases:** a project not in the recents (shown by id); a project folder that fails to read (error text in its row, the others still work); IndexedDB blocked; OPFS absent.

**Produces:** upstream paths `/moved/index.html`, `/moved/moved.js`, `/moved/moved.css`; the page's `moved.json` contract.

**Done when:**
- [ ] DW-3.1 (source test): `moved.ts` has exactly one import, no `innerHTML`, `import(`, `eval`, `Function(`, `removeEntry`, `createWritable`, `deleteDatabase`, `localStorage`; `index.html` has no inline script or `on*=`.
- [ ] DW-3.2 (source test): the two CSP strings are exactly the above; `/moved/` has neither `blob:` nor `unsafe-`.
- [ ] DW-3.3 (`C4r17moved.mjs`: bundles `moved.ts` to the OS temp dir with the installed `esbuild`, serves it with `node:http` at `http://localhost:<free port>/editor/` with the `/moved/` CSP, returns early with one passing
  check "esbuild missing" when it is not installed): two seeded projects (one in the recents, one not) are listed; the downloaded file passes `unpackArchive` and equals the seeded bytes, `.editor/` included.
- [ ] DW-3.4: no project → the page goes to the address of `moved.json`; with a project it stays and shows the link. The `wets-editor` database does not exist afterwards when it did not before.
- [ ] DW-3.5 (dirty): `moved.json` with `javascript:alert(1)`, `http://other.test/` or broken JSON → no link, no navigation, the list still works; a project named `<img src=x onerror=alert(1)>` shows as text.
**Done when (command):** `cd app && node --test e2e/lib/moved-page.test.mjs && npx tsc -p tsconfig.app.json --noEmit && ONLY=C4r17moved node e2e/run-checks.mjs http://localhost:4200/`

### Phase 4: The second origin in the platform's nginx (C4r17c3)
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 2, Phase 3
**File scope:** virtual-lab: nginx/16-editor-origin.sh, nginx/editor-moved.conf, nginx/editor.conf, Dockerfile.frontend, docker-compose.editor-origin.yml, scripts/test/editor-origin.test.mjs
**AC:** MS-3 (to be assigned): with the overlay the editor answers only on its own host, that host answers nothing else, and the platform's `/editor/` is the move page.
**Risk:** risk
**Security-sensitive:** yes
**Rollback:** remove the overlay from `COMPOSE_FILE` and run `docker compose up -d`; no data changes on either side.

**Goal:** `EDITOR_ORIGIN` renders a second server block; unset renders nothing.

**Scope:**
- IN, `16-editor-origin.sh` (`set -eu`, `set -f`, style of `10-https-redirect.sh`; outputs overridable for the test: `EDITOR_ORIGIN_CONF` default `/etc/nginx/conf.d/editor-origin.conf`,
  `EDITOR_MOVED_CONF` default `/etc/nginx/editor-moved-target.conf`, `EDITOR_TLS_DIR` default `/etc/nginx/tls`): `rm -f` both outputs first; blank → exit 0. The value must match
  `^https?://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?$`, hold no newline; `http` only for `localhost` or `*.localhost`; not all digits and dots; host not the host of `LTI_PUBLIC_URL`. Otherwise one line
  on stderr naming `EDITOR_ORIGIN`, exit 1, no output file. Certificate: `editor-cert.pem` + `editor-key.pem` when both are readable, else `cert.pem` + `key.pem`.
- Rendered `editor-origin.conf`: one `server { listen 80; listen 443 ssl; server_name <host>; ssl_certificate …; ssl_certificate_key …; ssl_protocols TLSv1.2 TLSv1.3; include /etc/nginx/https-redirect.conf;
  include /etc/nginx/editor-app/*.conf; location = / { return 302 /editor/; } location / { return 404; } }`. Rendered `editor-moved-target.conf`: `set $vl_editor_url "<origin>/editor/";`.
- IN, `editor-moved.conf`: `location = /editor { return 302 $scheme://$http_host/editor/; }`; `location = /editor/moved.json` (`include /etc/nginx/editor-moved-target.conf; default_type application/json;`
  `return 200 '{"editor":"$vl_editor_url"}';`); `location ^~ /editor/` with the resolver and upstream variable of `editor.conf`, `rewrite ^/editor/(moved\.js|moved\.css)$ /moved/$1 break;` then
  `rewrite ^ /moved/index.html break;`, `proxy_hide_header` for `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Cache-Control`, and its own headers: the `/moved/` CSP of Phase 3, `no-cache`, `nosniff`,
  `Referrer-Policy "no-referrer"`, `X-Frame-Options "DENY"`, `Cross-Origin-Opener-Policy "same-origin"`. Both locations carry the headers. No `sub_filter`, no `csp-editor.conf`.
- IN, `editor.conf`, inside `location ^~ /editor/`: the same four `proxy_hide_header` lines (Phase 3's headers must not double) and `add_header Strict-Transport-Security $sts always;`,
  `add_header Origin-Agent-Cluster "?1" always;`. Header comment: same origin only without the overlay. Nonce, `sub_filter` and includes stay.
- IN, `docker-compose.editor-origin.yml`, `frontend` only: `environment` `EDITOR_ORIGIN: ${EDITOR_ORIGIN:?EDITOR_ORIGIN is required by docker-compose.editor-origin.yml}`, `LTI_PUBLIC_URL: ${LTI_PUBLIC_URL:-}`;
  `volumes` `./nginx/editor-moved.conf:/etc/nginx/server.d/editor.conf:ro` (replaces the mount of the same target) and `./nginx/editor.conf:/etc/nginx/editor-app/editor.conf:ro`.
- IN, `Dockerfile.frontend`: `COPY --chmod=0755 nginx/16-editor-origin.sh /docker-entrypoint.d/16-editor-origin.sh` with a comment, after the `15-` line.
- OUT: everything in Constraints; `csp-editor.conf`; CORS; the e2e harness.

**Edge cases:** a container restarted after `EDITOR_ORIGIN` was removed (stale file deleted); overlay without `docker-compose.editor.yml` (the wildcard include matches nothing → 404); a port in the
origin (kept in the address, not in `server_name`); trailing slash or upper case (refused, the message shows the expected form).

**Done when** (`editor-origin.test.mjs`; runs the script with `sh` and temp outputs, returns early without `sh`; the rest are file tests):
- [ ] DW-4.1: unset and blank: exit 0, no file, and a pre-existing output is removed.
- [ ] DW-4.2: `https://editor.example.edu` and `http://editor.localhost:8044` render `server_name editor.example.edu;` / `editor.localhost;` and the target `…/editor/` with the port kept.
- [ ] DW-4.3 (dirty): `http://editor.example.edu`, `https://10.0.0.5`, `https://e.test/`, `https://E.test`, `https://e.test; return 200`, `https://e.test"`, `*`, `javascript:x`, a two-line value, and the host of
  `LTI_PUBLIC_URL`: exit 1, `EDITOR_ORIGIN` in stderr, no file.
- [ ] DW-4.4: the rendered server has exactly the directives above: no `proxy_pass`, `alias`, `root`, `/api/`, `csp.conf`; `location / { return 404; }` present; the separate certificate pair is used only when both files exist.
- [ ] DW-4.5: `editor-moved.conf`: no `blob:`, `nonce`, `unsafe-`, `sub_filter`, `csp-editor`; every `location` block that answers a body has the CSP and `nosniff`.
- [ ] DW-4.6: `editor.conf` keeps the `sub_filter` line and `include /etc/nginx/csp-editor.conf;`; the overlay mounts exactly the two files and publishes no port; the Dockerfile copies the script with `--chmod=0755`.
- [ ] DW-4.7: `npm run test:scripts` and `cd backend && npm run test:unit` as green as on the base.
- [ ] DW-4.8 (by hand when Docker is on, else recorded as "not run"): stack with `EDITOR_ORIGIN=http://editor.localhost:8044`: `nginx -t`; `/editor/` on the editor host 200 with a nonce, `/api/health`, `/scenarios/x`, `/` deep path there
  404/404/404; the platform's `/editor/` is the move page and `/editor/moved.json` names the address; `editor-csp.spec.ts` green on its harness.
**Done when (command):** `npm run test:scripts`

### Phase 5: Self-host guide and settings (C4r17c3)
**Skills:** code-foundations:code-clarity-and-docs
**Model:** sonnet
**Gate:** Minimal
**Depends on:** Phase 4
**File scope:** virtual-lab: docs/self-host.md, .env.example, Readme.md, CLAUDE.md, scripts/test/editor-origin-doc.test.mjs
**AC:** MS-3 (to be assigned): an administrator can move the editor to a subdomain, and knows what stays behind and what is unsafe without it.
**Risk:** normal

**Goal:** the switch and its limits are written down.

**Scope:**
- IN, `self-host.md`, a `### Редактор на власному піддомені (рекомендовано)` at the end of «Редактор сценаріїв», plain `docker compose` commands only (no `-f`): DNS record; certificate SAN or `editor-cert.pem`/`editor-key.pem`;
  `EDITOR_ORIGIN` and the four-file `COMPOSE_FILE` (with the Windows `;` form); the own-TLS-proxy case (`Host`, `X-Forwarded-Proto`); local try-out `http://editor.localhost:8044`; what authors see at the old address, saving each project
  as `.zip` and importing it, reopening disk folders, settings and recent list not carried over; "do not clear site data before that"; how to go back; and, for an installation without a subdomain: `/editor/`
  shares the catalog's origin, open only trusted projects, sign in to `/admin` in another browser profile, no publishing from the editor.
- IN, `.env.example`: one commented block `# EDITOR_ORIGIN=https://editor.example.edu` (two comment lines above) before the LTI block; no active line.
- IN, `Readme.md` (CSP section, one bullet) and `CLAUDE.md` (the "Residual risk" sentence and the `/editor/` bullet): the overlay removes it; still true without the overlay; the publish key is never entered on the editor's origin (research D8).
- OUT: «Що нового» (pinned), `docs/publish-api.md`, the HTTPS section, the Windows section.

**Edge cases:** the file ends of `.env.example` (no change of its last line or newline).

**Done when:**
- [ ] DW-5.1: inside «Редактор сценаріїв» the new heading exists, names `docker-compose.editor-origin.yml`, `EDITOR_ORIGIN`, `.zip`, `X-Forwarded-Proto`, `editor.localhost`, and contains no `-f docker-compose`.
- [ ] DW-5.2: `.env.example` has `EDITOR_ORIGIN` only on a line starting with `#`; `LTI_PUBLIC_URL` comes after it.
- [ ] DW-5.3 (dirty): the test's section slicer throws on a missing heading instead of matching the whole file.
- [ ] DW-5.4: every test of research fact 12 green (`npm run test:scripts`).
**Done when (command):** `npm run test:scripts`

### Phase 6: No publish key in the editor (C4r17c4)
**Skills:** none -- one source guard, no product code
**Model:** sonnet
**Gate:** Minimal
**Depends on:** none
**File scope:** WebEngineTSEditor: app/e2e/lib/no-publish-key.test.mjs
**AC:** MS-3 (to be assigned): no code in the editor can hold, send or store a publish key.
**Risk:** normal

**Goal:** research D8 and decision #34 are held by a frozen test.

**Scope:**
- IN: an exported function `findKeyCode(text)` returning the matched names, and a test that runs it over every `.ts` and `.html` under `app/src`. It matches: `vlk_`, `adminToken`, the whole word `Bearer`, a quoted `Authorization`, `/api/scenarios`, `/api/auth`, `credentials: 'include'`.
- OUT: product code.

**Edge cases:** generated or binary files (only `.ts`, `.html`); text in comments also counts.

**Done when:**
- [ ] DW-6.1: no match in `app/src` (passes on the base: it pins the decision, say so in the commit body).
- [ ] DW-6.2 (dirty): `findKeyCode` reports each of the seven patterns in a fixture string, and nothing for ordinary code such as `const author = 1; bearerOf(x)`.
**Done when (command):** `cd app && node --test e2e/lib/no-publish-key.test.mjs`

---
## Test Coverage
**Level:** 100% of `project-archive.ts`, the renderer script and the source guards; UI by checks; nginx behaviour by DW-4.8 when Docker is on.
## Test Plan
- [ ] Unit: DW-1.1–1.5, 6.1–6.2. Source and render: DW-3.1–3.2, 4.1–4.6, 5.1–5.3. Checks: DW-2.1–2.6, 3.3–3.5.
- [ ] Must fail on the base: Phases 1, 3, 4, 5 entirely; DW-2.1–2.5.
- [ ] Integration: the archive saved by the move page (DW-3.3) is imported by Phase 2's check builder (`packArchive` is the same module).
- [ ] Manual (owner, at switch-on): old address → save → new address → import, in Chrome and Firefox; `/admin` sign-in is not visible to a script on the editor host.

## Assumptions
| Assumption | Confidence | Verify Before Phase | Fallback If Wrong |
|---|---|---|---|
| `proxy_pass $variable` sends the URI changed by `rewrite … break` | high (nginx docs) | 4 (DW-4.8) | `proxy_pass http://$host_var$uri` |
| `ng build` tolerates `src/moved/moved.ts`, which the app does not import (the tsconfig glob includes it) | medium | 3 (`npx ng build` by the verifier) | a warning is accepted; an error → move it to `app/moved/moved.ts` and drop it from the type check, recorded |
| C4r17 Phase 4 exports `trust.importTitle` / `trust.importMessage` / `trust.run` keys and `isScriptPath` | high (its plan) | 2 | stop: predecessor not landed |
| compose merges volumes by container path | high (`docker-compose.restore.yml` relies on it) | 4 | stop, report |

## Decision Log
| Decision | Alternatives Considered | Rationale | Phase |
|---|---|---|---|
| opt-in overlay, validated env | edit `nginx.conf`; forced split | D1, D2: pins and hosts without DNS | 4 |
| file hand-over, nothing deleted | frame, `postMessage`, redirect | D5: works everywhere, reversible | 2, 3 |
| stored-only archive | inflate, library | D6 | 1 |
| key never on the editor's origin | key in memory; CORS | D8: same realm as project scripts | 6 |

---
## Notes
- **Serial files:** `commands.service.ts`, `project.service.ts`, `project-store.ts`, `en.ts`/`uk.ts`: C4r11 → C4r16 → C4r17 → C4r17a → Phase 2. `editor.conf`: C4r17 P5, then Phase 4. `docs/self-host.md`: HO1i, then Phase 5. `Dockerfile` (editor), `docker/nginx.conf`,
  `Dockerfile.frontend`: no other open row known (N1 and OPS1 may name nginx files: look before starting).
- Phases 1, 3 (after 1) and 6 can be built now; Phase 4 must land **after** Phases 2 and 3 are in the deployed editor build, or old projects have no way in.
- Blocked: test guard — nonce, `sub_filter`, font hosts (C4r17b), «Що нового», making the split the default.
- B7 must not be started on its card item 5 as written: research D8 replaces it.
- Deploy is the owner's: DNS, certificate SAN, `EDITOR_ORIGIN`, `COMPOSE_FILE`. Already open editor tabs fail on the next lazy chunk after the switch; unsaved work is in the project's recovery copy.
