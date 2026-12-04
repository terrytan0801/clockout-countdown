// v90: Siege. Build a house from wood, stone and glass; raid cave-mates' houses with ammo bought with coins.
import assert from "node:assert/strict";
import { makeApp, SIEGE, cleanHouse, blockCost } from "../netlify/lib/handler.mjs";
import { memStore } from "./mem-store.mjs";

const webpush = { generateVAPIDKeys: () => ({ publicKey: "P", privateKey: "Q" }), async sendNotification() {} };
const SG = (d, h, m = 0) => Date.UTC(2026, 11, d, h - 8, m, 0); // December 2026, Singapore time
let clock = SG(1, 10);
const store = memStore();
const app = makeApp({ store, webpush, now: () => clock, cache: {} });
const call = async (method, path, body, token) => { clock += 1; const r = await app.handle(new Request("https://x.test/api/" + path, { method, headers: token ? { authorization: "Bearer " + token } : {}, body: body ? JSON.stringify(body) : undefined })); return { status: r.status, data: await r.json() }; };
const mk = async (name) => { const d = (await call("POST", "signup", { name, h: 18, m: 0, pin: "1234" })).data; return { t: d.token, id: d.me.id }; };
const give = (who, n) => store._m.set(`led/${who.id}/${String(clock).padStart(13, "0")}-${Math.random().toString(16).slice(2, 8).padEnd(6, "0")}/${n}/test`, "0");
const coins = async (who) => (await call("GET", "state", null, who.t)).data.me.coins;

const A = await mk("Ann"), B = await mk("Ben"), X = await mk("Xen");
const cave = (await call("POST", "cave", { action: "create", name: "Cave" }, A.t)).data.cave;
await call("POST", "cave", { action: "join", code: cave.code }, B.t);
assert.equal((await call("GET", "siege", null, X.t)).status, 409, "no cave, no siege");

/* ---------- checking a house (v92: free-form pieces, anywhere on the plot, at any angle) ---------- */
const P = SIEGE.plot, one = (pc, mon = { x: 10, y: 22 }) => cleanHouse({ pieces: [pc], mon });
assert.ok(one({ id: "a", m: "wood", s: "l", x: 300, y: 11, a: 0.3 }), "a beam, tilted");
assert.equal(one({ id: "a", m: "wood", s: "t", x: 300, y: 38, a: 7 }).pieces[0].a, Math.round((7 - 2 * Math.PI) * 1e4) / 1e4, "angles are kept within a turn");
assert.equal(one({ id: "a", m: "wood", s: "b", x: P.w + 100, y: 22, a: 0 }), null, "off the plot");
assert.equal(one({ id: "a", m: "wood", s: "b", x: 100, y: P.h + 50, a: 0 }), null, "too high");
assert.equal(one({ id: "a", m: "gold", s: "b", x: 100, y: 22, a: 0 }), null, "unknown material");
assert.equal(one({ id: "a", m: "wood", s: "hex", x: 100, y: 22, a: 0 }), null, "unknown shape");
assert.equal(one({ id: "a", m: "wood", s: "b", x: "100", y: 22, a: 0 }), null, "numbers only");
assert.equal(one({ id: "a", m: "wood", s: "b", x: 100, y: 22, a: 0 }, { x: -5, y: 0 }), null, "the monster on the plot");
assert.equal(cleanHouse({ pieces: Array.from({ length: SIEGE.maxBlocks + 1 }, (_, i) => ({ id: "p" + i, m: "wood", s: "b", x: 100, y: 22, a: 0 })), mon: { x: 10, y: 22 } }), null, "at most maxBlocks");
assert.ok(cleanHouse({ pieces: Array.from({ length: SIEGE.maxBlocks }, (_, i) => ({ id: "p" + i, m: "wood", s: "b", x: 100, y: 22 + i, a: 0 })), mon: { x: 10, y: 22 } }), "piled up, overlaps are the physics' business");
assert.equal(blockCost({ m: "stone", s: "l" }), SIEGE.mats.stone * 3);

/* ---------- the first visit: a free hut and ten pebbles ---------- */
let s = (await call("GET", "siege", null, A.t)).data;
assert.equal(s.house.pieces.length, 8, "a little hut, with a slingshot on it");
assert.deepEqual(s.house.pieces.filter((b) => b.m === "weapon").map((b) => b.s), ["sling"]);
assert.equal(s.inv.sling, 1, "everyone has a slingshot");
assert.equal(s.inv.stone, undefined, "v94: no free ammo, it's all bought");
assert.equal(await coins(A), 0, "the hut is free");
assert.deepEqual(s.targets.map((p) => [p.name, p.house]), [["Ben", false]], "cave-mates are the targets");

