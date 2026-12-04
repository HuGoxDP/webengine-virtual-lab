import { describe, test, expect, beforeEach, afterEach, vi } from "vitest";
import * as THREE from "three";
// Type-only: erased at emit (and by Vitest's esbuild pass), so these add no
// runtime import and cannot disturb the stub-before-import ordering below. The
// values still come from the dynamic `const { ... } = await import(...)`
// destructuring further down; a destructured dynamic binding is a value binding,
// which is why it cannot itself be used as a type — hence the aliases, since a
// plain `import type { Cubemap }` collides with that local `const` (TS2440).
import type { Cubemap as CubemapType } from "../src/engine/core/graphics/Cubemap";
import type { Texture2D as Texture2DType } from "../src/engine/core/graphics/Texture2D";
import type { FilterMode as FilterModeType } from "../src/engine/core/graphics/Texture";

/**
 * E-V4a (DW-1.1..DW-1.6, AC-7 / U-6): three.js allocates a cube render target
 * for every equirectangular background — six H×H RGBA faces with a mip chain
 * when the source generates mipmaps — and before this row the profiler's
 * render-target figure said nothing about it. For the 8192×4096 panorama of
 * Benchscene3 that is 2 GiB of VRAM the report called zero.
 *
 * The target is the background's, not the panorama's: it is counted in
 * `estimatedRenderTargetVramBytes`, beside the shadow maps and the engine
 * render targets, and only for the cubemap actually installed as
 * `RenderSettings.skybox` (a cubemap nobody assigns gets no target). The
 * panorama's own bytes stay where they were, in `estimatedTextureVramBytes`,
 * counted exactly once by whichever object owns the upload.
 *
 * Stubs (document, the image decoder, the renderer) are copied from
 * `tests/CubemapFromTexture.test.ts` and `tests/RenderTextureMemory.test.ts`
 * rather than imported, so no existing test file is touched. Nothing here needs
 * a GPU: the term is pure arithmetic over the cubemap's cached source size.
 */

/**
 * Cubemap allocates a canvas in paths this file touches, and the URL overload
 * decodes through `new Image()`. Both stubs must precede the first import of
 * either class.
 */
let imagesConstructed = 0;

vi.stubGlobal("document", {
    createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({ fillStyle: "", fillRect: () => {}, drawImage: () => {} }),
    }),
});

/**
 * Stands in for the browser image decoder: an 8192×4096 panorama, as the one
 * in Benchscene3.zip decodes.
 */
class FakeImage {
    public onload: (() => void) | null = null;
    public onerror: (() => void) | null = null;
    public crossOrigin: string | null = null;
    public width = 0;
    public height = 0;

    private _src = "";

    public get src(): string {
        return this._src;
    }

    public set src(value: string) {
        this._src = value;
        const decodable = !/\.ktx2(\?|$)/.test(value);
        queueMicrotask(() => {
            if (decodable) {
                this.width = 8192;
                this.height = 4096;
                this.onload?.();
            } else {
                this.onerror?.();
            }
        });
    }
}

vi.stubGlobal("Image", FakeImage);

const { Cubemap } = await import("../src/engine/core/graphics/Cubemap");
const { Texture2D } = await import("../src/engine/core/graphics/Texture2D");
const { FilterMode } = await import("../src/engine/core/graphics/Texture");
const { TextureRelease } = await import("../src/engine/core/graphics/TextureRelease");
const { MemoryProfiler } = await import("../src/engine/core/diagnostics/MemoryProfiler");
const { RenderSettings } = await import("../src/engine/core/RenderSettings");

/** The panorama's real size: 2:1, as an equirectangular source must be. */
const PANO_W = 8192;
const PANO_H = 4096;

/**
 * What three.js allocates for the background cube target: six H×H RGBA faces,
 * with a full mip chain (×4/3) when the source handle generates mipmaps.
 *
 * `bytesPerChannel` is the source's channel width — the target's format stays
 * RGBA, so a half-float panorama counts 8 bytes per texel.
 */
function cubeTargetBytes(height: number, bytesPerChannel: number, mipFactor: number): number {
    return Math.round(6 * height * height * 4 * bytesPerChannel * mipFactor);
}

const RGBA8_MIPPED = cubeTargetBytes(PANO_H, 1, 4 / 3);
const RGBA8_FLAT = cubeTargetBytes(PANO_H, 1, 1);
const RGBA16F_MIPPED = cubeTargetBytes(PANO_H, 2, 4 / 3);

