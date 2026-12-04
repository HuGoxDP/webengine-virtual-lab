# BH1-Ed4 plan: duplicate, preferences, browser projects

**Status:** ready. **Date:** 2026-12-03. **Size:** M. **Risk:** normal. **Spec:** MS-3 AC-34. No engine tarball change; new check files only under `app/e2e/checks/`.
Hub: `commands.service.ts` (BH1-Ed3, BH1-DEd). `project.service.ts`: no other MS-3 row writes it.

## Phase 1: duplicate keeps the local pose
**File scope:** `app/src/app/services/commands.service.ts`
**AC:** AC-34 (1). **Risk:** normal.
Steps: in `duplicate()` replace `copy.transform.parent = go.transform.parent` with `copy.transform.setParent(go.transform.parent, false)`.
New check `app/e2e/checks/BH1Ed4a.mjs` (model on `checks/C4r12a.mjs`): parent at x=10, rotY 90, scale 2; child local x=1; Ctrl+D the child; assert the copy has the same parent and the same local position, rotation and scale.
**Done when:** `cd app && npx tsc -p tsconfig.json`; `MSYS_NO_PATHCONV=1 npx ng build --base-href /editor/`; `node e2e/checks/BH1Ed4a.mjs <url>` exits 0.
- [ ] DW-1.1 copy local pose equals the original's under a transformed parent
- [ ] DW-1.2 root-level duplicate unchanged

## Phase 2: snap preferences persist and reset
**File scope:** `app/src/app/services/settings.service.ts`
**AC:** AC-34 (2). **Risk:** normal.
Steps: in `_apply` add `this.rotateSnap.set(s.rotateSnap); this.scaleSnap.set(s.scaleSnap);`. Check the constructor path goes through `_apply(_load())`; otherwise apply there too.
New check `app/e2e/checks/BH1Ed4b.mjs`: seed the settings localStorage key with rotateSnap 30, scaleSnap 0.5, load; assert the Preferences inputs show them; Reset; assert 15 and 0.1.
**Done when:** tsc clean; build; `node e2e/checks/BH1Ed4b.mjs <url>` exits 0.
- [ ] DW-2.1 reload restores 30 and 0.5
- [ ] DW-2.2 Reset gives 15 and 0.1

## Phase 3: browser projects never orphaned; tree root name
**File scope:** `app/src/app/services/project.service.ts`, the i18n strings file (`grep -rn "proj.invalidName" app/src` to find it; add uk and en keys for the confirm), the OPFS store file for a folder-removal method if absent.
**AC:** AC-34 (3), (4). **Risk:** normal.
Steps:
1. `_scan` (:419): `{ name: this.name() || store.name, path: '', depth: 0 }`.
2. Helper `_keep(sorted)` used by `_remember` (:497) and `_rememberOpfs` (:521): beyond MAX_RECENTS drop only the oldest `kind !== 'browser'` rows; browser rows are never evicted by count.
3. `forgetRecent(id)`: for a browser row, `await dialog.confirm({danger:true,...})` (inject DialogService); declined returns; accepted removes the OPFS folder, then the IDB row and the signal entry. Disk rows unchanged.
New check `app/e2e/checks/BH1Ed4c.mjs` (logic of repros `Ed2-services-library-r1-5.mjs` and `-r1-6.mjs`): create 11 browser projects; all 11 listed; remove one: confirm shown, cancel keeps it, accept removes it from the list and from OPFS (`navigator.storage.getDirectory()` has no such folder); open a browser project: tree root label equals its name, not a UUID.
**Done when:** tsc clean; build; `node e2e/checks/BH1Ed4c.mjs <url>` exits 0.
- [ ] DW-3.1 eviction never orphans a browser project
- [ ] DW-3.2 remove asks, then deletes the folder
- [ ] DW-3.3 root row shows the name

## Phase 4: Integrator
tsc, production build, `node e2e/run.mjs <url>` inside `editor-e2e.lock` (U-7), plus the three new checks.
- [ ] DW-4.1 run.mjs green

Parallelism: phases 1, 2, 3 touch different files and run in parallel.
