// v44: monster coins. Wages, streak bonus, filming, zap loot, fishing, little jobs at home, and the shop.
import assert from "node:assert/strict";
import { makeApp, COINS, SHOP } from "../netlify/lib/handler.mjs";
import { ringTimes } from "../netlify/lib/clips.mjs";
import { memStore } from "./mem-store.mjs";

const pushes = [];
const webpush = { generateVAPIDKeys: () => ({ publicKey: "P", privateKey: "Q" }), async sendNotification(sub, p) { pushes.push(JSON.parse(p)); } };
const SG = (d, h, m = 0) => Date.UTC(2026, 10, d, h - 8, m, 0); // November 2026, Singapore time
let clock = SG(10, 9); // Tue 10 Nov, 9 am
const store = memStore();
const app = makeApp({ store, webpush, now: () => clock, cache: {} });
const raw = (method, path, body, token) => { clock += 1; return app.handle(new Request("https://x.test/api/" + path, { method, headers: token ? { authorization: "Bearer " + token } : {}, body: body ? JSON.stringify(body) : undefined })); };
const call = async (...a) => { const r = await raw(...a); return { status: r.status, data: await r.json() }; };
const mk = async (name) => { const d = (await call("POST", "signup", { name, h: 18, m: 0, pin: "1234" })).data; await call("POST", "me", { action: "region", region: "none" }, d.token); return { t: d.token, id: d.me.id }; };
const me = async (who) => (await call("GET", "state", null, who.t)).data.me;
const coins = async (who) => (await me(who)).coins;
const open = (who) => call("POST", "ping", { open: true }, who.t);
const give = (who, n) => store._m.set(`led/${who.id}/${String(clock).padStart(13, "0")}-${Math.random().toString(16).slice(2, 8).padEnd(6, "0")}/${n}/test`, "0");

const A = await mk("Ann"), B = await mk("Ben"), C = await mk("Cat");
const cave = (await call("POST", "cave", { action: "create", name: "Cave" }, A.t)).data.cave;
for (const x of [B, C]) await call("POST", "cave", { action: "join", code: cave.code }, x.t);
// Monsters are random at sign-up; a Fluff's Cloud Shield (v50) would change the zap numbers, so nobody here is a Fluff.
for (const x of [A, B, C]) { const p = JSON.parse(store._m.get(`person/${x.id}`)); p.monster = 0; store._m.set(`person/${x.id}`, JSON.stringify(p)); }

/* ---------- welcome coins, then wages ---------- */
assert.equal(await coins(A), 0, "nothing until the app has been opened");
await open(A);
assert.equal(await coins(A), COINS.welcome, "100 welcome coins, and no wage before clock-out");
await open(A); await open(A);
assert.equal(await coins(A), COINS.welcome, "the welcome comes once");
clock = SG(10, 18, 1); await open(A);
assert.equal(await coins(A), COINS.welcome + COINS.day, "paid at clock-out time");
clock = SG(10, 21); await open(A);
assert.equal(await coins(A), COINS.welcome + COINS.day, "one wage a day");
// a new server (nothing remembered) doesn't pay twice either
const app2 = makeApp({ store, webpush, now: () => clock, cache: {} });
await app2.handle(new Request("https://x.test/api/ping", { method: "POST", headers: { authorization: "Bearer " + A.t }, body: "{}" }));
assert.equal(await coins(A), COINS.welcome + COINS.day);
let log = (await me(A)).coinLog;
assert.deepEqual(log.map((e) => [e.amt, e.why]), [[100, "welcome"], [COINS.day, "pay.2026-11-10"]]);

