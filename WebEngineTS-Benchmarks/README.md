# WebEngineTS — reproducible benchmark suite

Measurement harness and raw data for the performance evaluation of **WebEngineTS**, a
TypeScript 3D engine that wraps a low-level WebGL library (Three.js) behind a Unity-style
component model for browser-delivered educational content.

This repository exists so the reported numbers can be **re-measured independently**: it
contains the benchmark scenes, the measurement harness, the exact engine build that was
measured, the run protocol, and the raw per-run exports behind every table.

---

## Run it (two commands)

Requires **Node.js 18+** and a Chromium-based browser (Chrome / Edge / Opera).

```bash
npm install
npm start          # serves this folder at http://localhost:3000
```

Then open, for example:

```
http://localhost:3000/index.html#scene=1&count=1000&dirty=0
```

The page renders the scene, discards 120 warm-up frames, samples 600 frames, and prints the
result. **Download CSV / Download JSON** export it; the filename encodes the configuration,
the GPU, and a UTC timestamp.

Nothing else is needed — the engine build is committed under [`engine/`](engine/) and the
procedural scenes are generated in code, with no external assets.

> For an accurate JS-heap figure, start the browser with `--enable-precise-memory-info`
> (it does not affect the timing or VRAM figures). Keep the tab focused: browsers throttle
> `requestAnimationFrame` in background tabs.

---

## What it measures

Each run reports, over the sampled window:

| Group | Metrics |
| --- | --- |
| Frame time | mean, median, p95, p99, min, max, standard deviation, FPS |
| CPU | main-thread ms per frame, split into `fixedUpdate` / `update` / `lateUpdate` / `render` |
| Startup | scene/scenario load time, CPU time of the **first rendered frame**, worst of the first 10 frames |
| Memory | JS heap; estimated **texture VRAM**, geometry VRAM and render-target VRAM |
| Scene | draw calls, triangles, GPU texture/geometry counts |
| Device | unmasked GPU renderer string |

Two of these deserve a note, because they are what the frame rate alone cannot show:

- **CPU frame time** is the *busy* part of a frame. When the frame rate is capped by the
  display refresh, wall-clock frame time is flat regardless of workload; the CPU figure and
  its per-phase split still show what the engine actually spent.
- **Estimated texture VRAM** accounts for compressed (KTX2/Basis) formats, so the effect of
  texture compression — invisible in the JS heap, because it lives on the GPU — becomes
  measurable.

---

## Benchmark scenes

| Scene | Content | Isolates |
| --- | --- | --- |
| 1 — primitives grid | `N` cubes sharing one mesh/material; 5 % rotate each frame | per-frame transform cost, draw calls |
| 2 — high-poly model | procedural sphere generated to a triangle budget (~434k) | geometry throughput |
| 3 — solar system | sun + six orbiting, spinning planets, procedural materials | mixed lit scene |
| ktx2 | Basis-compressed texture on a rotating cube | compressed-texture transcoding (BC7 / ASTC / ETC2) |

All randomness is seeded, so a configuration renders identical content on every run.

**Textured scenes.** Scenes 1–3 above are deliberately asset-free, which makes them
deterministic and portable but means they carry no textures. The textured measurements in
the paper (and anything involving texture VRAM or KTX2) use real scenario archives loaded
with `#scenario=…`; see [`scenarios/README.md`](scenarios/README.md).

---

## Configuration (URL parameters)

Parameters may be given as a query string (`?a=1&b=2`) or, more reliably, as a hash
(`#a=1&b=2`) — a hash survives the redirects some static servers perform.

| Parameter | Scenes | Default | Meaning |
| --- | --- | --- | --- |
| `scene` | — | `1` | `1`, `2`, `3`, or `ktx2` |
| `scenario` | — | — | URL of a scenario `.zip` to load instead of a procedural scene |
| `count` | 1 | `1000` | number of primitives |
| `instanced` | 1 | `0` | draw the grid with one instanced renderer instead of `N` renderers |
| `tris` | 2 | `434000` | target triangle count |
| `dirty` | all | `0` | dirty-flag transform batching |
| `maxSize` | scenario | `0` | cap every loaded texture's largest dimension (`0` = off) |
| `relArc` | scenario | `0` | release the ZIP archive from the heap after loading |
| `relSrc` | scenario | `0` | release decoded source images after GPU upload |
| `ktx2` | scenario | `0` | prefer `.ktx2` texture variants when the archive contains them |
| `shaderWarmup` | all | `0` | pre-compile shaders during loading, before the first frame |
| `warmup` | all | `120` | warm-up frames (discarded) |
| `samples` | all | `600` | sampled frames |
| `cold` | all | `0` | cold start: sample from frame 1 |
| `dpr` | all | `1` | device pixel ratio |
| `gpu` | all | `high-performance` | GPU hint: `high-performance`, `low-power`, `default` |

Every optimization is a URL flag: the scenes contain no optimization switches of their own,
so a configuration is fully described by its URL, and the exported filename records it.

---

## Protocol and result aggregation

[`RUNBOOK.md`](RUNBOOK.md) has the full protocol: environment preconditions, the complete
list of configurations, repetition counts, and a per-run checklist.

`aggregate.mjs` folds exported runs into tables:

```bash
node aggregate.mjs results/laptop-rtx3050            # per configuration, mean ± SD
node aggregate.mjs results/laptop-rtx3050 --runs     # per individual run
node aggregate.mjs results/laptop-rtx3050 --runs --csv > runs.csv
```

Runs are grouped by the configuration encoded in their filename; repeats of the same
configuration separated by a gap are reported as distinct sessions, and the first run of
each session is dropped (cold caches) unless `--keep-first` is given.

---

## Raw data

[`results/`](results/) holds the unmodified JSON exported by the harness — one file per run,
grouped by device. Every published table can be recomputed from these files with
`aggregate.mjs`, and any individual row can be traced back to its source file.

---

## Repository layout

```
index.html          harness page
run.js              bundled runner (built from run.ts + scenes/)
run.ts, scenes/     runner and benchmark scene sources
engine/             the exact engine build that was measured
public/basis/       Basis/KTX2 transcoder (needed for compressed textures)
assets/             KTX2 test texture and the script that generates it
aggregate.mjs       result aggregator
results/            raw per-run exports
scenarios/          scenario archives for textured runs (not committed)
RUNBOOK.md          measurement protocol
```
