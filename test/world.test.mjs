// v1.5: Cave World plots. Each person saves their own 16x16 plot; the cave reads them all, with a "still the same?" check.
import assert from "node:assert/strict";
import { makeApp, WORLD, cleanPlot, flyShell, plotOrigin, blastPlot } from "../netlify/lib/handler.mjs";
import { memStore } from "./mem-store.mjs";

const pushed = [];
const webpush = { generateVAPIDKeys: () => ({ publicKey: "P", privateKey: "Q" }), async sendNotification(sub, payload) { pushed.push(JSON.parse(payload)); } };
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

/* ---------- v1.6: raids. The server flies the shell; blocks heal after 2 hours; 10 hits a day; a push to the owner ---------- */
const C = await mk("Cat"), D = await mk("Dan"), E = await mk("Eve");
const cv2 = (await call("POST", "cave", { action: "create", name: "Raiders" }, C.t)).data.cave;
await call("POST", "cave", { action: "join", code: cv2.code }, D.t);
const wall = []; // Dan's house: a solid 6x6x4 block in the middle of his plot
for (let x = 5; x < 11; x++) for (let z = 5; z < 11; z++) for (let y = 0; y < 4; y++) wall.push([x, y, z, "stone"]);
assert.equal((await call("POST", "world/plot", { cells: wall }, D.t)).status, 200);
store._m.set(`subs/${D.id}`, JSON.stringify([{ endpoint: "https://push.test/d" }]));

// find a shot that lands on Dan's house with no wind (Cat is plot 0, Dan plot 1)
const noWind = () => store._m.set(`wwind/${C.id}`, JSON.stringify({ x: 0, z: 0 }));
const [dx, dz] = plotOrigin(1), [cx, cz] = plotOrigin(0);
const yaw = Math.atan2(-(dx + 8 - (cx + 2.5)), -(dz + 8 - (cz + 14.5)));
const danPlot = { origin: [dx, dz], cells: new Set(wall.map(([x, y, z]) => `${x},${y},${z}`)), list: wall };
let power = 0;
for (let p = 0; p <= 1; p += 0.005) { const f = flyShell([null, danPlot], 0, { yaw, elev: 45, power: p }, { x: 0, z: 0 }); if (f && f.at[1] > 0.3) { power = p; break; } }
assert.ok(power > 0, "some power lands on Dan's house");

let w2 = (await call("GET", "world", null, C.t)).data;
assert.equal(w2.shotsLeft, WORLD.shotsPerDay);
assert.ok(Math.hypot(w2.wind.x, w2.wind.z) <= WORLD.maxWind + 0.01, "the server picks the wind");
assert.equal((await call("POST", "world/shoot", { yaw, elev: 90, power }, C.t)).status, 400, "angles 5 to 80");
assert.equal((await call("POST", "world/shoot", { yaw, elev: 45, power: 2 }, C.t)).status, 400);
noWind();
let shot = (await call("POST", "world/shoot", { yaw, elev: 45, power, step: 1 }, C.t)).data;
assert.deepEqual(shot.hits, [], "a shell that burst early (on a tree) breaks nothing far away");
noWind();
shot = (await call("POST", "world/shoot", { yaw, elev: 45, power, step: 99999 }, C.t)).data;
assert.equal(shot.hits.length, 1, "a step past the real landing changes nothing: the server's own landing counts");
const knocked = shot.hits[0].blocks;
assert.ok(knocked > 0 && shot.hits[0].pid === D.id);
assert.equal(shot.shotsLeft, WORLD.shotsPerDay - 1);
const after = JSON.parse(store._m.get(`wplot/${D.id}`)).cells.length;
assert.equal(after, wall.length - knocked, "Dan's saved plot lost those blocks");
assert.equal(pushed.length, 1);
assert.match(pushed[0].title, /Cat hit your house/);
noWind();
await call("POST", "world/shoot", { yaw, elev: 45, power }, C.t);
assert.equal(pushed.length, 1, "at most one push an hour from the same shooter");

// blocks come back 2 hours later
clock += WORLD.heal + 1000;
w2 = (await call("GET", "world", null, D.t)).data;
assert.equal(w2.plots.find((p) => p.pid === D.id).cells.length, wall.length, "the house grew back");
assert.equal([...store._m.keys()].filter((k) => k.startsWith("wheal/")).length, 0);

// your own shell doesn't break your own house; the daily limit stops damage but not shooting
store._m.set(`wwind/${D.id}`, JSON.stringify({ x: 0, z: 0 }));
const self = flyShell([null, danPlot], 1, { yaw: 0, elev: 80, power: 0 }, { x: 0, z: 0 });
assert.ok(self, "straight up lands near your own cannon");
const day = new Date(clock + 8 * 3600e3).toISOString().slice(0, 10);
for (let i = 0; i < WORLD.shotsPerDay; i++) store._m.set(`wshot/${C.id}/${day}/${i}`, "0");
noWind();
shot = (await call("POST", "world/shoot", { yaw, elev: 45, power }, C.t)).data;
assert.equal(shot.limited, true);
assert.deepEqual(shot.hits, [], "out of shots for today: no damage");

// blastPlot: a hole, then whatever is left hanging falls
const tower = { origin: [0, 0], list: [[0, 0, 0, "wood"], [0, 1, 0, "wood"], [0, 2, 0, "wood"], [0, 3, 0, "wood"], [0, 4, 0, "wood"]] };
tower.cells = new Set(tower.list.map(([x, y, z]) => `${x},${y},${z}`));
assert.equal(blastPlot(tower, [0.5, 0.5, -1.5]).length, 5, "knock out the bottom and the rest falls");

// who's online: whoever asked in the last 25 seconds
w2 = (await call("GET", "world", null, C.t)).data;
assert.deepEqual(w2.online.sort(), [C.id, D.id].sort(), "both have Cave World open");
clock += 30000;
assert.deepEqual((await call("GET", "world", null, C.t)).data.online, [C.id], "Dan went quiet");
assert.equal((await call("POST", "world/shoot", { yaw, elev: 45, power }, E.t)).status, 409, "no cave, no shooting");

console.log("All Cave World plot checks passed.");
