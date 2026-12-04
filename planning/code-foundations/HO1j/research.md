# Research: HO1j — the interrupt path of `selfhost-check` (MS-2), with HO1b3

**One line:** a rejecting injected `sleep` is never swallowed, a second Ctrl+C before `up` names the temp clone, and a
failed in-container verification shows the verifier's own words.
**Date:** 2026-11-30 (Claude pass). **Status:** confirmed — requirements fixed by the MS-2 spec (AC-17, AC-18, AC-26
wiring, U-8, shared decision "HO1j"). **Still open:** nothing.
**Base read:** virtual-lab `ms/2` `9ded4f5` (HO1b2 landed).

## Facts (`scripts/selfhost-check.mjs`)
1. `sleepInterruptible(sleep, ms, signal)`: without a signal it returns `sleep(ms)`; with one it does
   `Promise.resolve(sleep(ms)).then(finish, finish)`, so a rejection is **resolved** and `waitHealthy` loops on
   (DEBT `D-20261124T1857Z-32`). Callers: `waitHealthy` and `waitEditor` (R3).
2. The abort listener is added **before** `sleep(ms)` is called. A sleep that itself rejects on the same signal
   (`timers/promises.setTimeout(ms, v, {signal})`) registers its listener later, so `finish` runs first and the wait
   resolves. That order keeps "abort → `interrupted`" true once rejections propagate.
3. A `sleep` that **throws synchronously** inside the Promise executor already rejects the promise, but the abort
   listener stays attached; the fix removes it on that path too.
4. The CLI (`isMain`) sets `teardownTarget` only in its `exec` wrapper, on `docker … up`. `runCheck` clones through its
   own `git` option, `git('git', ['clone', …, cloneDir])`, which the CLI does not pass today; `cloneDir` is the last
   argument, `path.join(workdir, 'app')`, and `workdir` (mkdtemp) already exists then.
5. `manualTeardownCommand({ https, editor, cloneDir })` also takes `editor`, and the CLI passes it. The spec's
   `interruptMessage({ cloneDir, upStarted, https })` takes `editor` as an additive optional key too; otherwise an
   `--editor` run would lose the editor overlay from the printed `down`.
6. `installSignalHandlers` prints `selfhost-check: stopped — clean up by hand: ${manual}` when `command()` returns a
   string; pinned by `selfhost-interrupt.test.mjs`, not changed.
7. The runner is synchronous (`spawnSync`): a second signal is handled only when the loop yields (checkpoint, probe,
   sleep). `teardown()` is synchronous too, so a signal handled after it removed the temp dir must not name that dir.
8. `workdir` is the mkdtemp dir, the clone is `workdir/app`: the dir the admin deletes is the **parent** of `cloneDir`.
9. DEBT `-33` (500 ms timing assertion) and `-34` (dead assertion) live in an existing test file the test guard
   protects: they are answered by deterministic tests in a new file. `-35`: abort + non-zero status is covered only
   for clone and up (`selfhost-abort-nonzero.test.mjs`).
10. **HO1b3** (MS-2 batch review 2026-11-30, reproduced): on a failed `--verify-in-container` child the step detail is
    `why(child)`. `why()` uses stdout only when stderr is empty; the verifier's CLI writes `FAIL …` / `not verified: …`
    to **stdout**, while `docker compose run` writes `Container … Running/Healthy` to **stderr** (`backup` has
    `depends_on: database`). `why({status:1, stdout:'FAIL volumes\nnot verified: …', stderr:' Container X  Running\n'})`
    is `Container X  Running`: the admin never sees the reason, and teardown then deletes the backup. AC-17 requires
    the child's output tail. DW-1.5 of HO1b2 passes only because its fake child has empty stderr.
11. `selfhost-incontainer-verify.test.mjs:191-193` checks the scrubbed env as `name in (call.opts.env ?? {})`:
    vacuous when `env` is missing (removing `env: dockerEnv` keeps all its tests green).

## Decisions
- **D1** `sleepInterruptible`: abort → resolve; sleep fulfils → resolve; sleep rejects or throws → reject with the
  **same** error object. The listener is removed on every path and still added before `sleep()` is called.
- **D2** `waitEditor` inherits D1: a rejecting injected sleep ends `runCheck` as `failed: 'exception: …'` with teardown,
  as it already does without a signal. The default sleep never rejects (U-8).
- **D3** `interruptMessage({ cloneDir, upStarted = false, https = false, editor = false })`, pure. After `up`:
  `manualTeardownCommand({ https, editor, cloneDir })` unchanged. Before: one line
  `nothing was started; delete the temporary folder <path.dirname(cloneDir)> (the clone is <cloneDir>)`.
- **D4** CLI: the `git` option is wrapped beside `exec`; on `args[0] === 'clone'` the target becomes
  `{ cloneDir: args.at(-1), upStarted: false }` **before** the child runs; the `exec` wrapper sets `upStarted = true` on
  `up`, also before the child. `command()` returns null without a target, and null before `up` when
  `path.dirname(cloneDir)` no longer exists (fact 7).
- **D5** `installSignalHandlers`, `manualTeardownCommand`, `why()` and every command stay unchanged. `runCheck` changes in
  one expression only: the detail of the failed in-container child (D6).
- **D6** New module-private `childTail(res)`: the last non-empty lines of **stdout, then stderr**, joined with ` | `, plus
  `error.message` when present; falls back to `why(res)` when both are empty; at most 300 characters, keeping the end
  of stdout (the `not verified:` line) when it must cut. Used only for the verify child.