// Wed: only opened in the morning, so that day is paid the next time the app is opened
clock = SG(11, 9); await open(A);
assert.equal(await coins(A), COINS.welcome + COINS.day);
clock = SG(12, 8); await open(A);
assert.equal(await coins(A), COINS.welcome + 2 * COINS.day, "yesterday's wage arrives");
// Thu and Fri worked; the weekend pays nothing; a day off pays nothing
clock = SG(12, 19); await open(A); assert.equal(await coins(A), COINS.welcome + 3 * COINS.day);
clock = SG(13, 19); await open(A); assert.equal(await coins(A), COINS.welcome + 4 * COINS.day);
clock = SG(14, 19); await open(A); clock = SG(15, 19); await open(A);
assert.equal(await coins(A), COINS.welcome + 4 * COINS.day, "Saturday and Sunday: no wage");
// Mon is the 5th workday in a row: wage + streak bonus
clock = SG(16, 19); await open(A);
assert.equal(await coins(A), COINS.welcome + 5 * COINS.day + COINS.streak, "5 workdays in a row");
assert.ok((await me(A)).coinLog.some((e) => e.why === "streak.5"));
clock = SG(17, 9); await call("POST", "me", { action: "dayoff", on: true }, A.t);
clock = SG(17, 19); await open(A);
assert.equal(await coins(A), COINS.welcome + 5 * COINS.day + COINS.streak, "a day off isn't paid");
// overtime changes nothing: still one wage
clock = SG(18, 9); await call("POST", "ot", { on: true, end: null }, A.t); clock = SG(18, 23); await open(A);
const paidA = COINS.welcome + 6 * COINS.day + COINS.streak;
assert.equal(await coins(A), paidA);

/* ---------- filming ---------- */
const upload = async (who) => {
  clock += 1;
  const fd = new FormData();
  fd.append("video", new Blob([new Uint8Array(30_000).fill(7)], { type: "video/mp4" }), "clip"); fd.append("dur", "3");
  return (await app.handle(new Request("https://x.test/api/clip", { method: "POST", headers: { authorization: "Bearer " + who.t }, body: fd }))).status;
};
const rings = ringTimes(cave.id, "2026-11-19");
clock = rings[0] + 60e3; assert.equal(await upload(A), 200);
assert.equal(await coins(A), paidA + COINS.clip, "on time");
assert.equal(await upload(A), 200);
assert.equal(await coins(A), paidA + COINS.clip, "a retake isn't paid again");
clock = rings[1] + 30 * 60e3; assert.equal(await upload(A), 200);
assert.equal(await coins(A), paidA + COINS.clip + COINS.clipLate, "late");

/* ---------- zap loot ---------- */
await call("POST", "subscribe", { subscription: { endpoint: "https://push.test/a", keys: { p256dh: "k", auth: "a" } } }, A.t);
await open(B); // Ben: 100 welcome
give(B, 900);  // Ben now has 1000
const a0 = await coins(A), b0 = await coins(B);
assert.equal(b0, 1000 + ((await me(B)).coinLog.filter((e) => e.why.startsWith("pay.")).length * COINS.day));
const vA = (await call("GET", "state", null, A.t)).data.v;
pushes.length = 0;
let z = (await call("POST", "zap", { to: A.id }, B.t)).data;
const pct = z.took / a0 * 100;
assert.ok(z.took >= Math.floor(a0 * 0.01) && z.took <= Math.floor(a0 * 0.10), `took ${z.took} of ${a0} (${pct.toFixed(1)}%)`);
assert.equal(await coins(A), a0 - z.took); assert.equal(await coins(B), b0 + z.took, "what one loses the other gets");
assert.match(pushes[0].body, new RegExp(`took ${z.took} of your monster coins`));
assert.equal((await call("GET", "state?v=" + encodeURIComponent(vA), null, A.t)).data.same, undefined, "Ann's phone sees the loss on its next check");
assert.ok((await me(A)).coinLog.some((e) => e.why === `zapby.${B.id}` && e.amt === -z.took));
clock += 11 * 60e3; // cooldown over
const a2 = await coins(A);
z = (await call("POST", "zap", { to: A.id }, B.t)).data;
assert.ok(z.took >= Math.floor(a2 * 0.01) && z.took <= Math.floor(a2 * 0.10) && z.took > 0, "v48: every zap takes coins, not just the first of the day");
assert.equal(await coins(A), a2 - z.took);
// with a safe at home, half of Ann's coins are out of reach
give(A, 100000);
await call("POST", "home", { action: "add", kind: "safe", x: 500, y: 900 }, A.t);
const a1 = await coins(A);
for (let i = 0; i < 12; i++) { // 12 zaps from Cat: never more than 10% of half
  clock += 11 * 60e3;
  const before = await coins(A), took = (await call("POST", "zap", { to: A.id }, C.t)).data.took;
  assert.ok(took <= Math.floor(Math.floor(before * COINS.safeKeeps) * 0.10) && took >= Math.floor(Math.floor(before * COINS.safeKeeps) * 0.01), `safe: took ${took} of ${before}`);
}
assert.ok(a1 > 0);
// someone who has never opened the app since coins came gets the 100 welcome coins when first zapped, so there's something to take
const Z = await mk("Zed"); await call("POST", "cave", { action: "join", code: cave.code }, Z.t);
assert.equal(store._m.has(`paid/${Z.id}/welcome`), false);
const zt = (await call("POST", "zap", { to: Z.id }, B.t)).data.took;
assert.ok(zt >= 1 && zt <= 10, `took ${zt} of Zed's 100 welcome coins`);
assert.equal(await coins(Z), 100 - zt);
await open(Z); assert.equal((await me(Z)).coinLog.filter((e) => e.why === "welcome").length, 1, "opening the app later doesn't pay the welcome twice");
// someone with nothing loses nothing
const Y = await mk("Yan"); await call("POST", "cave", { action: "join", code: cave.code }, Y.t);
store._m.set(`paid/${Y.id}/welcome`, "0"); // welcomed, and it's all spent
assert.equal((await call("POST", "zap", { to: Y.id }, B.t)).data.took, 0);

