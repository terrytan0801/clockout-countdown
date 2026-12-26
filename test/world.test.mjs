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
for (let p = 0; p <= 1; p += 0.005) { const [f] = flyShell([null, danPlot], 0, { yaw, elev: 45, power: p }, { x: 0, z: 0 }); if (f && f.at[1] > 0.3) { power = p; break; } }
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
const [self] = flyShell([null, danPlot], 1, { yaw: 0, elev: 80, power: 0 }, { x: 0, z: 0 });
assert.ok(self, "straight up lands near your own cannon");
const day = new Date(clock + 8 * 3600e3).toISOString().slice(0, 10);
for (let i = 0; i < WORLD.shotsPerDay; i++) store._m.set(`wshot/${C.id}/${day}/${i}`, "0");
noWind();
shot = (await call("POST", "world/shoot", { yaw, elev: 45, power }, C.t)).data;
assert.equal(shot.limited, true);
assert.deepEqual(shot.hits, [], "out of shots for today: no damage");

// blastPlot: a hole, then whatever is left hanging falls
const plotOf = (list) => ({ origin: [0, 0], list, cells: new Set(list.map(([x, y, z]) => `${x},${y},${z}`)) });
const box = (x0, x1, y0, y1, z0, z1, v = "stone") => { const l = []; for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) l.push([x, y, z, v]); return l; };
const walls = (w, h, d, v) => box(0, w - 1, 0, h - 1, 0, d - 1, v).filter(([x, , z]) => x === 0 || z === 0 || x === w - 1 || z === d - 1);
assert.equal(blastPlot(plotOf(box(0, 0, 0, 4, 0, 0)), [0.5, 0.5, -1.5]).length, 5, "knock out the bottom and the rest falls");

/* ---------- v1.14: buildings come down when what's left can't carry them ---------- */
const tall = plotOf(walls(5, 12, 5)), low = plotOf(walls(7, 3, 6)), front = (d) => [2.5, 1.5, d - 0.1]; // where a shell bursts: just inside the front wall
assert.ok(blastPlot(tall, front(5)).length > 160, "a tall tower with its front knocked out at the bottom comes down");
assert.ok(tall.list.every(([, y]) => y < 3), "all that's left is the stump");
assert.ok(blastPlot(low, front(6)).length < 25, "a low house with one hole in the wall still stands");
const again = low.list.length;
assert.deepEqual(blastPlot(low, [3, 9, 3]), [], "a shell that breaks nothing brings nothing down");
assert.equal(low.list.length, again);
const roof = plotOf([...walls(10, 3, 6), ...box(0, 9, 3, 3, 0, 5)]); // a flat roof on four walls: take away the right half of the walls
roof.list = roof.list.filter(([x, y]) => y === 3 || x < 5 || (x === 9 && y === 0));
assert.deepEqual(blastPlot(roof, [0.5, 0.5, 2.5], "rocket").filter(([, y]) => y === 3), [], "a roof that already reached out that far stays: the hit was elsewhere");
const roof2 = plotOf([...walls(10, 3, 6), ...box(0, 9, 3, 3, 0, 5)]);
for (const x of [6, 9]) for (const z of [0.5, 5.5]) blastPlot(roof2, [x + 0.5, 0.5, z]);
blastPlot(roof2, [9.5, 1, 3]);
assert.ok(!roof2.list.some(([x, y]) => y === 3 && x === 9), "the end of a roof with no wall under it falls");
assert.ok(roof2.list.some(([x, y]) => y === 3 && x === 0), "the end still on its walls stays");
const umbrella = plotOf([...box(7, 7, 0, 5, 7, 7), ...box(2, 12, 6, 6, 2, 12, "wood")]);
assert.ok(blastPlot(umbrella, [2.5, 7.4, 2.5]).length < 15, "nicking the edge of a roof on one pole doesn't bring it down");
assert.equal(umbrella.list.filter(([, y]) => y < 6).length, 6);
assert.ok(blastPlot(umbrella, [7.5, 1, 9]).length > 100, "knocking the pole out does");
const steps = plotOf(box(0, 0, 0, 0, 0, 5).map(([, , z]) => [z, z, 0, "stairs/roof/3"])); // blocks that only share edges, like a stepped roof
assert.equal(blastPlot(steps, [5.5, 5.5, 2.9]).length, 1, "stair-steps hold on by their edges");
const two = plotOf([...walls(5, 12, 5), ...walls(5, 12, 5).map(([x, y, z, v]) => [x + 9, y, z, v])]);
blastPlot(two, front(5));
assert.equal(two.list.filter(([x]) => x >= 9).length, 192, "the tower next door isn't touched");

