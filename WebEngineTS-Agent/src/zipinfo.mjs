// A small look inside a built scenario ZIP (entry names and manifest) without a ZIP library.
import { inflateRawSync } from "node:zlib";

const MAX_LISTED = 50;

/** @returns {{ entries: number, scripts: string[], manifest: object | null }}  never throws; a bad ZIP gives entries 0 */
export function summarizeZip(buffer) {
    const empty = { entries: 0, scripts: [], manifest: null };
    try {
        let end = buffer.length - 22;
        while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end--;
        if (end < 0) return empty;
        const count = buffer.readUInt16LE(end + 10);
        const files = [];
        for (let p = buffer.readUInt32LE(end + 16), i = 0; i < count; i++) {
            if (buffer.readUInt32LE(p) !== 0x02014b50) break;
            const nameLen = buffer.readUInt16LE(p + 28);
            files.push({
                name: buffer.toString("utf8", p + 46, p + 46 + nameLen),
                method: buffer.readUInt16LE(p + 10), size: buffer.readUInt32LE(p + 20), offset: buffer.readUInt32LE(p + 42),
            });
            p += 46 + nameLen + buffer.readUInt16LE(p + 30) + buffer.readUInt16LE(p + 32);
        }
        const scripts = files.map(f => f.name).filter(n => /^scripts\/.*\.js$/.test(n)).slice(0, MAX_LISTED);
        return { entries: files.length, scripts, manifest: readManifest(buffer, files.find(f => f.name === "manifest.json")) };
    } catch {
        return empty;
    }
}

function readManifest(buffer, file) {
    if (!file) return null;
    try {
        const start = file.offset + 30 + buffer.readUInt16LE(file.offset + 26) + buffer.readUInt16LE(file.offset + 28);
        const raw = buffer.subarray(start, start + file.size);
        const { id, name, version, entryPoint } = JSON.parse((file.method === 8 ? inflateRawSync(raw) : raw).toString("utf8"));
        return { id, name, version, entryPoint };
    } catch {
        return null;
    }
}