/* ---------- little jobs at home ---------- */
assert.equal((await call("POST", "coins/act", { what: "water" }, B.t)).status, 404, "no plant yet");
await call("POST", "home", { action: "add", kind: "plant", x: 50, y: 900 }, A.t);
const b2 = await coins(B);
assert.equal((await call("POST", "coins/act", { what: "water" }, B.t)).data.won, COINS.water);
assert.equal((await call("POST", "coins/act", { what: "water" }, B.t)).status, 409);
assert.equal(await coins(B), b2 + COINS.water);
assert.equal((await call("POST", "coins/act", { what: "dance" }, B.t)).status, 400);
assert.deepEqual((await me(B)).did, { water: true, pet: false, vend: false });
const D = await mk("Dee"); await call("POST", "cave", { action: "join", code: cave.code }, D.t);

/* ---------- the shop ---------- */
const E = await mk("Eve"); await call("POST", "cave", { action: "join", code: cave.code }, E.t); await open(E);
const e0 = await coins(E); // welcome coins (and a wage if it's after clock-out)
assert.ok(e0 >= 100 && e0 < SHOP.rocket);
assert.equal((await call("GET", "home", null, E.t)).data.prices.rocket, SHOP.rocket);
let r = await call("POST", "home", { action: "add", kind: "rocket", x: 1, y: 1 }, E.t);
assert.equal(r.status, 402); assert.match(r.data.error, new RegExp(`You need ${SHOP.rocket - e0} more monster coins`));
assert.equal(await coins(E), e0, "nothing taken");
r = await call("POST", "home", { action: "add", kind: "rug", x: 300, y: 950 }, E.t);
assert.equal(r.status, 200); assert.equal(await coins(E), e0 - SHOP.rug);
const rug = r.data.items.find((i) => i.kind === "rug" && i.by === E.id);
assert.equal(rug.paid, SHOP.rug);
// anyone may move it, only Eve may sell it, and she gets half back
assert.equal((await call("POST", "home", { action: "move", id: rug.id, x: 400, y: 950 }, B.t)).status, 200);
assert.equal((await call("POST", "home", { action: "remove", id: rug.id }, B.t)).status, 403);
assert.equal((await call("POST", "home", { action: "remove", id: rug.id }, E.t)).status, 200);
assert.equal(await coins(E), e0 - SHOP.rug + Math.floor(SHOP.rug * COINS.refund));
// something from before v44 (free, no price in its key) can be cleared by its owner for nothing
store._m.set(`hi/${cave.id}/oldthing1/sofa/100/900/0/${E.id}`, "0");
const e3 = await coins(E);
assert.equal((await call("POST", "home", { action: "remove", id: "oldthing1" }, E.t)).status, 200);
assert.equal(await coins(E), e3);
// things left by someone who moved out can be cleared by anyone
r = await call("POST", "home", { action: "add", kind: "poster", x: 10, y: 300 }, E.t);
const poster = r.data.items.find((i) => i.kind === "poster" && i.by === E.id);
await call("POST", "cave", { action: "leave" }, E.t);
const b3 = await coins(B);
assert.equal((await call("POST", "home", { action: "remove", id: poster.id }, B.t)).status, 200);
assert.equal(await coins(B), b3, "no refund for someone else's thing");
// coffee machine: +10 on wages
give(B, 500); await call("POST", "home", { action: "add", kind: "coffee", x: 600, y: 900 }, B.t);
clock = SG(30, 9) + 40 * 864e5; // some Monday-ish workday far ahead; find a weekday
while ([0, 6].includes(new Date(clock + 8 * 3600e3).getUTCDay())) clock += 864e5;
await open(B); const b4 = await coins(B);
clock += 10 * 3600e3; await open(B);
const paidDays = (await me(B)).coinLog.filter((e) => e.why.startsWith("pay.")).pop();
assert.equal(paidDays.amt, COINS.day + COINS.coffee, "wage with the coffee machine");
assert.ok(await coins(B) >= b4 + COINS.day + COINS.coffee);

