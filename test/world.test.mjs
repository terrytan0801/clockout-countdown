// v1.5: Cave World plots. Each person saves their own 16x16 plot; the cave reads them all, with a "still the same?" check.
import assert from "node:assert/strict";
import { makeApp, WORLD, cleanPlot } from "../netlify/lib/handler.mjs";
import { memStore } from "./mem-store.mjs";

const webpush = { generateVAPIDKeys: () => ({ publicKey: "P", privateKey: "Q" }), async sendNotification() {} };
let clock = Date.UTC(2026, 11, 22, 2);
const store = memStore();
const app = makeApp({ store, webpush, now: () => clock, cache: {} });
const call = async (method, path, body, token) => { clock += 1; const r = await app.handle(new Request("https://x.test/api/" + path, { method, headers: token ? { authorization: "Bearer " + token } : {}, body: body ? JSON.stringify(body) : undefined })); return { status: r.status, data: await r.json() }; };
const mk = async (name) => { const d = (await call("POST", "signup", { name, h: 18, m: 0, pin: "1234" })).data; return { t: d.token, id: d.me.id }; };

/* ---------- what a plot may hold ---------- */
assert.deepEqual(cleanPlot([[0, 0, 0, "wood"], [15, 15, 15, "stairs/roof/3"], [3, 0, 4, "chair/x/1"]]).length, 3);
assert.deepEqual(cleanPlot([]), [], "an empty plot is fine");
assert.equal(cleanPlot([[16, 0, 0, "wood"]]), null, "off the plot");
assert.equal(cleanPlot([[0, 16, 0, "wood"]]), null, "too high");
assert.equal(cleanPlot([[0, -1, 0, "wood"]]), null, "under the ground");
assert.equal(cleanPlot([[0.5, 0, 0, "wood"]]), null, "whole cells only");
assert.equal(cleanPlot([[0, 0, 0, "lava"]]), null, "unknown material");
assert.equal(cleanPlot([[0, 0, 0, "slab/lava/0"]]), null, "a shape in an unknown material");
assert.equal(cleanPlot([[0, 0, 0, "chair/wood/0"]]), null, "furniture has its own colours");
assert.equal(cleanPlot([[0, 0, 0, "slab/wood/4"]]), null, "four turns only");
assert.equal(cleanPlot([[0, 0, 0, "wood"], [0, 0, 0, "stone"]]), null, "one piece a cell");
assert.equal(cleanPlot({}), null);
assert.equal(cleanPlot(Array.from({ length: WORLD.plot ** 2 * WORLD.maxH + 1 }, () => [0, 0, 0, "wood"])), null, "at most a full plot");

/* ---------- saving and reading ---------- */
const A = await mk("Ann"), B = await mk("Ben"), X = await mk("Xen");
assert.equal((await call("GET", "world", null, A.t)).status, 409, "no cave, no world");
const cave = (await call("POST", "cave", { action: "create", name: "Cave" }, A.t)).data.cave;
await call("POST", "cave", { action: "join", code: cave.code }, B.t);
let w = (await call("GET", "world", null, B.t)).data;
assert.deepEqual(w.plots, [], "nobody has built yet: everyone gets their starter house");
const rv0 = w.rv;
assert.equal((await call("GET", "world?rv=" + rv0, null, B.t)).data.same, true);

assert.equal((await call("POST", "world/plot", { cells: [[0, 0, 99, "wood"]] }, A.t)).status, 400);
assert.equal((await call("POST", "world/plot", { cells: [[1, 0, 1, "wood"], [1, 1, 1, "lamp/x/0"]] }, A.t)).data.ok, true);
w = (await call("GET", "world?rv=" + rv0, null, B.t)).data;
assert.notEqual(w.rv, rv0, "Ann's change shows up for Ben");
assert.deepEqual(w.plots.map((p) => [p.pid, p.cells.length]), [[A.id, 2]]);
assert.equal((await call("GET", "world?rv=" + w.rv, null, B.t)).data.same, true);

// someone outside the cave sees nothing of it
await call("POST", "cave", { action: "create", name: "Other" }, X.t);
assert.deepEqual((await call("GET", "world", null, X.t)).data.plots, []);

// deleting the account takes the plot with it
assert.ok(store._m.has(`wplot/${A.id}`));
await call("POST", "me", { action: "delete", pin: "1234" }, A.t);
assert.ok(!store._m.has(`wplot/${A.id}`), "the plot goes with the account");

console.log("All Cave World plot checks passed.");
