import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { CUISINES } from "./lib/cuisines.js";
import { rankPlaces } from "./lib/rank.js";

const root = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(root, "public");
const libDir = join(root, "lib");
const port = Number(process.env.PORT || 3000);
const placesKey = process.env.GOOGLE_PLACES_API_KEY || "";

const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.location",
  "places.rating",
  "places.userRatingCount",
  "places.currentOpeningHours",
  "places.googleMapsUri",
].join(",");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
};

const hits = new Map();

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

function clientIp(req) {
  return req.socket.remoteAddress || "unknown";
}

function allowSearch(ip) {
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const recent = (hits.get(ip) || []).filter((time) => now - time < windowMs);
  if (recent.length >= 20) {
    hits.set(ip, recent);
    return false;
  }
  recent.push(now);
  hits.set(ip, recent);
  return true;
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4096) throw new Error("too_large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

function validCoordinate(value, min, max) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

async function searchType(type, rankPreference, origin) {
  const response = await fetch("https://places.googleapis.com/v1/places:searchNearby", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": placesKey,
      "X-Goog-FieldMask": FIELD_MASK,
    },
    body: JSON.stringify({
      includedTypes: [type],
      maxResultCount: 20,
      rankPreference,
      languageCode: "zh-TW",
      regionCode: "TW",
      locationRestriction: {
        circle: {
          center: { latitude: origin.latitude, longitude: origin.longitude },
          radius: 2000,
        },
      },
    }),
  });

  if (!response.ok) {
    const error = new Error("places_failed");
    error.status = response.status;
    throw error;
  }
  const data = await response.json();
  return Array.isArray(data.places) ? data.places : [];
}

async function mapPool(items, limit, worker) {
  const results = [];
  let index = 0;
  async function run() {
    while (index < items.length) {
      const current = index;
      index += 1;
      results[current] = await worker(items[current]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

async function searchCuisine(cuisine, origin) {
  const types = CUISINES[cuisine];
  const jobs = types.flatMap((type) => [
    { type, rankPreference: "POPULARITY" },
    { type, rankPreference: "DISTANCE" },
  ]);
  const batches = await mapPool(jobs, 4, (job) => searchType(job.type, job.rankPreference, origin));
  return rankPlaces(batches.flat(), origin);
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
    if (req.method === "GET" && req.url === "/api/health") {
      send(res, 200, { placesKeyConfigured: Boolean(placesKey) });
      return;
    }

    if (req.method === "POST" && req.url === "/api/search") {
      if (!allowSearch(clientIp(req))) {
        send(res, 429, { error: "rate_limited", message: "查詢太頻繁，請稍後再試。" });
        return;
      }
      const body = await readJson(req);
      if (!CUISINES[body.cuisine]) {
        send(res, 400, { error: "bad_cuisine", message: "請選擇一種料理。" });
        return;
      }
      if (!validCoordinate(body.latitude, -90, 90) || !validCoordinate(body.longitude, -180, 180)) {
        send(res, 400, { error: "bad_location", message: "位置無效。" });
        return;
      }
      if (!placesKey) {
        send(res, 503, {
          error: "missing_key",
          message: "需要 Google Places API 金鑰才能搜尋附近餐廳。",
        });
        return;
      }
      const restaurants = await searchCuisine(body.cuisine, {
        latitude: body.latitude,
        longitude: body.longitude,
      });
      send(res, 200, { restaurants });
      return;
    }

    if (req.method === "GET" || req.method === "HEAD") {
      await serveStatic(req, res);
      return;
    }

    send(res, 405, "Method not allowed");
  } catch (error) {
    if (error?.message === "places_failed") {
      send(res, 502, { error: "places_failed", message: "這次沒辦法向 Google 地圖取得餐廳資料，請再試一次。" });
      return;
    }
    send(res, 400, { error: "bad_request", message: "請求無效。" });
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`foodie listening on ${port}`);
});