/** The renderer stub, so `snapshot().renderer` is populated at all. */
function installRenderer(): void {
    (globalThis as Record<string, unknown>).__webengine_application__ = {
        _internalThreeRenderer: {
            info: { memory: { textures: 0, geometries: 0 }, render: { calls: 0, triangles: 0 } },
        },
    };
}

/** The report's render-target figure, read the way a consumer reads it. */
const renderTargetBytes = (): number =>
    MemoryProfiler.snapshot().renderer!.estimatedRenderTargetVramBytes;

/** The report's art-on-the-GPU figure. */
const textureBytes = (): number =>
    MemoryProfiler.snapshot().renderer!.estimatedTextureVramBytes;

/** A decoded panorama in the shape an asset load hands one over. */
function decodedPanorama(type: THREE.TextureDataType, filterMode: FilterModeType): Texture2DType {
    const tex = new THREE.Texture({ width: PANO_W, height: PANO_H } as unknown as HTMLImageElement);
    tex.type = type;
    tex.needsUpdate = true;
    const panorama = Texture2D._fromThreeTexture(tex);
    // Every engine handle goes through `_syncFilterMode`, which is what
    // decides whether the GPU target gets a mip chain.
    panorama.filterMode = filterMode;
    return panorama;
}

/**
 * A compressed panorama, as `Resources` hands one over after a KTX2 transcode:
 * the GPU keeps it compressed, and a compressed source never generates mipmaps
 * for the cube target whatever its own mip chain.
 */
function compressedPanorama(width = PANO_W, height = PANO_H): Texture2DType {
    const tex = new THREE.CompressedTexture(
        [{ data: new Uint8Array(8), width, height }] as unknown as ImageData[],
        width,
        height,
        THREE.RGBA_BPTC_Format,
        THREE.UnsignedByteType,
    );
    tex.needsUpdate = true;
    return Texture2D._fromThreeTexture(tex);
}

/** Frees what a test made, so the next one starts from an empty registry. */
function cleanup(skybox: CubemapType | null, source: Texture2DType | null): void {
    RenderSettings.skybox = null;
    if (skybox && skybox.exists()) skybox.destroyImmediate();
    if (source && source.exists()) source.destroyImmediate();
}

beforeEach(() => {
    imagesConstructed = 0;
    Texture2D.maxSize = 0;
    TextureRelease._clear();
    installRenderer();
});

afterEach(() => {
    RenderSettings._reset();
    delete (globalThis as Record<string, unknown>).__webengine_application__;
});

describe("DW-1.1 the skybox's cube target is in the render-target figure, once", () => {
    test("a URL panorama adds the six-face target exactly once", async () => {
        const cube = await Cubemap.fromEquirectangular("blob:stars_panorama.jpg");
        try {
            RenderSettings.skybox = null;
            const without = renderTargetBytes();

            RenderSettings.skybox = cube;
            const withSkybox = renderTargetBytes();

            // Six 4096×4096 RGBA8 faces plus a full mip chain.
            expect(withSkybox - without).toBe(RGBA8_MIPPED);

            // Assigning the same cubemap twice must not double it: there is
            // one skybox, and one cached target behind it.
            RenderSettings.skybox = cube;
            expect(renderTargetBytes()).toBe(withSkybox);

            RenderSettings.skybox = null;
            expect(renderTargetBytes()).toBe(without);
        } finally {
            cleanup(cube, null);
        }
    });

    test("a trilinear Texture2D panorama adds the same target", async () => {
        const panorama = decodedPanorama(THREE.UnsignedByteType, FilterMode.Trilinear);
        const cube = await Cubemap.fromEquirectangular(panorama);
        try {
            RenderSettings.skybox = null;
            const without = renderTargetBytes();

            RenderSettings.skybox = cube;

            // The clone shares the source's `generateMipmaps`, so a trilinear
            // panorama gets a target with a mip chain exactly as a URL one.
            expect(renderTargetBytes() - without).toBe(RGBA8_MIPPED);
        } finally {
            cleanup(cube, panorama);
        }
    });
});

