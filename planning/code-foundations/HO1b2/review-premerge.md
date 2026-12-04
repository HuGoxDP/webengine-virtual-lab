sha: 9ded4f594e9f2ee7cc82a245f78aa6d00af0d550
repo: virtual-lab
round: 1 (post-batch, after landing)
reviewer: opus (fresh)
open-blocking: 1
---
- [open] correctness scripts/selfhost-check.mjs:894 — the detail of a failed verify child is compose progress, not the verifier output (AC-17) — why() prefers stderr → row HO1b3 (HO1j plan Phase 2)
- [debt] non-blocking scripts/selfhost-check.mjs:270 — `containerVerifyArgs` does not take `editor`: orphan warning with `--editor`
- [open] non-blocking scripts/test/selfhost-incontainer-verify.test.mjs:191-193 — env assertion vacuous without `env` → pinned by HO1j DW-2.4
- [debt] non-blocking scripts/test/selfhost-incontainer-verify.test.mjs:166 — array.indexOf of a joined string is always -1