// a grid house from v90-91 (dev only) starts over as the hut
store._m.set(`house/${B.id}`, JSON.stringify({ blocks: [{ id: "a", m: "wood", s: "b", x: 0, y: 0, r: 0 }], mon: { x: 4, y: 0 } }));
assert.equal((await call("GET", "siege", null, B.t)).data.house.pieces.length, 8);

/* ---------- building costs coins: only what's new; weapons are placed free but must be owned ---------- */
const hut = s.house, plain = hut.pieces.filter((b) => b.m !== "weapon");
const bigger = { mon: hut.mon, pieces: [...hut.pieces, { id: "n1", m: "stone", s: "b", x: 40, y: 22, a: 0 }] };
assert.equal((await call("POST", "siege/house", bigger, A.t)).status, 402, "no coins, no stone");
give(A, 2500);
let r = await call("POST", "siege/house", bigger, A.t);
assert.equal(r.data.cost, SIEGE.mats.stone, "only the new stone block is paid for");
assert.equal(await coins(A), 2500 - SIEGE.mats.stone);
r = await call("POST", "siege/house", { mon: hut.mon, pieces: hut.pieces }, A.t);
assert.equal(r.data.cost, 0, "taking a piece away costs nothing");
assert.equal((await call("POST", "siege/house", { mon: { x: 9999, y: 0 }, pieces: [] }, A.t)).status, 400);
const withCannon = { mon: hut.mon, pieces: [...hut.pieces, { id: "wc", m: "weapon", s: "cannon", x: 120, y: 30, a: 0 }] };
assert.equal((await call("POST", "siege/house", withCannon, A.t)).status, 400, "a cannon you don't own");
assert.equal((await call("POST", "siege/buy", { item: "cannon" }, A.t)).data.inv.cannon, 1);
assert.equal((await call("POST", "siege/house", withCannon, A.t)).data.cost, 0, "placing a weapon you own is free");
assert.equal(cleanHouse({ pieces: [{ id: "a", m: "weapon", s: "cannon", x: 1, y: 30, a: 0 }, { id: "b", m: "weapon", s: "cannon", x: 200, y: 30, a: 0 }], mon: { x: 10, y: 22 } }), null, "one of each weapon");
assert.equal((await call("POST", "siege/house", { mon: hut.mon, pieces: [...hut.pieces, { id: "rr", m: "wood", s: "r", x: 50, y: 8, a: 0 }] }, A.t)).status, 400, "rubble can't be added");

/* ---------- the shop: shared ammo ---------- */
give(B, 3000);
await call("GET", "siege", null, B.t);
assert.equal((await call("POST", "siege/buy", { item: "iron", n: 3 }, B.t)).data.inv.iron, 3);
assert.equal(await coins(B), 3000 - 3 * SIEGE.ammo.iron);
await call("POST", "siege/buy", { item: "stone", n: 10 }, B.t); await call("POST", "siege/buy", { item: "zap", n: 1 }, B.t);
assert.equal((await call("POST", "siege/buy", { item: "fan" }, B.t)).data.inv.fan, 1);
assert.equal((await call("POST", "siege/buy", { item: "fan" }, B.t)).status, 409, "a weapon is bought once");
assert.equal((await call("POST", "siege/buy", { item: "iron", n: 99 }, B.t)).status, 400);
assert.equal((await call("POST", "siege/buy", { item: "laser" }, B.t)).status, 400);

/* ---------- a raid: the house is left as it fell ---------- */
const before = { a: await coins(A), b: await coins(B) };
assert.equal((await call("POST", "siege/raid", { to: A.id, shots: [{ w: "sling", ammo: "bomb" }] }, B.t)).status, 402, "no bombs bought");
assert.equal((await call("POST", "siege/raid", { to: A.id, shots: [{ w: "cannon", ammo: "stone" }] }, B.t)).status, 400, "no cannon");
assert.equal((await call("POST", "siege/raid", { to: A.id, shots: [{ w: "fan" }, { w: "fan" }] }, B.t)).status, 400, "the fan works once a raid");
const shots = [{ w: "sling", ammo: "iron", a: -0.5, p: 0.9, s: 10 }, { w: "fan", s: 300 }, { w: "sling", ammo: "zap", x: 1250, s: 500 }, { w: "sling", ammo: "stone", a: -0.4, p: 1, s: 700, k: 760 }];
r = await call("POST", "siege/raid", { to: A.id, shots, broken: ["s1", "s5", "s5", "nope"], down: ["s7"], hit: true,
  end: [{ id: "s7", x: 330, y: 22, a: 1.57 }, { id: "s6", x: 900, y: 10, a: 0 }], endMon: { x: 310, y: 20 } }, B.t);
