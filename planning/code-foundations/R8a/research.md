# Research: R8 — streaming end to end

**One line:** the streamed store exists end to end; what is missing is a cleanup that cannot delete a live object and a publication that is atomic inside the volume.
**Date:** 2026-11-30 (Claude pass, rewritten after the fresh review). **Status:** confirmed. **Base read:** virtual-lab `ms/2` `9ded4f5`, ScenarioCreator `4eaaf2c`.

## Facts
1. "Manifests from SC" is done: `npm run manifest:all` writes `<name>.scenario.json` and a shared `objects/` store.
2. "Where hashed objects live" is answered by the code: `/srv/assets/objects/<2 hex>/<sha256><ext>` shared, manifest at `/srv/assets/<id>.json`, nginx `/a/` (objects immutable, manifests no-cache).
3. The streamed path is opt-in (`?stream=1`); G2 is closed; no measured win, the default stays ZIP.
4. **Where the URLs are.** `import-release-assets.mjs` collects the "holders" of a URL as `manifest.scripts`, `manifest.assets` and every `asset.lods` entry, keeping entries whose `url` is a string. In the shipped solar-system manifest **all 18 assets carry their URL only in `lods[]`, none at asset level**. A cleanup that reads only `asset.url` sees every asset object as an orphan.
5. `storePath(url)` in that script: drop empty, `.` and `..` segments, take the last two, the first must be two hex digits (either case), result `objects/<shard>/<name>`; anything else throws.
6. The engine's manifest may carry `baseUrl` (`StreamingManifest.ts`), which moves where URLs point. The importer does not look at it.
7. The script runs **on the host**. It stages under the OS temp dir and pushes with one `docker compose cp <staging>/. backend:/srv/assets/`: objects and manifests in directory order, each written in place. There is no rename inside the volume. `--stage-only` prints the same command.
8. `main()` runs at import of the script, with `process.exit`, so a test can only spawn it. Existing `import-release-assets.test.js` does, with `--stage-only`, and pins exit code 0 when a **format-refused** manifest stands beside a good one.
9. A missing object or a bad URL is only printed as a problem: the manifest is still staged, pushed and registered, with a URL that does not resolve. `manifest.id` is used as a file name unchecked (`../x` would leave the staging directory). Objects are copied while the list is walked, so a manifest refused later leaves objects behind.
10. **Times.** `copyFile` on Windows keeps the source `mtime` (reproduced) and `docker cp` keeps the `mtime` of what it copies, so an object imported a minute ago can look a year old. `ctime` is set by the copy and by `rename` (reproduced) and cannot be set by a program, so "age" is the larger of both.
11. `/srv/assets` is not created in `backend/Dockerfile`, so the volume is root-owned, and `docker compose cp` writes root-owned directories. The API runs as `node`: it can read the store, not delete from it.
12. `docker compose exec -u root backend node scripts/<x>` runs inside the volume's file system, with the container's environment, so it can rename, remove and query the database.
13. `scenarios.manifest_url` (up to 300 characters) is set by a moderator or by the importer to `/a/<id>.json`.
14. The API's age limit is `Number(process.env.GC_MIN_AGE_MS || 3600000)`: a garbage value gives `NaN` and protects nothing.

## Decisions
- **D1 Objects stay content-addressed and shared; manifests are the reference list.** Rejected: a `scenario_assets` table.
- **D2 One home for the holder list and for `storePath`:** `backend/asset-manifest.js`, moved **literally** out of the import script, used by the importer, the publisher and the cleanup. Rejected: a second copy in the cleanup (it drifts, and drift deletes files).
- **D3 A wide reference set:** holders plus every `<2 hex>/<64 hex>.<ext>` found in the raw manifest text. Too many references keep a file; too few delete one.
- **D4 Fail closed.** The cleanup refuses as a whole (`AssetGcUnsafe`) on: an unreadable or unparsable manifest, a holder URL `storePath` does not accept, a manifest shape it does not know, `baseUrl`, no manifest, manifests that reference nothing, a catalog `manifest_url` under `/a/` whose file is absent or whose form is unknown, an unknown directory in the store, an invalid minimum age. Rejected: skipping what it does not understand.
- **D5 Age:** the larger of `mtime` and `ctime`; and nothing is removed while **any** manifest is younger than the minimum age, because a student may still stream the manifest it replaced.
- **D6 Deleting is a command, not a route:** `gc-assets.mjs`, run with `exec -u root`, dry run unless `--delete`. The API only reports. Rejected: a route (fact 11), making the API process root, re-owning the volume at start.
- **D7 Lock:** publishing and deleting take `/srv/assets/.lock` (`mkdir`); a left-over lock is never broken automatically.
- **D8 Move, re-check, remove** into `.trash-<uuid>`, with recovery of a left-over trash at the next run.
- **D9 Publishing happens inside the container:** `cp` into `.import-<uuid>`, then `publish-assets.mjs` verifies hashes, renames objects, then manifests. An object that exists is renamed over with the same bytes, which also refreshes its age. Rejected: two `docker compose cp` calls (writes in place, not atomic).
- **D10 A manifest with a missing object, a bad URL, `baseUrl` or a bad id is refused whole**, nothing of it is staged, the others go on, and the exit code is 1. A format refusal keeps exit code 0 (pinned, fact 8).
- **D11 Viewer policy unchanged** (`?stream=1`). Streaming is not in the P2 offline scope.

## Still open
- An admin UI line for the streamed store; an authenticated manifest upload. Both later.
- `.import-<uuid>` and `.trash-<uuid>` are readable under `/a/`; their content is public by design.
