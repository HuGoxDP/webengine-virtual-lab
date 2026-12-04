# Plan: P4b — serve, mount and back up extra engines (nginx, compose, images)

**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 1
**Check-ins:** quiet
**Size:** M, two phases of about 170 and 120 changed lines
**Base:** virtual-lab `ms/2` `9ded4f5`

## Context
**Problem:** engines imported by P4a are on no volume, are served by nothing and are in no backup. **Success:** exactly three names per engine are reachable, each with its right headers; the backend can write the volume; a restore brings the engines back. Research: `code-foundations/P4a/research.md` facts 5 to 8, D4, D8, D9.

## Constraints
- New test files only; they read the files as text (pattern of `backend/test/unit/csp-conf.test.js`). No Docker needed.
- The `/player/` block must still contain `return 404`; the two exact player locations from the engine snippet stay untouched; the existing text of `location ^~ /engine/` stays, one line is added.
- Not touched: `docker-compose.https.yml`, `docker-compose.editor.yml`, `lti-demo/**`, `install.ps1`, `docs/self-host.md`, `backup/restore.mjs`, `backup/verify-backup.mjs`.

## Chosen Approach
Image first, then a named location that serves one file name from the volume; nested regex locations for the player. **Fallback:** remove the two blocks; every item then plays on the default engine.

## Rejected Approaches
- **A whole-volume fallback:** serves `player.html` with no sandbox header (research D8).
- **`always` on the fallback's Cache-Control:** a 404 cached for a year.

## Implementation Phases

### Phase 1: nginx
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** virtual-lab: nginx/nginx.conf, backend/test/unit/engine-nginx.test.js
**AC:** MS-3 (to be assigned): from the engines volume nginx serves only the bundle, `player.html` with the sandbox CSP and `player.js`; every other path under it is 404 and no 404 from it is immutable.
**Risk:** risk
**Security-sensitive:** yes

**Goal:** the imported files are reachable with the right headers and nothing else is.
**Scope:**
- IN: `try_files $uri @engines;` as the last line of `location ^~ /engine/`. Right after that block:

```nginx
    location @engines {
        root /srv/engines;
        rewrite ^/engine/([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.]+)?/WebEngineTS\.standalone\.js)$ /$1 break;
        return 404;
        add_header Access-Control-Allow-Origin "*" always;
        add_header Cache-Control "public, max-age=31536000, immutable";
        add_header X-Content-Type-Options "nosniff" always;
        add_header Referrer-Policy       "same-origin" always;
        add_header X-Frame-Options       "SAMEORIGIN" always;
        include /etc/nginx/csp.conf;
    }
```

- `location ^~ /player/` becomes:

```nginx
    location ^~ /player/ {
        location ~ ^/player/(?<player_v>[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.]+)?)/player\.html$ {
            root /srv/engines;
            rewrite ^ /$player_v/player/player.html break;
            add_header Content-Security-Policy "default-src 'none'; script-src $scheme://$http_host blob: 'unsafe-eval'; connect-src $scheme://$http_host blob:; img-src blob:; frame-ancestors 'self'; sandbox allow-scripts allow-pointer-lock" always;
            add_header Access-Control-Allow-Origin "*" always;
            add_header X-Content-Type-Options "nosniff" always;
            add_header Referrer-Policy "no-referrer" always;
            add_header Cache-Control "no-cache" always;
        }
        location ~ ^/player/(?<player_js_v>[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.]+)?)/player\.js$ {
            root /srv/engines;
            rewrite ^ /$player_js_v/player/player.js break;
            add_header Access-Control-Allow-Origin "*" always;
            add_header X-Content-Type-Options "nosniff" always;
            add_header Cache-Control "no-cache" always;
        }
        return 404;
    }
```

- English comments: why only three names, why no `always` on the immutable header, why a nested location.
- OUT: any other location, csp.conf.

**Edge cases:** the image's own `/engine/<default>/` is found first; a missing engine or file is 404, never the SPA shell; `/engine/0.2.0/player/player.html`, anything under `/engine/.import-x/` and `/player/0.2.0/x/player.html` are 404.
**Done when:**
- [ ] DW-1.1: the `/engine/` block has `try_files $uri @engines;`; the `@engines` block has `root /srv/engines;`, the `rewrite` above followed by `return 404;`, ACAO, nosniff, the CSP include, and its Cache-Control line has `immutable` and no `always`.
- [ ] DW-1.2 (dirty): the rewrite's regex, taken from the file and run in JS, matches `/engine/0.2.0/WebEngineTS.standalone.js` and `/engine/0.1.0-local.1/WebEngineTS.standalone.js` and rejects `/engine/0.2.0/player/player.html`, `/engine/0.2.0/../x`, `/engine/../WebEngineTS.standalone.js`, `/engine/.import-a/WebEngineTS.standalone.js`, `/engine/0.2/WebEngineTS.standalone.js`.
- [ ] DW-1.3: the nested html block has the CSP string above, contains `sandbox allow-scripts allow-pointer-lock`, no `allow-same-origin`, no `X-Frame-Options`, no `csp.conf`; when `frontend/node_modules/WebEngineTS/dist/player/player.nginx.conf` exists the CSP value equals the one there (that comparison alone returns early otherwise).
- [ ] DW-1.4 (dirty): both nested regexes run in JS reject `/player/0.2.0/../player.html`, `/player/../player.html`, `/player/0.2/player.html`, `/player/0.2.0/x/player.html`, `/player/0.2.0/player.css`; the `/player/` block still has `return 404;`.
- [ ] DW-1.5: `csp-conf.test.js`, `nginx-lti-frame.test.js` and `nginx-forwarded-proto.test.js` pass unchanged.