describe("DW-1.2 the panorama stays counted once, as a texture", () => {
    test("a URL skybox leaves the texture figure alone, and counts its panorama once", async () => {
        const cube = await Cubemap.fromEquirectangular("blob:stars_panorama.jpg");
        try {
            RenderSettings.skybox = null;
            const without = textureBytes();

            RenderSettings.skybox = cube;
            const withSkybox = textureBytes();

            // The cube target is a render target; the art figure describes the
            // panorama and must not move for it.
            expect(withSkybox).toBe(without);
            // One 2D texture's worth — not the panorama's, not twice it.
            expect(withSkybox).toBe(cube._estimateVramBytes());
            expect(cube._estimateVramBytes()).toBeGreaterThan(0);
        } finally {
            cleanup(cube, null);
        }
    });

    test("a borrowed skybox adds nothing to the texture figure", async () => {
        const panorama = decodedPanorama(THREE.UnsignedByteType, FilterMode.Trilinear);
        const cube = await Cubemap.fromEquirectangular(panorama);
        try {
            RenderSettings.skybox = null;
            const without = textureBytes();

            RenderSettings.skybox = cube;
            const withSkybox = textureBytes();

            // The cubemap reports zero (one upload, reported by its owner), so
            // the panorama is counted exactly once — by the Texture2D.
            expect(cube._estimateVramBytes()).toBe(0);
            expect(withSkybox).toBe(without);
            expect(withSkybox).toBe(panorama._estimateVramBytes());
        } finally {
            cleanup(cube, panorama);
        }
    });
});

describe("DW-1.3 the mip chain follows what the GPU target actually holds", () => {
    test("a KTX2 panorama counts a target without mipmaps", async () => {
        const panorama = compressedPanorama();
        const cube = await Cubemap.fromEquirectangular(panorama);
        try {
            RenderSettings.skybox = null;
            const without = renderTargetBytes();

            RenderSettings.skybox = cube;

            // Compressed sources have `generateMipmaps === false`, so three
            // allocates one level: 6·H²·4, no 4/3.
            expect(renderTargetBytes() - without).toBe(RGBA8_FLAT);
            // The pixels arrived decoded: no image decoder was involved.
            expect(imagesConstructed).toBe(0);
        } finally {
            cleanup(cube, panorama);
        }
    });

    test("a default (bilinear) Texture2D panorama counts a target without mipmaps", async () => {
        const panorama = decodedPanorama(THREE.UnsignedByteType, FilterMode.Bilinear);
        const cube = await Cubemap.fromEquirectangular(panorama);
        try {
            RenderSettings.skybox = null;
            const without = renderTargetBytes();

            RenderSettings.skybox = cube;

            // `_syncFilterMode` leaves `generateMipmaps` false unless the filter
            // is trilinear, so the engine's default really does allocate a
            // target with no mip chain.
            expect(renderTargetBytes() - without).toBe(RGBA8_FLAT);
        } finally {
            cleanup(cube, panorama);
        }
    });

    test("a half-float panorama counts 8 bytes per texel, mip chain included", async () => {
        const panorama = decodedPanorama(THREE.HalfFloatType, FilterMode.Trilinear);
        const cube = await Cubemap.fromEquirectangular(panorama);
        try {
            RenderSettings.skybox = null;
            const without = renderTargetBytes();

            RenderSettings.skybox = cube;

            expect(renderTargetBytes() - without).toBe(RGBA16F_MIPPED);
        } finally {
            cleanup(cube, panorama);
        }
    });
});

describe("DW-1.4 the figure follows the source's real size", () => {
    test("releasing the source image leaves the target's size untouched", async () => {
        const cube = await Cubemap.fromEquirectangular("blob:stars_panorama.jpg");
        try {
            RenderSettings.skybox = cube;
            const before = renderTargetBytes();

            cube.releaseSourceImage();
            // No probe, so the blind countdown applies: two ticks.
            TextureRelease._tick(null);
            TextureRelease._tick(null);

            // The pixels are gone from the CPU side; the cached source size
            // and the GPU cube target built from them are not.
            expect(cube._internalThreeTexture.image).toBeNull();
            expect(renderTargetBytes()).toBe(before);
        } finally {
            cleanup(cube, null);
        }
    });

    test("a streamed swap to another size re-sizes the target", async () => {
        const panorama = compressedPanorama(PANO_W, PANO_H);
        const cube = await Cubemap.fromEquirectangular(panorama);
        try {
            RenderSettings.skybox = cube;
            expect(renderTargetBytes()).toBeGreaterThanOrEqual(RGBA8_FLAT);

            const smaller = new THREE.CompressedTexture(
                [{ data: new Uint8Array(8), width: 2048, height: 1024 }] as unknown as ImageData[],
                2048, 1024, THREE.RGBA_BPTC_Format, THREE.UnsignedByteType,
            );
            panorama._adoptThreeTexture(smaller, 2048, 1024);

            // The new detail level is half as tall, so its cube target is a
            // quarter of the texels.
            expect(renderTargetBytes()).toBe(cubeTargetBytes(1024, 1, 1));
        } finally {
            cleanup(cube, panorama);
        }
    });

    test("the URL path counts the size that was actually decoded", async () => {
        Texture2D.maxSize = 1024;

        const cube = await Cubemap.fromEquirectangular("blob:stars_panorama.jpg");
        try {
            RenderSettings.skybox = null;
            const without = renderTargetBytes();

            RenderSettings.skybox = cube;

            // maxSize caps what the engine decodes, and the source size is cached
            // after the downscale — so the target follows it. The decoded size
            // shows up in the cubemap's own 2D estimate: 1024×512 RGBA8 mipmapped.
            expect(cube._estimateVramBytes()).toBe(Math.round(1024 * 512 * 4 * 4 / 3));
            expect(renderTargetBytes() - without).toBe(cubeTargetBytes(512, 1, 4 / 3));
        } finally {
            cleanup(cube, null);
        }
    });
});

