# Research: C4r17c — the editor on its own origin

**One line:** an opt-in overlay serves the editor only on `EDITOR_ORIGIN` (a subdomain), the old `/editor/` becomes a page that runs no project
code and hands every browser project over as a file, and the publish key never enters the editor's realm at all.
**Date:** 2026-11-30. **Status:** confirmed (OWNER-DECISIONS #34: subdomain; checkpoints delegated).
**Base read:** virtual-lab `9ded4f5`, WebEngineTSEditor `14e00ec` (`ms/2`). Read only: no Docker, no browser. `VL/` = virtual-lab, `ED/` = WebEngineTSEditor.

## Facts: today
1. `VL/docker-compose.editor.yml` mounts `nginx/editor.conf` into `/etc/nginx/server.d/`, which `nginx.conf` includes **inside** its only `server` block
   (`server_name _`, listens 80 and 443). Same origin as the catalog on purpose (`editor.conf:8-9`). `conf.d/*.conf` is http level; `default.conf`
   sorts first and so stays the default server for unknown hosts.
2. **There is no link and no auth flow between catalog and editor today:** nothing in `VL/frontend/src` names `/editor/`; `ED/app/src` calls no `/api/`,
   holds no token and no `Authorization`. B7 will be the first. So the split breaks no existing flow.
3. What the split takes away from project code: `sessionStorage.adminToken`, same-origin `/api/`, scripting a catalog window. `lti_session` is host-only
   (no `Domain`, `backend/lti/http.js:57-59`), so it is not sent to the editor host; the platform's `sameOriginOnly` (`backend/lti/index.js:194-201`)
   refuses the editor's `Origin` and `Sec-Fetch-Site: same-site`.
4. **What it does not take away:** a script the author agreed to run still shares the realm with the editor itself. Other projects, remembered folders and
   **anything the editor stores** stay readable. **The row is wrong here:** on its own origin the editor still cannot keep a publish key out of project
   scripts' reach, neither stored nor typed into an editor dialog. B7 card item 5 ("remember on this computer") stays unsafe after C4r17c.
5. A subdomain is the same *site*: `SameSite` gives nothing between the two, and editor code can set a cookie for the parent domain (`Domain=example.edu`)
   that the platform receives as `lti_session`. Today's same-origin editor can do the same, so nothing gets worse.
6. OPFS, IndexedDB (`wets-editor`: recents with folder handles) and `localStorage` (settings, layout) belong to an origin: **all are left behind.** Disk
   projects only need *Open folder…* again. Browser projects (`projects/<id>/`, `ED/.../project-store.ts`) exist nowhere else: for Firefox and Safari
   authors that is every project.
7. The editor cannot export or import a project (no ZIP code in `app/src`). Node 24 and the gate's `tsc` cover a pure module (`tsconfig.app.json`
   includes `src/**/*.ts`). `esbuild` 0.25.4 is installed through `@angular/build`.
8. `createWritable`, OPFS and the picker need a secure context: an `http://` editor origin works only on `localhost` / `*.localhost`.
9. The image's self-signed certificate already covers `localhost` and `*.localhost` (`nginx/make-cert.mjs`). Production mounts one `cert.pem`/`key.pem`
   pair as a folder over `/etc/nginx/tls` (`docs/self-host.md`, "Власний (production) сертифікат").
10. `10-https-redirect.sh` renders an include that redirects to `$host`, so it is correct for a second host without a change.
11. The standalone editor container sends no headers (`ED/docker/nginx.conf`); `ng serve` at :4200 is already its own origin. `install.ps1` does not mention
    the editor; `selfhost-check --editor` uses only `docker-compose.editor.yml` + its selfcheck overlay.
12. **Pins that cannot be edited** (all keep passing with the design below, because `nginx.conf`, `csp.conf`, `docker-compose.yml`, `docker-compose.editor.yml`,
    `docker-compose.https.yml`, `selfhost-check.mjs` and `install.ps1` are not touched):
    - nginx: `VL/backend/test/unit/{csp-conf,nginx-forwarded-proto,nginx-lti-frame,trust-proxy}.test.js`, `VL/scripts/test/{https-redirect,https-redirect-blank}.test.mjs`
      (also read `Dockerfile.frontend`), `VL/e2e/tests/{csp,editor-csp,player-serving,compression,streaming,ktx2}.spec.ts`, `VL/e2e/editor-csp-harness/*`
      (mounts `editor.conf` and `csp-editor.conf`; pins nonce and font host).
    - compose/.env: `VL/scripts/test/{selfhost-check,selfhost-editor,selfhost-interrupt,selfhost-incontainer-verify,selfhost-restore,compose-backup-dir}.test.mjs`,
      `install-windows*.test.mjs` (read `.env.example`; a commented line changes nothing).
    - docs: `VL/scripts/test/selfhost-doc*.test.mjs`, `selfhost-incontainer-doc`, `verify-backup-docs*`, `install-windows-doc`, `install-windows-findings`. In
      «Редактор сценаріїв» `COMPOSE_FILE=` comes before any `-f docker-compose`, and a `-f` line without the https overlay needs «без HTTPS» above it.
    - editor: `ED/app/e2e/run.mjs:2778` clicks `button.start-action:not(.primary)` in strict mode: a new start-screen button must **not** carry `start-action`.
