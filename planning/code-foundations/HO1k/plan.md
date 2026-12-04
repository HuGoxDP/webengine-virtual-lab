# Plan: HO1k — backup/restore correctness: marker gate, base-256 sizes, cmd.exe hint

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. The cmd.exe line is printed only when the name contains no `"`; add that test case.
> 2. Only Phase 2 waits for HO1e2 (`backup/verify-backup.mjs`); Phase 1 (`backup/restore.mjs`) may start at once.
> 3. Size parity of the sync and stream paths is claimed for the size field only: `gunzipSync` cannot hold archives above the Buffer limit, the CLI uses the stream path.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 1
**Check-ins:** quiet
**Size:** S (about 60 non-test lines). **Base:** `ms/2` after HO1e2 has landed (same file `backup/verify-backup.mjs`). Covers DEBT -46, -59, -47, -69. Research: `code-foundations/HO1k/research.md`.
---
## Context
**Problem:** restore accepts a backup whose marker is a directory; the verifier rejects valid tars with ≥ 8 GiB members; the restore hint breaks in cmd.exe.
**Success:** each fixed; results for every other input unchanged.

## Constraints
- Test guard: no existing test (including `backup/restore.test.mjs` and `scripts/test/restore-hint-quoting.test.mjs`) edited. New files only: `scripts/test/restore-marker-gate.test.mjs`, `scripts/test/restore-hint-cmd.test.mjs`, `scripts/test/verify-backup-base256.test.mjs`. No skip/todo; no date/version pins; no 8 GiB buffers.
- `verifyBackup`/`verifyBackupStream` results unchanged except for base-256 sizes.
- `restore.mjs` runs at import: tests spawn it with `BACKUP_DIR` set to a temp dir.

## Implementation Phases

### Phase 1: Restore gate and hint (-46, -59, -69)
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** virtual-lab: backup/restore.mjs, scripts/test/restore-marker-gate.test.mjs, scripts/test/restore-hint-cmd.test.mjs
**AC:** MS-3 (to be assigned): restore refuses a backup whose `verified` is not a regular file, and the hint for a name with spaces carries a cmd.exe line.
**Risk:** normal

**Goal:** the gate matches what the verifier writes; the hint can be pasted on Windows.

**Scope:**
- IN: a local `const isFile = (p) => { try { return statSync(p).isFile(); } catch { return false; } }` (`statSync` already imported) replaces `existsSync(join(dir, "verified"))` in the gate. When the path exists but is not a file, the first stderr line is `restore: ${name}/verified is not a regular file — an unverified backup is not a restore target`; the two hint lines follow unchanged. After them, when `shellQuote(name) !== name`, print `  (cmd.exe: write the name in double quotes: "${name}")`.
- OUT: `verify-backup.mjs`, the dry-run and restore body, `backup.mjs`.

**Edge cases:** `verified` as a directory exits 1; a symlink to a file passes; a dangling symlink exits 1; a plain timestamp name prints exactly the base lines.

**Done when:**
- [ ] DW-1.1: a temp backup dir with a `verified/` directory; spawn `restore.mjs <name>` → exit 1 and stderr contains `is not a regular file`; fails on base.
- [ ] DW-1.2 (dirty): an empty-file marker with a valid manifest and dump reaches the dry-run output (exit 0).
- [ ] DW-1.3: name `2026 11 25` → stderr contains `(cmd.exe: write the name in double quotes: "2026 11 25")`; a plain name → no `cmd.exe` in stderr; fails on base.
- [ ] DW-1.4: `scripts/test/restore-hint-quoting.test.mjs` unchanged and green.
**Done when (command):** `node --test scripts/test/restore-marker-gate.test.mjs scripts/test/restore-hint-cmd.test.mjs scripts/test/restore-hint-quoting.test.mjs`

**Difficulty:** LOW · **Uncertainty:** low.

### Phase 2: GNU base-256 sizes (-47)
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** virtual-lab: backup/verify-backup.mjs, scripts/test/verify-backup-base256.test.mjs
**AC:** MS-3 (to be assigned): a tar member with a base-256 size field is walked with the right size and a malformed one is a named error.
**Risk:** risk

**Goal:** the walker accepts every size encoding GNU tar writes.

**Scope:**
- IN: in `TarWalker.push`, before the octal regex: if `header[124] & 0x80`: when `header[124] === 0xff` set `this.error = `size field is negative at byte ${offset}``; return. Otherwise `let big = BigInt(header[124] & 0x7f); for (let i = 125; i < 136; i += 1) big = (big << 8n) | BigInt(header[i]);` when `big > BigInt(Number.MAX_SAFE_INTEGER)` set `size field is too large at byte ${offset}`; return; else `size = Number(big)` and continue with the existing padding code. The octal path stays byte-identical.
- OUT: PAX/sparse, `restore.mjs`, `scripts/lib/verify-backup.mjs`, HO1e2's `streamGzip`.

**Edge cases:** `0x80` plus eleven zero bytes is size 0; `0x80 … 02 00 00 00 00` is 2^33; an octal field containing `8` still gives `not octal`.

**Done when:**
- [ ] DW-2.1: a header (valid checksum computed as the walker does: bytes 148-155 counted as 0x20, stored as six octal digits, NUL, space) with base-256 size 2^33 pushed alone into `new TarWalker()` → `error === null`, `lastEntry.size === 8589934592`, `skip === 8589934592`; fails on base.
- [ ] DW-2.2: base-256 size 1000 inside a complete small tar (1000-byte body, padding, two zero blocks) → walk ok, `entries === 1`.
- [ ] DW-2.3 (dirty): first byte `0xff` → error contains `negative`; `0x80 0x20 0…` (≥ 2^53) → error contains `too large`.
- [ ] DW-2.4: `verify-backup-walker`, `verify-backup-stream`, `verify-backup` tests unchanged and green; `npm run test:scripts` green.
**Done when (command):** `npm run test:scripts`

**Difficulty:** LOW · **Uncertainty:** low.

---
## Test Coverage
**Level:** 100% of changed branches.
## Test Plan
- [ ] Must fail on base: DW-1.1, DW-1.3, DW-2.1.
## Notes
- Serial-file conflicts: `backup/verify-backup.mjs` with HO1e2 (start after it lands; its hunk is `streamGzip`, this one `TarWalker.push` ~109-120). `backup/restore.mjs`: no open row.
- Pre-merge review (risk: format): octal results identical on every existing fixture.
