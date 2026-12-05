// Measures a scenario ZIP's time to first frame: node scripts/measure-first-frame.mjs <zip> [--gpu]
import http from "node:http";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadPlaywright } from "../src/playwright.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const [zipPath] = process.argv.slice(2);
const gpu = process.argv.includes("--gpu");
const zip = readFileSync(zipPath);
const engine = readFileSync(join(HERE, "../engine/WebEngineTS.standalone.js"));
const html = `<!doctype html><script type="importmap">{"imports":{"WebEngineTS":"/engine.js"}}</script>
<canvas id="c" width="1280" height="720"></canvas>
<script type="module">
import { Application } from "/engine.js";
const app = new Application(document.getElementById("c"));
const t0 = performance.now();
const sc = await app.loadScenarioFromBuffer(await (await fetch("/s.zip")).arrayBuffer());
const loadMs = performance.now() - t0;
while (sc.timeToFirstFrame < 0) await new Promise(r => requestAnimationFrame(r));
window.__r = { loadMs, ttff: sc.timeToFirstFrame, total: performance.now() - t0 };
</script>`;
const server = http.createServer((q, s) => {
    const [type, body] = q.url === "/engine.js" ? ["text/javascript", engine] : q.url === "/s.zip" ? ["application/zip", zip] : ["text/html", html];
    s.writeHead(200, { "content-type": type }); s.end(body);
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const { chromium } = loadPlaywright(HERE);
const args = gpu ? ["--ignore-gpu-blocklist"] : ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
const t0 = Date.now();
const browser = await chromium.launch({ channel: "msedge", headless: !gpu, args });
const launchMs = Date.now() - t0;
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on("pageerror", e => console.log("pageerror", e.message));
const t1 = Date.now();
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.waitForFunction(() => window.__r, null, { timeout: 180000, polling: 100 });
console.log(JSON.stringify({ mode: gpu ? "gpu" : "software", launchMs, wallMs: Date.now() - t1, ...(await page.evaluate(() => window.__r)) }));
await browser.close(); server.close();
