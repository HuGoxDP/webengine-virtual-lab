# HO1k research — backup/restore correctness leftovers

Summary: three open defects after HO1h: restore accepts a directory named `verified`, the tar walker rejects GNU base-256 sizes, and the restore hint is POSIX-quoted only.
**Date:** 2026-11-30. **Status:** confirmed. **Base read:** virtual-lab `ms/2` @ `9ded4f5`.

## Facts
1. DEBT -46 and -59 (one defect) open. `backup/restore.mjs:54` gate is `existsSync(join(dir, "verified"))`; a directory named `verified` passes. The verifier treats that shape as a named failure (`settleMarker` in `backup/verify-backup.mjs:~195`: the write fails), so restore is the only reader that accepts it.
2. DEBT -47 open. `backup/verify-backup.mjs:109-114` reads `header.subarray(124,136)` as latin1 and rejects anything but octal (`size field is not octal`). GNU tar writes members ≥ 8 GiB as base-256: first byte has bit 0x80 set, the other 11 bytes are a big-endian number. A valid volume tar with one such member never gets the marker. `scripts/lib/verify-backup.mjs` only re-exports, so one fix covers both paths. `TarWalker` is exported and `verifyBackup` uses it (line ~159), so a header can be pushed alone in a test.
3. `skip` is a Number counter; `Math.ceil(size/512)*512` is exact below 2^53.
4. DEBT -69 open. `restore.mjs:30-32` `shellQuote` is POSIX single quotes; cmd.exe does not treat `'` as a quote, so the pasted command splits at a space. Existing `scripts/test/restore-hint-quoting.test.mjs` pins the single-quoted token with `includes` (not whole-output equality) and that a plain name prints the base lines: those lines cannot change, an extra line can be added.
5. HO1e2 (in flight) edits `streamGzip` in `backup/verify-backup.mjs`: same file as the tar fix, so HO1k starts after it lands. HO1h is done (its -12/-13/-15 closed) and did not touch these lines.
6. Not fixed by HO1h, P1f, HO1b2, HO1i, HO1j; HO1e2 does not touch them.

## Decisions
- D1 Gate uses `statSync(p).isFile()` in try/catch; a non-file marker exits 1 with its own first line. Rejected: checking marker content (it is empty by design).
- D2 Base-256: `0xff` first byte → `size field is negative`; otherwise BigInt big-endian over bytes 124-135 with the top bit cleared; above `Number.MAX_SAFE_INTEGER` → `size field is too large`. Rejected: PAX headers (a different feature); a new helper module.
- D3 Keep the two POSIX lines; for a name that needed quoting add one line `(cmd.exe: write the name in double quotes: "<name>")`. Rejected: switching to double quotes (breaks the pinned test); platform detection (the hint runs in a Linux container but is pasted on a Windows host).
- D4 Tests are new files; no 8 GiB data: one header block is pushed.

## Still open
- PAX and sparse members stay unsupported; not claimed.
