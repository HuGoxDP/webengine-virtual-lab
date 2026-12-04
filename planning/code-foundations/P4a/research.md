# Research: P4 — per-scenario engine pinning

**One line:** serve several engine versions side by side and run each scenario on the engine it was built for, with no migration and no version literal in new code.
**Date:** 2026-11-30 (Claude pass, rewritten after the fresh review). **Status:** confirmed. **Base read:** virtual-lab `ms/2` `9ded4f5`.

## Facts
1. One engine only: `frontend/package.json` installs one tarball, `frontend/angular.json` publishes it under one `/engine/<version>`, `player-config.ts:17` names it in `ENGINE_URL`; the player is the fixed `PLAYER_URL` (`player-config.ts:11`).
2. `PlayerHost` copies `playerUrl` and `engineUrl` into `readonly` fields in its **constructor** (`WebEngineTS/src/player/host/PlayerHost.ts`); `load()` cannot change them. A different engine needs a new host.
3. `viewer.component.ts:199` builds the host in `ngAfterViewInit`, **before** the catalog item is fetched, with literal options; it does not use `playerHostOptions`. The test seam is `createPlayerHost` (`:251`). Guarded `viewer-lifecycle.spec.ts` needs: default options after `running` (`:133`), no host without WebGL2 (`:155`), exactly one `dispose` when the view is destroyed during the download (`:212`), during the load (`:220`) and after running.
4. The backend stores `scenarios.manifest_engine_version` and `scenario_versions.engine_version`; upload fills them from `manifest.engineVersion`, a free string of up to 100 characters (`archive-validation.js:32`). Local builds write `0.1.0-local.<ms>`.
5. nginx: `location ^~ /engine/` serves the image; its `immutable` carries `always`, so it also covers 404 answers. `location ^~ /player/ { return 404; }` refuses all but the two exact locations of the engine's `player.nginx.conf`. A regex location nested in a `^~` location is matched, and the parent's `return` is not inherited by it.
6. The player's sandbox has two halves: the CSP header `sandbox allow-scripts allow-pointer-lock` and the origin check in `PlayerRuntime.ts:83`. A `player.html` served under the platform CSP has only the second.
7. `backend/Dockerfile:22-24` creates and chowns `/srv/archives`, `/srv/previews`, `/srv/lti`; the process runs as `node`. A volume whose mountpoint is not created there is root-owned, and a write fails with `EACCES`.
8. Volumes: base compose (backend, frontend, backup), renamed in `scratch` and `selfcheck`; `restore` only remounts the **backup** service's volumes read-write. `backup/backup.mjs:38` hard-codes the backed-up list; `restore.mjs` follows the backup's own manifest, so a backup without a new volume still restores. `lti-demo/docker-compose.yml` has its own volumes (no previews either).
9. System `tar`: `-tzf` prints names, not types; GNU tar (Git Bash) reads `C:\x.tgz` as a remote host ("Cannot connect to C", reproduced); BusyBox tar runs in the image. The engine's `dist` is about 17 MB in 13 files and contains `WebEngineTS.standalone.js`, `player/player.html`, `player/player.js`.
10. `fs.mkdtemp` makes a `0700` directory that nginx workers cannot read; `fs.mkdir` gives `0755`.
11. Renaming a directory over a non-empty directory fails (`ENOTEMPTY`; on Windows `EPERM`, reproduced). `rename` updates `ctime` and keeps `mtime` (reproduced).
12. `storage-admin.js`: `GC_MIN_AGE_MS = Number(...)`; a garbage value is `NaN`, every `mtime > NaN` is false, so nothing is protected. `describe` samples `sha256`, which engines do not have. Dry run is the default (`dryRun !== false`); the sweep is audited as `storage.gc`.
13. Guarded pair: `player-config.spec.ts:29` wants the installed version in `ENGINE_URL`, `viewer-lifecycle.spec.ts:136` wants the literal.

## Decisions
- **D1 No migration.** The engine is resolved per request from the `engine_version` columns and the engines on disk. Rejected: a stored pin (stale after a re-upload).
- **D2 Extra engines live in volume `virtual_lab_engines` at `/srv/engines/<version>/`**; the image keeps its own engine. Rejected: one npm alias per version, a runtime download.
- **D3 Resolution:** same MAJOR.MINOR and PATCH at least the built-for PATCH; highest PATCH wins; on equal PATCH no suffix beats a suffix, then the greater suffix string. None gives `null` and the viewer uses the image default. Rejected: any patch of the minor (downgrades a scenario built for 0.2.4 to an imported 0.2.3).
- **D4 Player from the same tarball** at `/player/<version>/`. Rejected: one shared player.
- **D5 The catalog item gets `engine: {version, engineUrl, playerUrl} | null`.**
- **D6 The tarball is parsed in Node, in memory**, never extracted: `zlib.gunzipSync` with `maxOutputLength`, a small ustar reader that accepts regular files and directories only. Nothing but four named members is kept. Rejected: system `tar` (names without types, so a symlink to `/srv/lti/tool-key.pem` would be published; GNU/BusyBox/bsdtar differences; tests that silently return early).
- **D7 One directory rename publishes an engine** (`.import-<uuid>` on the same volume). Rejected: per-file renames (a crash leaves a half engine that looks installed).
- **D8 nginx serves exactly three names from the volume**: the bundle under `/engine/<v>/`, `player.html` and `player.js` under `/player/<v>/`. Everything else is 404. Rejected: a whole-directory fallback (serves `player.html` without its sandbox header).
- **D9 Engines are backed up** like the other stores. Rejected: "re-import after a restore" (pinned scenarios would silently run on the default engine).
- **D10 The viewer builds the host after the item is known** and replaces it only when the pair of URLs changes.
- **D11 Engine GC moves, re-checks, then removes** (rename into `.trash-<uuid>`, load the references again, restore what became referenced, then `rm`). It refuses to run on partial knowledge: no built-for version at all, an unreadable store, an invalid minimum age. Anything unreferenced is protected while the **newest** engine is younger than the minimum age (players may still hold the URL of the one it replaced). Rejected: `rm -r` in place.
- **D12 No manual pin override**; admin shows the resolved engine and a warning.
- **D13 Removing the `ENGINE_URL` literal** is P4e, blocked by the test guard.

## Still open
- The Basis transcoder stays global. A scenario whose minor is not installed runs on the default and only the admin sees the warning. The admin test run stays on the default engine.
- `lti-demo` gets no engines volume: `/srv/engines` there is the image's empty directory, every item has `engine: null`.
