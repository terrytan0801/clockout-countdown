// Local preview: serves public/ and runs the API against an in-memory store (no real push).
// node test/dev-server.mjs [port]      SHIFT_MS=<ms> shifts the server clock for testing
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { makeHandler } from "../netlify/lib/handler.mjs";
import { memStore } from "./mem-store.mjs";

const webpush = {
  generateVAPIDKeys: () => ({ publicKey: "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U", privateKey: "x" }),
  async sendNotification(sub, payload) { console.log("[push]", sub.endpoint, payload); },
};
const store = memStore();
const now = () => Date.now() + Number(process.env.SHIFT_MS || 0);
const seedMod = process.env.SEED ? await import("./seed.mjs") : null;
// CEX=1 runs the Cave Exchange on an in-memory PostgreSQL (PGlite; see db/test/pglite.mjs), with demo data if SEED=1.
const cexDb = process.env.CEX === "1" ? (await (await import("../db/test/pglite.mjs")).freshDb()).db : null;
const handle = makeHandler({ store, webpush, now, dev: process.env.DEV === "1", cache: {}, adminKey: process.env.ADMIN_KEY || (process.env.SEED === "1" ? "demo-admin" : null), ...(seedMod ? { fetchFn: seedMod.fakeFetch } : {}), cexDb });
if (seedMod) await seedMod.seed(store, now());
// SEED_COINS=<n> gives the seeded Terry that many coins, so the shop can be tried without waiting for payday.
if (seedMod && process.env.SEED_COINS) await store.set(`led/p-terry/0000000000001-aaaaaa/${Number(process.env.SEED_COINS) | 0}/test`, "0");
if (seedMod && cexDb) await (await import("./cex-seed.mjs")).seedExchange(handle, store);
const types = { ".wasm": "application/wasm", ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const root = fileURLToPath(new URL("../public/", import.meta.url));

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname.startsWith("/api/")) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const r = await handle(new Request(url, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }));
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); return;
  }
  const path = url.pathname === "/" ? "index.html" : url.pathname === "/admin" ? "admin.html" : url.pathname;
  const p = normalize(join(root, path));
  if (!p.startsWith(root)) { res.writeHead(403); res.end(); return; }
  try { const b = await readFile(p); res.writeHead(200, { "content-type": types[extname(p)] || "application/octet-stream" }); res.end(b); }
  catch { res.writeHead(404); res.end("not found"); }
}).listen(Number(process.argv[2] || 8888), () => console.log("http://localhost:" + (process.argv[2] || 8888)));