assert.equal(r.status, 200);
assert.deepEqual(r.data.broken.sort(), ["s1", "s5", "s7"], "broken and knocked over count, real pieces only, once");
const worth = (blockCost({ m: "wood", s: "b" }) + blockCost({ m: "glass", s: "b" }) + blockCost({ m: "wood", s: "t" })) * SIEGE.lootPerCoin + SIEGE.lootHit;
assert.equal(r.data.loot, Math.min(worth, Math.floor(before.a * SIEGE.lootPct / 100)), "loot is capped at 10% of the owner's coins");
assert.equal(await coins(A), before.a - r.data.loot); assert.equal(await coins(B), before.b + r.data.loot);
assert.equal((await call("POST", "siege/raid", { to: A.id, shots: [{ w: "sling", ammo: "stone" }] }, B.t)).status, 409, "once a day");
s = (await call("GET", "siege", null, A.t)).data;
const after = new Map(s.house.pieces.map((b) => [b.id, b]));
assert.ok(!after.has("s1") && !after.has("s5"), "broken pieces are gone");
assert.equal(s.house.pieces.filter((b) => b.s === "r").length, 4, "two chunks of rubble for each");
assert.deepEqual([after.get("s7").x, after.get("s7").a], [330, 1.57], "a knocked-over piece stays where it fell");
assert.ok(!after.has("s6"), "knocked off the plot: gone");
assert.deepEqual(s.house.mon, { x: 310, y: 20 });
assert.equal(s.raids[0].name, "Ben"); assert.equal(s.raids[0].loot, r.data.loot);
// v91: the raid can be played again: the house as it stood before, and every shot with its step
assert.equal(s.raids[0].scene, undefined, "the list stays light");
const rp = (await call("GET", `siege/replay?id=${s.raids[0].id}`, null, A.t)).data.raid;
assert.equal(rp.scene.to.pieces.length, 9, "Ann's house as Ben saw it, before anything fell");
assert.deepEqual(rp.shots.map((x) => [x.w, x.ammo, x.s, x.k, x.x]), [["sling", "iron", 10, undefined, undefined], ["fan", undefined, 300, undefined, undefined], ["sling", "zap", 500, undefined, 1250], ["sling", "stone", 700, 760, undefined]]);
assert.equal((await call("GET", `siege/replay?id=${s.raids[0].id}`, null, B.t)).status, 404, "only your own house's raids");
assert.equal((await call("GET", "siege/replay?id=../x", null, A.t)).status, 404);
const inv = (await call("GET", "siege", null, B.t)).data.inv;
assert.deepEqual([inv.iron, inv.zap, inv.stone, inv.fan], [2, 0, 9, 1], "ammo is used up; the fan is kept");
const note = (await call("GET", "chat", null, A.t)).data.messages.filter((m) => m.sys).pop();
assert.match(note.text, /^💥 Ben raided Ann's house: 3 pieces down, a direct hit on the monster/);
// clearing rubble is free; rebuilding pays for new pieces
const bA = await coins(A), cleared = s.house.pieces.filter((b) => b.s !== "r");
r = await call("POST", "siege/house", { mon: s.house.mon, pieces: cleared }, A.t);
assert.equal(r.data.cost, 0, "clearing rubble is free");
r = await call("POST", "siege/house", { mon: s.house.mon, pieces: [...cleared, { id: "n2", m: "wood", s: "b", x: 256, y: 22, a: 0 }] }, A.t);
assert.equal(r.data.cost, SIEGE.mats.wood, "a new block is paid for");
assert.equal(await coins(A), bA - SIEGE.mats.wood);
// the next day Ben can raid again; outsiders never can
clock = SG(2, 10);
assert.equal((await call("POST", "siege/raid", { to: A.id, shots: [{ w: "sling", ammo: "stone" }] }, B.t)).status, 200);
assert.equal((await call("POST", "siege/raid", { to: A.id, shots: [{ w: "sling", ammo: "stone" }] }, X.t)).status, 409, "Xen has no cave");
assert.ok((await call("GET", `siege/house?pid=${A.id}`, null, B.t)).data.house.pieces.length > 0, "a cave-mate's house can be looked at");

/* ---------- deleting the account removes the house ---------- */
await call("POST", "me", { action: "delete" }, A.t);
assert.equal([...store._m.keys()].some((k) => ["house/", "hbroken/", "inv/", "raid/"].some((p) => k.startsWith(p + A.id))), false);

console.log("All siege checks passed.");
