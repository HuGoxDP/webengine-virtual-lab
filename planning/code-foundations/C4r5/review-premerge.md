sha: 5c8230d
repo: WebEngineTSEditor
round: 1
reviewer: claude sonnet (fresh context), high — OWNER-DECISIONS #36 named-file exception (branch c4r5e2e-ac11)
open-blocking: 0
---
Verdict: app/e2e/run.mjs only, +4/-0: after the AC-11 confirm dialog the scenario clicks "Replace" (real label, app/src/app/i18n/en.ts:210 `insp.libraryReplace`, used by commands.service.ts addLibrary), then waits for the error dialog and keeps the existing OK click. The final check (author's existing file survives the failed write, readDisk vs owned) is unchanged; nothing removed or weakened. Merges cleanly onto origin/ms/2 36e510c. Ready for the owner landing with WE_OWNER_OVERRIDE=1.
- [debt] non-blocking app/e2e/run.mjs:~1053 — second `dialogTitle(page).waitFor` can resolve on the still-visible confirm dialog (`.dlg-title` `.last()`); harmless because the OK click auto-waits and the confirm dialog has no OK button; could assert the title text like line ~1008
