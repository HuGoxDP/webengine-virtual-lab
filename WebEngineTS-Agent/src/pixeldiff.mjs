// The image diff behind screenshot_compare. `compareRgba` must stay self-contained: its source is embedded in the page expression.

/**
 * Per-pixel YIQ colour delta with anti-aliasing tolerance (the pixelmatch method).
 * @param {ArrayLike<number>} a RGBA bytes
 * @param {ArrayLike<number>} b RGBA bytes, same size
 * @param {number} w
 * @param {number} h
 * @param {number} threshold 0..1; a pixel differs when its delta exceeds 35215 * threshold^2
 * @returns {{ diffPixels: number, diff: Uint8ClampedArray }} diff is an RGBA image: red = changed, yellow = anti-aliasing, faded grey = same
 */
export function compareRgba(a, b, w, h, threshold) {
    const maxDelta = 35215 * threshold * threshold;
    const yOf = (r, g, bl) => r * 0.29889531 + g * 0.58662247 + bl * 0.11448223;
    const iOf = (r, g, bl) => r * 0.59597799 - g * 0.2741761 - bl * 0.32180189;
    const qOf = (r, g, bl) => r * 0.21147017 - g * 0.52261711 + bl * 0.31114694;
    const mix = (c, alpha) => 255 + (c - 255) * alpha;

    const delta = (p, q, from, to, yOnly) => {
        let r1 = p[from], g1 = p[from + 1], b1 = p[from + 2];
        let r2 = q[to], g2 = q[to + 1], b2 = q[to + 2];
        const a1 = p[from + 3], a2 = q[to + 3];
        if (a1 === a2 && r1 === r2 && g1 === g2 && b1 === b2) return 0;
        if (a1 < 255) { const k = a1 / 255; r1 = mix(r1, k); g1 = mix(g1, k); b1 = mix(b1, k); }
        if (a2 < 255) { const k = a2 / 255; r2 = mix(r2, k); g2 = mix(g2, k); b2 = mix(b2, k); }
        const y = yOf(r1, g1, b1) - yOf(r2, g2, b2);
        if (yOnly) return y;
        const i = iOf(r1, g1, b1) - iOf(r2, g2, b2);
        const qd = qOf(r1, g1, b1) - qOf(r2, g2, b2);
        const d = 0.5053 * y * y + 0.299 * i * i + 0.1957 * qd * qd;
        return y > 0 ? -d : d;
    };

    const manySiblings = (img, x1, y1) => {
        const x0 = Math.max(x1 - 1, 0), y0 = Math.max(y1 - 1, 0), x2 = Math.min(x1 + 1, w - 1), y2 = Math.min(y1 + 1, h - 1);
        const pos = (y1 * w + x1) * 4;
        let same = x1 === x0 || x1 === x2 || y1 === y0 || y1 === y2 ? 1 : 0;
        for (let x = x0; x <= x2; x++) {
            for (let y = y0; y <= y2; y++) {
                if (x === x1 && y === y1) continue;
                const o = (y * w + x) * 4;
                if (img[pos] === img[o] && img[pos + 1] === img[o + 1] && img[pos + 2] === img[o + 2] && img[pos + 3] === img[o + 3] && ++same > 2) return true;
            }
        }
        return false;
    };

    const antialiased = (img, x1, y1, other) => {
        const x0 = Math.max(x1 - 1, 0), y0 = Math.max(y1 - 1, 0), x2 = Math.min(x1 + 1, w - 1), y2 = Math.min(y1 + 1, h - 1);
        const pos = (y1 * w + x1) * 4;
        let same = x1 === x0 || x1 === x2 || y1 === y0 || y1 === y2 ? 1 : 0;
        let min = 0, max = 0, minX = 0, minY = 0, maxX = 0, maxY = 0;
        for (let x = x0; x <= x2; x++) {
            for (let y = y0; y <= y2; y++) {
                if (x === x1 && y === y1) continue;
                const d = delta(img, img, pos, (y * w + x) * 4, true);
                if (d === 0) {
                    if (++same > 2) return false;
                } else if (d < min) {
                    min = d; minX = x; minY = y;
                } else if (d > max) {
                    max = d; maxX = x; maxY = y;
                }
            }
        }
        if (min === 0 || max === 0) return false;
        return (manySiblings(img, minX, minY) && manySiblings(other, minX, minY)) || (manySiblings(img, maxX, maxY) && manySiblings(other, maxX, maxY));
    };

    const diff = new Uint8ClampedArray(w * h * 4);
    let diffPixels = 0;
    const paint = (pos, r, g, bl) => { diff[pos] = r; diff[pos + 1] = g; diff[pos + 2] = bl; diff[pos + 3] = 255; };
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const pos = (y * w + x) * 4;
            const d = delta(a, b, pos, pos, false);
            if (Math.abs(d) > maxDelta) {
                if (antialiased(a, x, y, b) || antialiased(b, x, y, a)) {
                    paint(pos, 255, 255, 0);
                } else {
                    diffPixels++;
                    paint(pos, 255, 0, 0);
                }
            } else {
                const grey = mix(yOf(a[pos], a[pos + 1], a[pos + 2]), 0.1 * a[pos + 3] / 255);
                paint(pos, grey, grey, grey);
            }
        }
    }
    return { diffPixels, diff };
}

/** The page expression: decodes both PNGs (base64) on a canvas, compares them, and answers the counts and the diff PNG. */
export const PAGE_DIFF = `async ({ expected, actual, threshold }) => {
    const compareRgba = ${compareRgba};
    const decode = b64 => new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("cannot decode the image"));
        img.src = "data:image/png;base64," + b64;
    });
    const canvasOf = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
    const pixels = img => {
        const ctx = canvasOf(img.naturalWidth, img.naturalHeight).getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, img.naturalWidth, img.naturalHeight);
    };
    const now = pixels(await decode(actual));
    let black = true;
    for (let i = 0; i < now.data.length && black; i += 4) black = (now.data[i] | now.data[i + 1] | now.data[i + 2]) === 0;
    const out = { width: now.width, height: now.height, black };
    if (expected === null) return out;
    const was = pixels(await decode(expected));
    if (was.width !== now.width || was.height !== now.height) return { ...out, sizeMismatch: { expected: { width: was.width, height: was.height }, actual: { width: now.width, height: now.height } } };
    const { diffPixels, diff } = compareRgba(was.data, now.data, now.width, now.height, threshold);
    if (diffPixels === 0) return { ...out, diffPixels };
    const canvas = canvasOf(now.width, now.height);
    canvas.getContext("2d").putImageData(new ImageData(diff, now.width, now.height), 0, 0);
    return { ...out, diffPixels, diffPng: canvas.toDataURL("image/png").split(",")[1] };
}`;
