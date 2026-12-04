# MS-2: U-8 / U-9 deviations by HO1l and HO1k — decision

**Question.** HO1l (`scripts/selfhost-check.mjs`) and HO1k (`backup/verify-backup.mjs`) were review-debt rows outside the MS-2 spec that landed in `ms/2` `6479976`. The close review (Opus, 2026-12-02) found they change behaviour the spec lists as unchanged: U-8 (default run of selfhost-check: `why()` joins stderr+stdout tails, an interrupted `up` no longer runs `docker compose logs --tail 40 backend`, smoke detail appends the error message, teardown text, a new `SELFCHECK_EDITOR_SOURCE` hint, `--editor-source` without `--editor` exits 2) and U-9 (GNU base-256 tar size fields now verify ok instead of "size field is not octal").

**Options.** (a) accept as is; (b) revert the default-run changes to restore U-8/U-9 literally; (c) spec-change — not available, the milestone used its 3 spec-changes (SC-1..SC-3).

**Evidence.** Every change is diagnostic text, stricter argument checking, or accepting a valid tar encoding; none weakens a check or an AC; virtual-lab acceptance at `a0eff40`: 1696 tests PASS including the hidden MS-2 tests (the U-8/U-9 oracles among them).

**Chosen:** (a) accept — the owner delegated the decision to the Claude pass (2026-12-02, "реши сам"). Recorded as an **unchanged-behaviour deviation** in the MS-2 report (not an AC change). DEBT `D-…-cr5`, `-cr6` closed by this record.

**Rollback.** Revert the HO1l/HO1k hunks named above in `scripts/selfhost-check.mjs` and `backup/verify-backup.mjs` (merge `6479976`); the tests they added go with them.

**Process lesson.** Review-debt rows that change behaviour named in a spec's unchanged list must enter the spec's task list (spec-change) before they land, not after.
