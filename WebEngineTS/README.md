# WebEngineTS

A Unity-like 3D game engine for the web, written in TypeScript and built on top of
[Three.js](https://threejs.org/) as a fully hidden rendering backend. Scenario authors
work only with high-level engine types (`GameObject`, `Component`, `Transform`, `Material`,
lifecycle hooks) and never touch Three.js directly.

> "Unity for Web". Distributed as an npm library.

---

## Prerequisites

- **Node.js ≥ 18** (Rollup 4 and the toolchain require it)
- **npm** (ships with Node)
- The engine has a **peer dependency on `three` ≥ 0.160.0**. When you consume the library
  from another project, install `three` there yourself. For building the engine in this
  repo, all dependencies are installed by `npm install`.

## Install

```bash
git clone <repo-url>
cd WebEngineTS
npm install
```

## Build

```bash
npm run build
```

This runs Rollup (`rollup.config.mjs` + `tsconfig.build.json`) and produces four artifacts
in `dist/`:

| Output | Format | Three.js | Intended consumer |
| --- | --- | --- | --- |
| `WebEngineTS.esm.js` | ES module | external | Bundler-based apps (Angular, Vite, webpack) |
| `WebEngineTS.cjs.js` | CommonJS | external | Node.js tooling / SSR |
| `WebEngineTS.standalone.js` | ES module, **minified** | **bundled** | Browser `<script type="importmap">` (scenario Blob URLs) |
| `WebEngineTS.d.ts` | Types | — | A single bundled type-declaration file |

For the `esm`/`cjs` builds `three` is marked **external** — the host application provides it.
The `standalone` build bundles `three` (and `jszip`, `tslib`) so a plain HTML page can resolve
`import ... from "three"` and `from "WebEngineTS"` through an import map with no bundler.

The `standalone` build is the only one that is **minified**, because it is the file a student's
browser downloads; a consumer bundling `esm`/`cjs` minifies the result itself and keeps readable
stack traces. Class and function names are kept (scenario code registers by class name, and
warnings and the editor print `constructor.name`), and licence notices stay. Its source map is
written as `WebEngineTS.standalone.js.map` with no `sourceMappingURL` comment in the bundle, so a
host that copies only the `.js` file serves no dangling reference; the release attaches the map.

The public entry point is `src/engine/index.ts`.

## Other scripts

```bash
npm run dev         # Rollup watch mode — rebuilds dist/ on change
npm run typecheck   # tsc --noEmit (strict mode), no emit
npm test            # Run the Vitest unit-test suite once
npm run size        # After a build: fail if the standalone bundle's gzip size passes its budget
npm run docs        # Generate API docs into docs/html/ via TypeDoc
npm run clean       # Remove dist/
```

The editor (Angular app under `editor/`) is a separate workspace with its own scripts
(`npm run editor`, `editor:build`, `editor:install`) and is **not** part of the engine
library build.

## KTX2 / Basis textures (runtime asset)

The engine supports GPU-compressed KTX2/Basis Universal textures. Decoding needs the Basis
WASM transcoder at runtime — and the **host serves it**, not the engine bundle. It is not
vendored here: it ships with Three.js at `node_modules/three/examples/jsm/libs/basis/`
(`basis_transcoder.js`, `basis_transcoder.wasm`).

Copy those two files into your app's static directory and point the loader at the URL they
are served from, before loading any KTX2 texture:

```ts
import { Texture2D } from "WebEngineTS";

Texture2D.ktx2TranscoderPath = "/assets/basis/"; // must end with a slash
```

**The path is a URL, not a folder path**, and getting it wrong fails late and quietly: the
404 only happens once a scenario actually loads a compressed texture. Check it against where
your build publishes static files — Angular's `src/assets`, for instance, is served at
`/assets/`, not at the root.

Keep the transcoder in step with `three`: the loader and the transcoder are versioned
together, and an older transcoder fails at runtime in ways that look like a corrupt texture.
`npm run release:local` copies the current one into each consumer that serves it, so this
stays true without anyone remembering it.

## Using the library

```ts
import { Application, GameObject, Camera, Vector3 } from "WebEngineTS";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const app = new Application(canvas);

const cameraObj = new GameObject("Main Camera");
cameraObj.addComponent(Camera);
cameraObj.transform.position = new Vector3(0, 1, -10);

app.run();
```

Both import styles are supported:

```ts
// Named imports (tree-shakeable — preferred for production)
import { Vector3 } from "WebEngineTS";

// Default namespace (handy for prototyping / UMD-style use)
import WebEngine from "WebEngineTS";
const v = new WebEngine.Vector3();
```

## Diagnostics

Two diagnostic utilities are exported for profiling and reproducible benchmarking:

```ts
import { MemoryProfiler, Benchmark } from "WebEngineTS";

// On-screen overlay: press the backtick (`) key to toggle
MemoryProfiler.enableToggle();

// One-shot console report (JS heap, GPU resources, estimated texture VRAM)
MemoryProfiler.logReport();

