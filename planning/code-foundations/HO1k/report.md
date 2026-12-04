# HO1k report — W1 (virtual-lab)

Task: HO1k ho1k-restore-verify (DEBT -46, -59, -69 Phase 1; DEBT -47 Phase 2).
Worktree: `.workers/W1/virtual-lab`, branch `HO1k-ho1k-restore-verify` from fresh `origin/ms/2`
(base c7990ba, HO1e2 landed). Slot `W1-coder-ho1k` acquired and released.

## Commits
```
cd0a3d6 verify-backup: walk GNU tar base-256 size fields (members >= 8 GiB)
45b9359 restore: refuse a directory named verified; add the cmd.exe double-quote hint line
```
Tip: `cd0a3d6ada11df818b9a20c3bc393e28ef64dab7`, pushed to `origin/HO1k-ho1k-restore-verify`.

## Diff vs origin/ms/2
```
 backup/restore.mjs                          |  36 ++++++--
 backup/verify-backup.mjs                    |  40 ++++++---
 scripts/test/restore-hint-cmd.test.mjs      |  62 ++++++++++++++ (new)
 scripts/test/restore-marker-gate.test.mjs   |  88 ++++++++++++++++++++ (new)
 scripts/test/verify-backup-base256.test.mjs | 124 ++++++++++++++++++++++++ (new)
 5 files changed, 334 insertions(+), 16 deletions(-)
```
File scope respected exactly; no shared files touched; `git status --porcelain` empty; junk check passed.

## Phase 1 — restore gate + cmd.exe hint (DEBT -46/-59/-69)
`backup/restore.mjs`: the marker gate was `existsSync(join(dir, "verified"))` — a directory named
`verified` passed, although the verifier's `settleMarker` can never produce that shape
(`writeFileSync` fails on it; research fact 1). Now the gate is a local `isFile` helper
(`statSync(p).isFile()` in try/catch, per plan D1 — `statSync` was already imported). First stderr
line on a non-regular-file marker: `restore: <name>/verified is not a regular file — an unverified
backup is not a restore target`; on a missing marker the base line is byte-identical. The two hint
lines are unchanged; after them, when `shellQuote(name) !== name` and the name contains no `"`
(review amendment 1: the line is printed only when the name carries no double quote of its own, else
the double-quote form would be ambiguous), one extra line:
`  (cmd.exe: write the name in double quotes: "<name>")` (research D3: cmd.exe does not treat POSIX
single quotes as quotes, so a spaced name pasted there splits).
Done when: DW-1.1 (dir marker → exit 1, `is not a regular file`), DW-1.2 (empty-file marker + valid
manifest/dump → exit 0), DW-1.3 (spaced name carries the cmd.exe line; plain name does not), DW-1.4
(`restore-hint-quoting.test.mjs` unchanged, green) — all green.

## Phase 2 — GNU base-256 size fields (DEBT -47)
`backup/verify-backup.mjs`, `TarWalker.push`: before the octal regex, when `header[124] & 0x80`:
first byte `0xff` → `size field is negative at byte <offset>`; otherwise the field is a BigInt
big-endian over bytes 124-135 with the top bit cleared (`big = (big << 8n) | BigInt(header[i])`),
and `big > Number.MAX_SAFE_INTEGER` → `size field is too large at byte <offset>` (research fact 3:
the padding math `Math.ceil(size/512)*512` is exact below 2^53). The octal path is byte-identical —
the existing block, re-indented into the `else`.
Done when: DW-2.1 (2^33 header pushed alone → `error === null`, `lastEntry.size === 8589934592`,
`skip === 8589934592`), DW-2.2 (size 1000 in a complete small tar → `entries === 1`), DW-2.3
(`0xff` → `negative`; 2^53 → `too large`; edge `0x80 … zeros` → size 0; octal `9` still `not
octal`), DW-2.4 (existing verify-backup tests + `npm run test:scripts` green) — all green.

## Tests
All new tests are new files (created via `set -C` shell heredocs per the milestone protocol).
No existing test file or config modified.

Red baseline (before the fixes, on branch base c7990ba):
- `node --test scripts/test/restore-marker-gate.test.mjs scripts/test/restore-hint-cmd.test.mjs`:
  `ℹ tests 6 / pass 3 / fail 3` — the dir-marker test exited 0 (gate let it through) and the
  spaced name carried no `cmd.exe` line. Raw log: /tmp/ho1k-red.log
- `node --test scripts/test/verify-backup-base256.test.mjs`: `ℹ tests 8 / pass 2 / fail 6` —
  every base-256 case failed with `size field is not octal`; only the two octal-path pinning
  tests passed. Raw log: /tmp/ho1k-base256-red2.log

Green final (after both commits):
- `node --test scripts/test/restore-marker-gate.test.mjs scripts/test/restore-hint-cmd.test.mjs scripts/test/restore-hint-quoting.test.mjs`:
  ```
  ℹ tests 10
  ℹ pass 10
  ℹ fail 0
  ℹ cancelled 0
  ℹ skipped 0
  ℹ todo 0
  ℹ duration_ms 1095.5418
  ```
- `node --test backup/restore.test.mjs` (existing gate suite): `tests 4 / pass 4 / fail 0`.
- `npm run test:scripts`:
  ```
  ℹ tests 476
  ℹ pass 476
  ℹ fail 0
  ℹ cancelled 0
  ℹ skipped 0
  ℹ todo 0
  ```
  (the 476 include the 8 new base-256 tests plus all 360 pre-existing passing tests; zero skips
  anywhere, same as base.)

## Deviations / risks
- None from the plan. One implementation note: the base-256 `let size` branch keeps the exact
  original octal statements re-indented into the `else`, so the diff of the octal path is
  indentation-only and its results are unchanged on every existing fixture (pre-merge review
  concern in the plan, "octal results identical on every existing fixture", verified by the
  unchanged walker/stream/verify-backup suites in `npm run test:scripts`).
- Review amendment 1 binding: the `cmd.exe` line prints only when the name contains no `"` —
  covered by the third test in `restore-hint-cmd.test.mjs` (exactly one `cmd.exe` line, no
  doubled quotes).
- Final gate verdict (gate.sh) is the verifier's at batch merge; per the 2026-11-25 redesign I
  ran only the targeted commands above.

## Left open
- PAX and sparse members stay unsupported (research "still open", deliberately not claimed).
- `gunzipSync`-based sync path parity is claimed for the size field only (plan amendment 3).