/* ---------- v78: the active bonus on wages, and the cave's rank boards ---------- */
for (let i = 0; i < 10; i++) { clock += 1000; assert.equal((await call("POST", "chat", { text: "hi " + i }, B.t)).status, 200); }
do clock += 864e5; while ([0, 6].includes(new Date(clock + 8 * 3600e3).getUTCDay()));
clock = clock - (clock % 864e5) + 1 * 3600e3; await open(B);          // 9 am SG: the day counts
clock += 10 * 3600e3; await open(B);                                  // 7 pm SG: paid, with 10 points (+5%)
const bonusPay = (await me(B)).coinLog.filter((e) => e.why.startsWith("pay.")).pop();
assert.equal(bonusPay.amt, Math.round((COINS.day + COINS.coffee) * 1.05), "10 chat messages in a week: +5% on the wage");
const ranks = (await call("GET", "ranks", null, B.t)).data;
assert.ok(ranks.boards.some((b) => b.id === "coins" && b.rows.some((r) => r.pid === B.id)), "B is on the coins board");
assert.equal(ranks.me.msgs, 10); assert.equal(ranks.me.pct, 5);

/* ---------- a long ledger is folded, and the balance stays the same ---------- */
for (let i = 0; i < 60; i++) { clock += 1000; give(C, 1); }
const c0 = await coins(C);
clock += 864e5; while ([0, 6].includes(new Date(clock + 8 * 3600e3).getUTCDay())) clock += 864e5;
await open(C);
const linesAfter = [...store._m.keys()].filter((k) => k.startsWith(`led/${C.id}/`)).length;
assert.ok(linesAfter <= 14, `ledger folded to ${linesAfter} lines`);
assert.ok(store._m.has(`coinbase/${C.id}`));
const c1 = await coins(C), wages = (await me(C)).coinLog.filter((e) => (e.why.startsWith("pay.") || e.why === "welcome") && e.id > String(clock - 60e3)).reduce((n, e) => n + e.amt, 0);
assert.equal(c1, c0 + wages, "same balance after folding (plus the wages that opening the app paid)");
clock += 12 * 3600e3; await open(C);
assert.ok(await coins(C) >= c0);

/* ---------- v79: wages arrive by themselves, twice over on a public holiday ---------- */
{
  const D = await mk("Dan"); await call("POST", "me", { action: "region", region: "sg" }, D.t);
  const wages = async () => (await me(D)).coinLog.filter((e) => /^(pay|holiday|leave)\./.test(e.why));
  clock = Date.UTC(2026, 11, 24, 17 - 8);                        // Thu 24 Dec, 5 pm SG: before Dan's 6 pm clock-out
  await app.payday(); assert.equal((await wages()).length, 0, "nothing before clock-out");
  clock = Date.UTC(2026, 11, 24, 18 - 8, 5);                     // 6:05 pm, and Dan never opened the app
  await app.payday(); assert.deepEqual((await wages()).map((e) => [e.amt, e.why]), [[COINS.day, "pay.2026-12-24"]], "paid without opening the app");
  await app.payday(); assert.equal((await wages()).length, 1, "once a day");
  clock = Date.UTC(2026, 11, 25, 18 - 8, 5);                     // Christmas Day: a public holiday in Singapore
  await app.payday(); assert.deepEqual((await wages()).pop(), { ...(await wages()).pop(), amt: 2 * COINS.day, why: "holiday.2026-12-25" }, "double on a public holiday");
  clock = Date.UTC(2026, 11, 26, 18 - 8, 5);                     // Saturday
  await app.payday(); assert.equal((await wages()).length, 2, "no wage at the weekend");
  clock = Date.UTC(2026, 11, 28, 9 - 8);                         // Monday: Dan takes the day off
  await call("POST", "me", { action: "dayoff", on: true }, D.t);
  clock = Date.UTC(2026, 11, 28, 18 - 8, 5);
  await app.payday(); assert.deepEqual((await wages()).map((e) => [e.amt, e.why]).pop(), [2 * COINS.day, "leave.2026-12-28"], "v81: a personal day off pays double");
  await app.payday(); assert.equal((await wages()).length, 3, "once");
  clock = Date.UTC(2026, 11, 29, 18 - 8, 5); await open(D);       // opening the app the same evening pays once, not twice
  await app.payday(); assert.equal((await wages()).filter((e) => e.why === "pay.2026-12-29").length, 1, "the app and the clock never both pay");
}