// Measure frame-time percentiles + memory, then export to CSV
const result = await Benchmark.run({ label: "My Scene", warmupFrames: 120, sampleFrames: 600 });
Benchmark.downloadCSV(result, "my-scene.csv");
```

`MemoryProfiler` reports an **estimated texture VRAM** figure that accounts for KTX2/Basis
compression — the JS heap metric alone cannot reveal it. `Benchmark` samples the real frame
interval via `requestAnimationFrame` (the engine loop must be running) and exports JSON/CSV.

## Releasing

A release is a GitHub Release, published by pushing a version tag. CI
(`.github/workflows/ci.yml`) already typechecks, tests, builds and packs every push;
`.github/workflows/release.yml` does the same for the tagged commit and attaches:

| Asset | For |
| --- | --- |
| `WebEngineTS-X.Y.Z.tgz` | npm consumers — the packed library, exactly as `npm pack` makes it |
| `WebEngineTS.standalone.js`, `WebEngineTS.d.ts` | Hosts that load the engine through an import map |
| `WebEngineTS.standalone.js.map` | The standalone bundle's source map, for debugging a minified stack trace; not needed to run it |
| `basis_transcoder.js`, `basis_transcoder.wasm` | The KTX2 transcoder matching the `three` this build bundles (see above) |

The release notes are that version's section of `CHANGELOG.md`.

### Cutting a release

1. Set the version with `npm version X.Y.Z --no-git-tag-version`. It updates `package.json`
   and the root of `package-lock.json` together; editing `package.json` by hand leaves the
   lockfile behind for the next `npm install` to rewrite. Pick X.Y.Z deliberately, and pick
   one with no `CHANGELOG.md` section yet: `[0.1.0]` describes only the first local tarballs,
   so 0.1.0 cannot take the `[Unreleased]` entries. The version stays fixed between releases;
   `npm run release:local` stamps throwaway `-local.<timestamp>` versions only while packing
   and never commits them.
2. In `CHANGELOG.md`, rename `## [Unreleased]` to `## [X.Y.Z] - YYYY-MM-DD` and open a new,
   empty `## [Unreleased]` above it. Preview the notes, with the checks the workflow will run:
   `node scripts/changelog-section.mjs --require-empty-unreleased X.Y.Z`.
3. Commit those three files, push the branch, then tag that commit and push the tag:

   ```bash
   git add package.json package-lock.json CHANGELOG.md
   git commit -m "chore(release): vX.Y.Z"
   git push
   git tag -a vX.Y.Z -m "WebEngineTS vX.Y.Z"
   git push origin vX.Y.Z
   ```

**GitHub Actions are switched off for this repository (2026-11-12)**, so pushing the tag no
longer builds anything by itself: the release is cut by hand, running exactly the steps of
`.github/workflows/release.yml` locally on the tagged commit — the changelog check
(`node scripts/changelog-section.mjs --require-empty-unreleased vX.Y.Z > notes.md`), `npm install`,
`npm run typecheck`, `npm test`, `npm run build` (with `WEBENGINE_BUILD_VERSION` unset),
`npm run size`, `npx vitest run tests/StandaloneBundle.test.ts`, `npm pack` — and then creating
the GitHub Release (title `WebEngineTS vX.Y.Z`, body `notes.md` plus the workflow's three-version
footer) with the six assets of the table above, through the web UI or the REST API. A release
and its assets cost nothing on a public repository; the workflow file stays as the reference.

The workflow refuses a tag that is not `v` + the `package.json` version, a version with no
`CHANGELOG.md` section, and a commit whose `[Unreleased]` still has entries — those changes
would ship in the build without appearing in its notes. All three are checked before anything
is built, and a refused tag publishes nothing: delete it (`git push --delete origin vX.Y.Z`,
`git tag -d vX.Y.Z`), fix the commit, and tag again.

**Prereleases.** A hyphenated version (`X.Y.Z-rc.1`) is published as a prerelease, and needs a
section of its own, `## [X.Y.Z-rc.1]`: versions are matched whole, so `[X.Y.Z]` never stands
in for it, nor the other way round. Since step 2 moves `[Unreleased]` into the rc's section,
the final `## [X.Y.Z]` has to repeat or summarise what its rc sections said, plus anything
since; otherwise the final release's notes leave out everything that first shipped in an rc.

### Depending on a release

Pin the tarball by its release URL:

```json
"dependencies": {
  "WebEngineTS": "https://github.com/HuGoxDP/WebEngineTS/releases/download/vX.Y.Z/WebEngineTS-X.Y.Z.tgz"
}
```

The repository is public, so npm downloads it anonymously — a Docker build needs no token
and no `.npmrc`. The consumer's lockfile records the URL and the tarball's integrity hash,
so `npm ci` installs exactly that release. `three` is still a peer dependency: pin it
yourself, to the version the release notes say the engine was built and tested against.

Each completed CI run also keeps the tarball it built as a workflow artifact, for trying an
unreleased change. The artifact is named after the commit the run built; for a pull request
that is GitHub's merge of the branch into its base, not a commit on the branch. Not every
commit gets one: a push of several commits builds only the last, and a run overtaken by a
newer push to the same branch is cancelled and keeps nothing. Artifacts expire; anything
deployed should pin a tagged release.

## Project layout

```
src/engine/
  index.ts              Public API barrel (entry point)
  core/                 Application, GameObject, Component, Transform, Scene, Time, Input
    math/               Vector2/3/4, Quaternion, Matrix4x4, Color, Bounds, Mathf, ...
    graphics/           Material system, Shader, Texture/Texture2D/Cubemap, Mesh
    rendering/          MeshFilter, MeshRenderer, SpriteRenderer, LineRenderer
    components/         Camera, Directional/Point/Spot/Ambient lights
    physics/            Raycasting, Colliders, Rigidbody (cannon-es)
    cinemachine/        CinemachineBrain, VirtualCamera, Body/Aim strategies
    scenario/           ZIP-based content pipeline
    assets/             Resources API, LoadHandle
    diagnostics/        MemoryProfiler, Benchmark
tests/                  Vitest unit tests
```

See [`CLAUDE.md`](./CLAUDE.md) for architecture rules, conventions, and the development roadmap.

## License

MIT