13. Blocked by those pins: the nonce, `sub_filter` and Google font hosts (C4r17b); a «Що нового» entry; a change of the same-origin default.

## Options compared
| Question | Chosen | Rejected because |
|---|---|---|
| carry projects over | page on the old origin saves a `.zip`, the editor imports it | hidden frame or `postMessage`: cross-origin trust, COOP, storage partitioning when the hosts are not same-site; folder copy: Chromium only |
| what stays at the old `/editor/` | a static page with no `blob:` and no project code | redirect: projects lost; the full editor: the hole stays |
| how the host is chosen | `EDITOR_ORIGIN`, validated, rendered at container start | editing `nginx.conf` (pins); nginx templates (no validation) |
| default | same origin as today, split is opt-in | forced split: a host without DNS and certificate would lose its editor |

## Decisions
- **D1** New overlay `docker-compose.editor-origin.yml`, stacked after `docker-compose.editor.yml`. Without it everything is byte-for-byte as today.
- **D2** `EDITOR_ORIGIN` = `https://host[:port]`, or `http://` only for `localhost` / `*.localhost` (fact 8). Anything else, an IP address, or the host of
  `LTI_PUBLIC_URL` stops the container with a message (a wrong value would hide the platform). Pattern of `15-lti-frame-ancestors.sh`.
- **D3** The editor host serves `/editor/` and nothing else: no `/api/`, `/scenarios/`, `/a/`, `/player/`, no SPA fallback → 404. It reuses `editor.conf` and
  `csp-editor.conf` unchanged in meaning (`'self'` is now the editor's origin). No CORS is opened.
- **D4** TLS: the same certificate, whose SAN must include the editor host (or a wildcard); a separate pair `editor-cert.pem`/`editor-key.pem` in the same
  folder wins when present. Behind the admin's own TLS proxy: a second host that forwards `Host` and `X-Forwarded-Proto`.
- **D5** Old `/editor/`: the move page, from the editor image (`/moved/`, that repo owns the storage layout), strict CSP. It lists browser projects, saves each
  as `.zip`, links to the new address and **deletes nothing**. It stays for good. With no browser project it forwards by itself.
- **D6** Archive = plain ZIP, *stored* entries only, project files at the root, `.editor/` included. Import refuses compressed entries, unsafe paths, zip64, size
  and count excess, a bad CRC, a missing `scenario.meta.json`; writes into a fresh store id, removes it again on any failure; asks before importing
  scripts (C4r17 D9). Rejected: inflating (bombs); a library (no new dependency).
- **D7** The import button is on the start screen for every installation: it is also the way back, and works with no subdomain.
- **D8 Publish key (stronger than decision #34, follows from fact 4):** the key is **never entered, received or stored on the editor's origin.** B7's Publish hands the
  ZIP to a page of the *platform* origin, where the person signs in and confirms. Until then: *Build* → ZIP → `/admin` upload. Rejected: a key in editor
  memory (patched `fetch` or a drawn dialog takes it); CORS on the publish API for the editor origin. A frozen source guard (Phase 6) holds this.
- **D9** Same-origin mode stays for self-hosts without a subdomain, documented as "only for projects you trust; the catalog is not isolated", and B7's Publish must
  not be offered there (an editor page could script a same-origin platform page). Own port instead of subdomain: refused, owner chose subdomain.
- **D10** The standalone container sends the same CSP itself; the platform's nginx hides the upstream copy, so one policy applies there.
- **D11** Split: c1 = Phases 1–2 (Ed), c2 = Phase 3 (Ed), c3 = Phases 4–5 (P), c4 = Phase 6 (Ed, can land now). Order c1 → c2 → c3: the way out exists before
  the door closes. The overlay is switched on in production by the owner's deploy (DNS record, certificate), never by a builder.

## Still open
- Owner, at switch-on: the host name, DNS record, certificate SAN. Nothing blocks building.
- Proposed row **C4r17e** (P, S, not a predecessor): LTI cookies with the `__Host-` prefix (fact 5). Existing LTI tests pin the names → likely test guard.
- B7 card item 5 must be rewritten to D8 by the lead.