describe("DW-1.5 only the skybox has a cube target", () => {
    test("no skybox, a six-face skybox and an unused panorama each add zero", async () => {
        const pano = await Cubemap.fromEquirectangular("blob:stars_panorama.jpg");
        const sixFace = await Cubemap.fromImages(
            "blob:px.jpg", "blob:nx.jpg",
            "blob:py.jpg", "blob:ny.jpg",
            "blob:pz.jpg", "blob:nz.jpg",
        );
        try {
            // No skybox at all.
            RenderSettings.skybox = null;
            const without = renderTargetBytes();

            // A six-face cube is uploaded as its faces; three builds no
            // equirectangular target for it.
            RenderSettings.skybox = sixFace;
            expect(renderTargetBytes()).toBe(without);

            // An equirectangular cubemap nobody assigns as the background has
            // no target either — only the skybox is drawn as a background.
            RenderSettings.skybox = pano;
            const withPanorama = renderTargetBytes();
            RenderSettings.skybox = null;
            expect(withPanorama - without).toBe(RGBA8_MIPPED);

            RenderSettings.skybox = sixFace;
            expect(renderTargetBytes()).toBe(without);
        } finally {
            cleanup(sixFace, null);
            if (pano.exists()) pano.destroyImmediate();
        }
    });
});

describe("DW-1.6 a dead skybox and a headless report", () => {
    test("a disposed skybox counts zero and still estimates its texture", async () => {
        const cube = await Cubemap.fromEquirectangular("blob:stars_panorama.jpg");
        try {
            RenderSettings.skybox = cube;
            expect(renderTargetBytes()).toBeGreaterThan(0);

            cube.dispose();

            // Three frees the cached target on the handle's dispose event, so
            // the size must not outlive the call.
            expect(renderTargetBytes()).toBe(0);
            // And the texture figure survives a disposed cubemap in the
            // registry without throwing.
            expect(() => cube._estimateVramBytes()).not.toThrow();
            expect(cube._estimateVramBytes()).toBe(0);
        } finally {
            cleanup(cube, null);
        }
    });

    test("a destroyed skybox counts zero", async () => {
        const cube = await Cubemap.fromEquirectangular("blob:stars_panorama.jpg");
        try {
            RenderSettings.skybox = cube;
            expect(renderTargetBytes()).toBeGreaterThan(0);

            cube.destroyImmediate();
            expect(cube.exists()).toBe(false);
            expect(renderTargetBytes()).toBe(0);
        } finally {
            cleanup(cube, null);
        }
    });

    test("the report is produced without a GL context", async () => {
        const cube = await Cubemap.fromEquirectangular("blob:stars_panorama.jpg");
        try {
            RenderSettings.skybox = cube;
            // No renderer, no GL context at all: the report still answers, and
            // the arithmetic term was added before the GL-backed parts were
            // read, so nothing about it needed a context.
            delete (globalThis as Record<string, unknown>).__webengine_application__;

            const report = MemoryProfiler.snapshot();
            expect(report.renderer).toBeNull();
            expect(() => MemoryProfiler.logReport()).not.toThrow();

            // With the stub back (no real GL context either) the term is there.
            installRenderer();
            expect(renderTargetBytes()).toBe(RGBA8_MIPPED);
        } finally {
            cleanup(cube, null);
        }
    });
});