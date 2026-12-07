// The only socket the Agent opens: a static server on 127.0.0.1 for the host page, the engine bundle and the scenario ZIP.
import http from "node:http";
import { readFileSync } from "node:fs";
import { hostHtml } from "./host.mjs";

/** @param {{ engineFile: string, write?: boolean }} options */
export async function startServer({ engineFile, write = false }) {
    const engine = readFileSync(engineFile);
    let zip = Buffer.alloc(0);
    let port = 0;

    const routes = {
        "/": () => ["text/html; charset=utf-8", Buffer.from(hostHtml({ write }))],
        "/engine.js": () => ["text/javascript", engine],
        "/scenario.zip": () => ["application/zip", zip],
    };

    const server = http.createServer((req, res) => {
        // A DNS-rebinding page must not be able to read the scenario through this socket.
        const hostOk = req.headers.host === `127.0.0.1:${port}`;
        const route = hostOk && (req.method === "GET" || req.method === "HEAD") ? routes[(req.url ?? "").split("?")[0]] : undefined;
        if (!route) {
            res.writeHead(hostOk ? 404 : 403).end();
            return;
        }
        const [type, body] = route();
        res.writeHead(200, { "content-type": type, "cache-control": "no-store", "content-length": body.length });
        res.end(req.method === "HEAD" ? undefined : body);
    });
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    port = server.address().port;

    return {
        origin: `http://127.0.0.1:${port}`,
        setZip(buffer) { zip = buffer; },
        close: () => new Promise(resolve => { server.close(() => resolve()); server.closeAllConnections(); }),
    };
}