/* ---------- v1.14: weapons ---------- */
const fly = (weapon, power, elev = 45, caps = []) => flyShell([], 0, { yaw, elev, power, weapon }, { x: 0, z: 0 }, caps);
const far = (b) => Math.hypot(b.at[0] - cx - 2.5, b.at[2] - cz - 14.5);
assert.ok(far(fly("bomb", 0.6)[0]) < far(fly("shell", 0.6)[0]), "the big bomb doesn't fly as far");
assert.ok(far(fly("rocket", 0.1, 10)[0]) > 1.5 * far(fly("shell", 34 / 46, 10)[0]), "a rocket flies straight while it burns, a shell at that speed falls");
assert.ok(far(fly("rocket", 0.1, 10)[0]) > far(fly("rocket", 0, 10)[0]), "holding longer burns longer");
const five = fly("cluster", 0.5);
assert.equal(five.length, 5, "a cluster shell opens into five");
assert.ok(Math.abs(far(five[1]) - far(five[2])) > 4 && new Set(five.map((b) => b.at.map(Math.round).join())).size === 5, "and they spread");
assert.equal(fly("cluster", 0.5, 45, [3]).length, 1, "one that hits something on the way up goes off whole");
assert.deepEqual(fly("cluster", 0.5, 45, [100, 120, 100, 110, 100]).map((b) => b.step), [100, 100, 100, 110, 120], "the game says where each one burst");
const mixed = () => plotOf([...box(0, 9, 0, 2, 0, 0, "wood"), ...box(0, 9, 3, 5, 0, 0, "stone")]);
const burnt = blastPlot(mixed(), [5, 1.5, 1], "fire");
assert.ok(burnt.filter(([, , , v]) => v === "wood").length > 18, "fire spreads through wood");
assert.ok(blastPlot(plotOf(box(0, 9, 0, 5, 0, 0)), [5, 1.5, 1], "fire").length < 8, "stone doesn't burn");
assert.ok(burnt.some(([, , , v]) => v === "stone"), "and stone on a burnt wall comes down with it");
const bolt = blastPlot(plotOf(box(0, 5, 0, 15, 0, 5)), [2.5, 16, 2.5], "zap");
assert.equal(bolt.length, 9 * 16, "ZAP goes all the way down");
assert.equal((await call("POST", "world/shoot", { yaw, elev: 45, power, weapon: "nuke" }, C.t)).status, 400, "known weapons only");
assert.equal((await call("POST", "world/shoot", { yaw, elev: 45, power, weapon: "toString" }, C.t)).status, 400);

// the game breaks things by the same rules. Its autotest (world-godot/main.gd) prints these two "AUTOTEST parity" lines: when the
// weapons, the flight or the collapse change, change both sides and paste the new lines here
const LANDS = "shell 74@-29.38,63.55 | bomb 61@-23.80,71.09 | cluster 74@-29.38,63.55 | cluster 74@-30.66,62.02 | cluster 74@-28.09,65.08 | cluster 74@-27.85,62.26 | cluster 74@-30.90,64.84 | rocket 222@-102.67,-46.55 | fire 69@-27.04,66.70 | zap 74@-29.38,63.55";
const FALLS = "tower/shell 20+161 | tower/bomb 41+151 | tower/cluster 20+161 | tower/rocket 18+0 | tower/fire 5+0 | tower/zap 36+0 | hut/shell 18+0 | hut/bomb 40+0 | hut/cluster 18+0 | hut/rocket 14+0 | hut/fire 62+0 | hut/zap 12+0";
const lands = Object.keys(WORLD.weapons).flatMap((weapon) => flyShell([], 0, { yaw: 0.7, elev: 25, power: 0.25, weapon }, { x: 1.5, z: -2 }).map((b) => ({ weapon, ...b })));
assert.equal(lands.length, LANDS.split(" | ").length);
LANDS.split(" | ").forEach((g, i) => {
  const [weapon, step, x, z] = g.split(/[ @,]/), b = lands[i];
  assert.ok(b.weapon === weapon && b.step === +step && Math.hypot(b.at[0] - x, b.at[2] - z) < 0.05, `lands where the game does: ${g}, not ${b.weapon} ${b.step}@${b.at[0]},${b.at[2]}`);
});
for (const g of FALLS.split(" | ")) {
  const [, shape, weapon, gone, fell] = g.match(/^(\w+)\/(\w+) (\d+)\+(\d+)$/);
  const p = shape === "tower" ? plotOf(walls(5, 12, 5)) : plotOf(box(0, 7, 0, 4, 0, 6, "wood").filter(([x, y, z]) => x === 0 || z === 0 || x === 7 || z === 6 || y === 4));
  assert.equal(blastPlot(p, shape === "tower" ? [2.5, 1.5, 4.9] : [4, 1.5, 6.9], weapon).length, +gone + +fell, `the same blocks go as in the game: ${g}`);
}

// who's online: whoever asked in the last 25 seconds
w2 = (await call("GET", "world", null, C.t)).data;
assert.deepEqual(w2.online.sort(), [C.id, D.id].sort(), "both have Cave World open");
clock += 30000;
assert.deepEqual((await call("GET", "world", null, C.t)).data.online, [C.id], "Dan went quiet");
assert.equal((await call("POST", "world/shoot", { yaw, elev: 45, power }, E.t)).status, 409, "no cave, no shooting");

// a real raid with the big bomb
clock += 25 * 3600e3; // a new day: shots again
store._m.set(`wwind/${C.id}`, JSON.stringify({ x: 0, z: 0 }));
shot = (await call("POST", "world/shoot", { yaw, elev: 45, power, weapon: "bomb", steps: ["x", -1, null] }, C.t)).data;
assert.equal(shot.limited, false);
let boom = 0; // the big bomb is slower: find a power that lands on Dan's house
for (let p = 0; p <= 1 && !boom; p += 0.005) { const [f] = flyShell([null, danPlot], 0, { yaw, elev: 45, power: p, weapon: "bomb" }, { x: 0, z: 0 }); if (f && f.at[1] > 0.3) boom = p; }
noWind();
shot = (await call("POST", "world/shoot", { yaw, elev: 45, power: boom, weapon: "bomb" }, C.t)).data;
assert.ok(shot.hits[0].blocks > knocked, "the big bomb breaks more than a shell");
assert.equal(JSON.parse(store._m.get(`wplot/${D.id}`)).cells.length, wall.length - shot.hits[0].blocks);

console.log("All Cave World plot checks passed.");