/* ---------- v81: 10 days of annual leave a year, each paying double ---------- */
{
  const L = await mk("Lee"); await call("POST", "me", { action: "region", region: "sg" }, L.t);
  const pays = async () => (await me(L)).coinLog.filter((e) => /^(pay|leave)\./.test(e.why));
  clock = Date.UTC(2026, 11, 30, 9 - 8);                          // Wed 30 Dec
  assert.deepEqual((await me(L)).leave, { left: 10, of: 10 }, "10 days to start with");
  await call("POST", "me", { action: "dayoff", on: true }, L.t);
  assert.equal((await me(L)).leave.left, 9, "today's day off counts");
  for (let d = 1; d <= 9; d++) store._m.set(`al/${L.id}/2026/2026-06-${String(d).padStart(2, "0")}`, "0"); // 9 used earlier this year
  clock = Date.UTC(2026, 11, 30, 18 - 8, 5);
  await app.payday(); assert.deepEqual((await pays()).map((e) => [e.amt, e.why]), [[2 * COINS.day, "leave.2026-12-30"]], "the 10th day off pays double");
  assert.equal((await me(L)).leave.left, 0, "none left");
  clock = Date.UTC(2026, 11, 31, 9 - 8);                          // Thu 31 Dec: another day off
  await call("POST", "me", { action: "dayoff", on: true }, L.t);
  clock = Date.UTC(2026, 11, 31, 18 - 8, 5);
  await app.payday(); assert.equal((await pays()).length, 1, "an 11th day off pays nothing");
  clock = Date.UTC(2027, 0, 4, 9 - 8);                            // Mon 4 Jan 2027: a new year
  assert.equal((await me(L)).leave.left, 10, "leave starts over on 1 January");
  await call("POST", "me", { action: "dayoff", on: true }, L.t);
  clock = Date.UTC(2027, 0, 4, 18 - 8, 5);
  await app.payday(); assert.deepEqual((await pays()).pop().why, "leave.2027-01-04", "paid double again");
}

/* ---------- v84: comments on the week's cartoon ---------- */
{
  const said = (await call("POST", "cartoon/comments", { text: "  Eugene so scary sia  ", ep: "5:59 PM" }, A.t));
  assert.equal(said.status, 200);
  assert.equal(said.data.comment.text, "Eugene so scary sia", "trimmed");
  assert.equal((await call("POST", "cartoon/comments", { text: "   " }, A.t)).status, 400, "no empty comments");
  const seen = (await call("GET", "cartoon/comments", null, B.t)).data;
  assert.deepEqual(seen.comments.map((c) => [c.name, c.text, c.ep]), [["Ann", "Eugene so scary sia", "5:59 PM"]], "the cave sees it");
  assert.match(seen.week, /^\d{4}-\d{2}-\d{2}$/);
  const admin = makeApp({ store, webpush, now: () => clock, cache: {}, adminKey: "test-admin-key" });
  const r = await admin.handle(new Request("https://x.test/api/admin/cartoon-comments", { headers: { "x-admin-key": "test-admin-key" } }));
  const items = (await r.json()).items;
  assert.deepEqual(items.map((c) => [c.name, c.cave, c.text]), [["Ann", "Cave", "Eugene so scary sia"]], "the admin sees every cave's comments");
}