**Done when (command):** `cd backend && node --test test/unit/engine-nginx.test.js test/unit/csp-conf.test.js test/unit/nginx-lti-frame.test.js test/unit/nginx-forwarded-proto.test.js`

### Phase 2: volume, ownership, backup, restore
**Skills:** none -- compose, Dockerfile and one list entry; no skill covers config files
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** virtual-lab: docker-compose.yml, docker-compose.scratch.yml, docker-compose.selfcheck.yml, docker-compose.restore.yml, backend/Dockerfile, backup/backup.mjs, docs/backup-restore.md, backend/test/unit/engine-volume.test.js
**AC:** MS-3 (to be assigned): the engines volume is writable by the backend, read-only in nginx, and is part of every backup and restore.
**Risk:** risk

**Goal:** the volume exists in every compose file that needs it and survives a restore.
**Scope:**
- IN `docker-compose.yml`: volume `virtual_lab_engines` (`name: virtual_lab_engines`); backend `- virtual_lab_engines:/srv/engines`; frontend `- virtual_lab_engines:/srv/engines:ro`; backup `- virtual_lab_engines:/volumes/engines:ro`.
- `docker-compose.scratch.yml`: `name: scratch_virtual_lab_engines`; `docker-compose.selfcheck.yml`: `name: vlcheck_engines`; `docker-compose.restore.yml`, service backup: `- virtual_lab_engines:/volumes/engines`.
- `backend/Dockerfile`: `/srv/engines` added to the `mkdir -p` list, to the `chown -R node:node` list and to the comments.
- `backup/backup.mjs`: `,engines:/volumes/engines` appended to the default of `BACKUP_VOLUMES`. `docs/backup-restore.md`: one line `engines.tar.gz` in the directory listing.
- OUT: the rest of `backup/**`, other docs.

**Edge cases:** a backup taken before this row has no `engines.tar.gz` and restores as before (`restore.mjs` follows the manifest); an installation that sets `BACKUP_VOLUMES` itself keeps its list.
**Done when:**
- [ ] DW-2.1: the test reads every `docker-compose*.yml` in the repository root: each file that names `virtual_lab_previews` outside comments names `virtual_lab_engines` the same number of times; base has the four lines above, with `:ro` in frontend and backup and without it in backend; restore has no `:ro`.
- [ ] DW-2.2: the Dockerfile's `mkdir -p` and `chown -R node:node` lines both name `/srv/engines`, before `USER node`.
- [ ] DW-2.3 (dirty): the names in the `BACKUP_VOLUMES` default equal the `/volumes/<name>` mounts of the backup service in `docker-compose.yml` and in `docker-compose.restore.yml`, so neither list can miss a store.

**Done when (command):** `(cd backend && node --test test/unit/engine-volume.test.js) && npm run test:scripts`

## Test Coverage
**Level:** every added line is asserted.

## Test Plan
- [ ] DW-1.*, DW-2.*; both test files fail on the base.
- [ ] Integration: `npm run test:scripts` unchanged and green.
- [ ] Manual (Docker on): after an import, `curl -I` on the bundle, on `/player/<v>/player.html`, on `/engine/<v>/player/player.html` (404) and on a missing version (404 without `immutable`); one backup and restore on the scratch stack brings `/srv/engines` back.

## Assumptions
| Assumption | Confidence | Verify Before Phase | Fallback If Wrong |
|---|---|---|---|
| `rewrite … break` skips the following `return` | high | 1 (manual curl) | a nested regex location inside `/engine/`, like the player's |

## Decision Log
| Decision | Alternatives Considered | Rationale | Phase |
|---|---|---|---|
| Three served names | whole volume | research D8 | 1 |
| Engines in the backup | re-import after restore | research D9 | 2 |

## Notes
- Serial files: `nginx/nginx.conf`, compose files, `backup/backup.mjs` (HO1k edits `restore.mjs` and `verify-backup.mjs`, not this file). Phases may run in parallel. The P4a command needs Phase 2's image. risk (security): `premerge-queue.md`.
