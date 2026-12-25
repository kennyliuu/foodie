import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(root, "public");
const libDir = join(root, "lib");
const port = Number(process.env.PORT || 3000);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
};

function send(res, status, body, headers = {}) {
  const payload = typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  const fallbackType =
    typeof body === "string"
      ? "text/plain; charset=utf-8"
      : Buffer.isBuffer(body)
        ? "application/octet-stream"
        : "application/json; charset=utf-8";
  res.writeHead(status, {
    "Content-Type": fallbackType,
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(payload);
}

async function serveStatic(req, res) {
  const url = new URL(req.url, "http://localhost");
  const requested = url.pathname === "/" ? "/index.html" : url.pathname;
  const safe = normalize(requested).replace(/^(\.\.[/\\])+/, "");
  const fromLib = safe === "/lib/roll-die.js" || safe === "lib/roll-die.js";
  const filePath = fromLib ? join(libDir, "roll-die.js") : join(publicDir, safe);
  const allowedRoot = fromLib ? libDir : publicDir;
  if (!filePath.startsWith(allowedRoot)) {
    send(res, 404, "Not found");
    return;
  }
  try {
    const body = await readFile(filePath);
    const type = MIME[extname(filePath)] || "application/octet-stream";
    const text = type.startsWith("text/") || type.includes("javascript") || type.includes("json") || type.includes("svg");
    send(res, 200, text ? body.toString("utf8") : body, {
      "Content-Type": type,
    });
  } catch {
    send(res, 404, "Not found");
  }
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === "GET" || req.method === "HEAD") {
      await serveStatic(req, res);
      return;
    }
    send(res, 405, "Method not allowed");
  } catch {
    send(res, 400, "Bad request");
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`foodie listening on ${port}`);
});
