# Raw measurement data

One JSON file per run, exactly as exported by the harness — nothing edited or filtered.
Files are grouped into a folder per device.

## Filename format

```
<configuration>_<gpu>_<HHMMSS>.json
```

The configuration segment records the flags the run used, so a file is self-describing:

| Example | Meaning |
| --- | --- |
| `scene1_N5000_dirtyOn_nowarm_nvidia_080136.json` | procedural grid, 5000 objects, dirty transforms on, no shader warm-up |
| `scenario_Benchscene3-solarsystem_max2048_relArc_relSrc_ktx2_warm_...` | Solar System archive with texture cap 2048, archive + source-image release, KTX2 textures, shader warm-up |

The UTC time suffix keeps repeated runs of the same configuration distinct.

## Recomputing the tables

```bash
node ../aggregate.mjs laptop-rtx3050            # per configuration: mean ± SD
node ../aggregate.mjs laptop-rtx3050 --runs     # every individual run
```

The aggregator drops the first run of each session (cold JIT, shader and texture caches)
unless `--keep-first` is passed.

## Devices

| Folder | Hardware |
| --- | --- |
| `laptop-rtx3050` | ASUS TUF Gaming F15 — Intel Core i5-11400H, 16 GB, NVIDIA GeForce RTX 3050 Laptop, Windows 11 |