/* ---------- v80: Shunyi's 300-coin apology, once ---------- */
{
  const S = await mk("Shun Yi"); await call("POST", "cave", { action: "join", code: cave.code }, S.t);
  await app.payday(); await app.payday();
  assert.deepEqual((await me(S)).coinLog.filter((e) => e.why.startsWith("sorry")).map((e) => [e.amt, e.why]), [[300, "sorry.v80"]], "300 coins back, once");
  const notes = (await call("GET", "chat", null, S.t)).data.messages.filter((m) => m.sys);
  assert.equal(notes.length, 1, "one note in her cave");
  assert.match(notes[0].text, /^Sorry Shun Yi! .*300 coins back/);
}

/* ---------- v89: a kopi for a cave-mate ---------- */
{
  give(A, 1000); const before = await coins(A);
  assert.equal((await call("POST", "kopi", { to: A.id }, A.t)).status, 400, "not for yourself");
  let r = await call("POST", "kopi", { to: B.id }, A.t);
  assert.equal(r.status, 200); assert.equal(await coins(A), before - COINS.kopi, "a kopi costs 20");
  assert.equal((await call("POST", "kopi", { to: B.id }, A.t)).status, 409, "one a day for the same friend");
  const st = (await call("GET", "state", null, B.t)).data.cave;
  assert.deepEqual(st.kopi, [{ to: B.id, from: A.id }], "the board shows who got a kopi from whom");
  const note = (await call("GET", "chat", null, B.t)).data.messages.filter((m) => m.sys).pop();
  assert.equal(note.text, "☕ Ann bought Ben a kopi!");
  const X = await mk("Xen"); give(X, 100);
  assert.equal((await call("POST", "kopi", { to: B.id }, X.t)).status, 409, "no cave, no kopi");
}

/* ---------- v89: the cave pays for the next cartoon ---------- */
{
  const { CARTOON_FUND, FILMS_MADE } = await import("../netlify/lib/handler.mjs");
  give(B, CARTOON_FUND); give(A, CARTOON_FUND);
  let f = (await call("GET", "cartoon/fund", null, A.t)).data.fund;
  assert.deepEqual([f.ep, f.raised, f.funded], [FILMS_MADE + 1, 0, null]);
  assert.equal((await call("POST", "cartoon/fund/topic", { text: "Payday" }, A.t)).status, 403, "no topic before it's paid for");
  await call("POST", "cartoon/fund", { amount: 1000 }, A.t);
  const bB = await coins(B);
  let r = await call("POST", "cartoon/fund", { amount: CARTOON_FUND }, B.t);
  assert.equal(r.data.gave, CARTOON_FUND - 1000, "only what's still needed is taken");
  assert.equal(await coins(B), bB - (CARTOON_FUND - 1000));
  f = r.data.fund;
  assert.equal(f.raised, CARTOON_FUND); assert.equal(f.funded.top, B.id, "Ben gave the most");
  assert.equal((await call("POST", "cartoon/fund", { amount: 5 }, A.t)).status, 409, "paid for: nothing more goes in");
  assert.equal((await call("POST", "cartoon/fund/topic", { text: "Payday" }, A.t)).status, 403, "only the top giver picks");
  r = await call("POST", "cartoon/fund/topic", { text: "How to Survive Payday" }, B.t);
  assert.equal(r.data.fund.funded.topic, "How to Survive Payday");
  const notes = (await call("GET", "chat", null, A.t)).data.messages.filter((m) => m.sys).map((m) => m.text);
  assert.ok(notes.some((x) => x.startsWith(`🎬 Episode ${FILMS_MADE + 1} is paid for! Ben gave the most`)));
  assert.ok(notes.some((x) => x === `🎬 Ben picked what Episode ${FILMS_MADE + 1} is about: "How to Survive Payday"`));
  f = (await call("GET", "cartoon/fund", null, A.t)).data.fund;
  assert.equal(f.ep, FILMS_MADE + 1, "the next fund waits until that film is made");
}

/* ---------- deleting the account removes the coins ---------- */
await call("POST", "me", { action: "delete" }, C.t);
assert.equal([...store._m.keys()].some((k) => ["led", "coinbase", "wv", "paid", "work"].some((p) => k === `${p}/${C.id}` || k.startsWith(`${p}/${C.id}/`))), false);

console.log("All monster coin checks passed.");
