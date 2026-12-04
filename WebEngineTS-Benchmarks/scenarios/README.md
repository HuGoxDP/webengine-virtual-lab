# Scenario archives

The procedural scenes (`#scene=1|2|3`) are asset-free and run out of the box. The **textured**
measurements — anything reporting texture VRAM, and every KTX2 comparison — load a real
scenario archive instead:

```
http://localhost:3000/index.html#scenario=/scenarios/Benchscene3_solarsystem.zip&maxSize=0
```

Place the `.zip` archives in this folder. They are **not committed**: they contain 3D models
and textures (content), which are distributed separately from the measurement harness.

## What an archive contains

A scenario archive is a plain ZIP with a manifest, compiled scenario scripts, and asset
folders:

```
manifest.json          id, entry point, script list
scripts/*.js           compiled scenario code (imports "WebEngineTS" as a bare specifier)
assets/models/*.glb
assets/textures/*.jpg  (+ optional *.ktx2 variants for the ktx2=1 runs)
assets/skybox/*.jpg
```

The engine loads it through `Application.loadScenarioFromUrl`, which resolves the bare
`"WebEngineTS"` specifier via the page's import map — the same mechanism the host platform
uses.

## Dual-format archives (for the `ktx2` flag)

To compare compressed against uncompressed textures on one archive, pack **both** variants:
`earth.jpg` next to `earth.ktx2`. `ktx2=0` then resolves the originals and `ktx2=1` the
compressed ones, so the only difference between the two runs is the texture format.

`.ktx2` files are produced from the source images with
[KTX-Software](https://github.com/KhronosGroup/KTX-Software) — ETC1S/BasisLZ for colour maps,
UASTC for normal maps.

## Archives used in the reported measurements

| Archive | Contents |
| --- | --- |
| `Benchscene2_complexmodel.zip` | one high-polygon PBR model (218k vertices, 437k triangles, 4 textures) |
| `Benchscene3_solarsystem.zip` | the Solar System educational scenario: six textured planets, sun, skybox (15 draw calls, 37 132 triangles, dual-format textures) |
