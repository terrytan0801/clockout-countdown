// Cave Exchange phase 5: dividends, the financial report and corporate actions (pause, resume, split, delist),
// through the exchange's routes, on an in-memory PostgreSQL (PGlite).
//   node db/test/exchange-company.test.mjs      (see pglite.mjs for the one-off install)
import assert from "node:assert/strict";
import { freshDb } from "./pglite.mjs";
import { makeExchange } from "../../netlify/lib/exchange/index.mjs";

const { db, q } = await freshDb();
const cex = makeExchange({ db });
const P = (id, name) => ({ id: `p-${id.repeat(6)}`, name, cave: "c-1" });
const ann = P("a", "Ann"), ben = P("b", "Ben"), cat = P("c", "Cat");
let k = 0;
const key = () => `key-${String(++k).padStart(8, "0")}`;
const call = (me, route, method = "GET", body, query) => cex.handle(me, route, method, body, query);
const ok = async (p, what) => { const r = await p; assert.equal(r.status, 200, `${what}: ${JSON.stringify(r.body)}`); return r.body; };
const err = async (p, status, re, what) => { const r = await p; assert.equal(r.status, status, `${what}: ${JSON.stringify(r.body)}`); assert.match(r.body.error, re, what); };
const recon = async (what) => {
  for (const v of ["recon_shares", "recon_holdings", "recon_wallets", "recon_company_accounts", "recon_reservations", "recon_bridge"]) {
    assert.deepEqual(await q(`SELECT * FROM ${v}`), [], `${what}: ${v} is empty`);
  }
};
const cash = async (me) => (await q("SELECT balance FROM wallets WHERE player_id = $1", [me.id]))[0].balance;
const held = async (me) => (await q("SELECT qty FROM share_holdings WHERE holder_type = 'PLAYER' AND holder_id = $1", [me.id]))[0].qty;
let dn = 0;
async function deposit(me, amt) {
  await db.tx(async (x) => {
    const id = `00000000-0000-4000-8000-${String(++dn).padStart(12, "0")}`;
    await x("INSERT INTO players (id, name) VALUES ($1, $2) ON CONFLICT DO NOTHING", [me.id, me.name]);
    await x("INSERT INTO wallets (player_id) VALUES ($1) ON CONFLICT DO NOTHING", [me.id]);
    await x("INSERT INTO bridge_transfers (id, player_id, direction, amount, state) VALUES ($1, $2, 'DEPOSIT', $3, 'COMPLETED')", [id, me.id, amt]);
    const [w] = await x("UPDATE wallets SET balance = balance + $2 WHERE player_id = $1 RETURNING balance", [me.id, amt]);
    await x(`INSERT INTO coin_ledger (txn_id, account_type, account_id, amount, balance_after, kind) VALUES
      ($1, 'PLAYER', $2, $3, $4, 'deposit'), ($1, 'BRIDGE', 'bridge', -$3, NULL, 'deposit')`, [id, me.id, amt, w.balance]);
  });
}

/* ---------- a listed company: Ann founded ANN (5000 shares); Ben and Cat bought the 1000 public ones at 10 ---------- */
for (const p of [ben, cat]) await deposit(p, 20000);
await ok(call(ann, "company/create", "POST", { name: "Ann Co", symbol: "ANN", industry: "Food", authorizedShares: 10000, founderShares: 5000, publicShares: 1000, ipoPrice: 10, key: key() }), "create");
await ok(call(ann, "company/ANN/submit", "POST"), "submit");
await ok(cex.admin("company/approve", "POST", { id: "ANN", approve: true }), "approve");
await ok(call(ann, "company/ANN/ipo", "POST"), "IPO");
for (const p of [ben, cat]) await ok(call(p, "company/ANN/ipo/buy", "POST", { qty: 500, key: key() }), "IPO buy");

/* ---------- financial report ---------- */
const f0 = await ok(call(ben, "company/ANN/financials", "GET", undefined, { period: "all" }), "financials");
assert.deepEqual([f0.cash, f0.ipoProceeds, f0.dividendsPaid, f0.revenue, f0.profit], [10000, 10000, 0, 0, 0], "cash = what the IPO raised; no income yet");
await err(call(ben, "company/ANN/financials", "GET", undefined, { period: "year" }), 400, /Period/, "periods are day, week, month, all");

/* ---------- dividends ---------- */
await err(call(ben, "company/ANN/dividend", "POST", { perShare: 1, key: key() }), 403, /founder/, "only the founder pays dividends");
await err(call(ann, "company/ANN/dividend", "POST", { perShare: 0, key: key() }), 400, /whole number/, "at least 1 coin a share");
const kd = key();
const d1 = await ok(call(ann, "company/ANN/dividend", "POST", { perShare: 1, key: kd }), "1 coin a share");
assert.deepEqual([d1.dividend.shares, d1.dividend.total, d1.dividend.holders, d1.cash], [6000, 6000, 3, 4000], "paid on 6000 player-held shares from the company's 10000");
assert.deepEqual([await cash(ann), await cash(ben), await cash(cat)], [5000, 15500, 15500], "each holder got 1 coin a share");
assert.deepEqual(await ok(call(ann, "company/ANN/dividend", "POST", { perShare: 1, key: kd }), "replay"), d1, "a replayed dividend pays once");
assert.equal(await cash(ben), 15500, "and nobody is paid twice");
await err(call(ann, "company/ANN/dividend", "POST", { perShare: 1, key: key() }), 422, /6000 coins in all.*company has 4000/, "only what the company has");
const bd = (await ok(call(ben, "portfolio/dividends"), "Ben's dividends")).items;
assert.deepEqual(bd.map((d) => [d.symbol, d.perShare, d.qty, d.amount]), [["ANN", 1, 500, 500]], "shows in the portfolio");
const f1 = await ok(call(ben, "company/ANN/financials", "GET", undefined, { period: "all" }), "financials after");
assert.deepEqual([f1.cash, f1.dividendsPaid, f1.dividends.length], [4000, 6000, 1]);
await recon("after a dividend");

/* ---------- pause and resume ---------- */
const bs = await ok(call(ben, "order/place", "POST", { symbol: "ANN", side: "SELL", type: "LIMIT", qty: 100, price: 12, key: key() }), "Ben offers 100 @ 12");
await ok(cex.admin("company/suspend", "POST", { id: "ANN", suspend: true, note: "checking" }), "pause");
await err(call(cat, "order/place", "POST", { symbol: "ANN", side: "BUY", type: "LIMIT", qty: 10, price: 12, key: key() }), 409, /paused/, "no trading while paused");
await err(call(ann, "company/ANN/dividend", "POST", { perShare: 1, key: key() }), 409, /listed company that's trading/, "no dividends while paused");
await err(cex.admin("company/suspend", "POST", { id: "ANN", suspend: true }), 409, /Only a listed/, "pause once");
await ok(cex.admin("company/suspend", "POST", { id: "ANN", suspend: false }), "resume");
await err(cex.admin("company/suspend", "POST", { id: "ANN", suspend: false }), 409, /isn't paused/, "resume once");
assert.equal((await ok(call(ben, "order/my", "GET", undefined, { open: "1" }), "still open")).items[0].id, bs.order.id, "orders wait out a pause");

/* ---------- stock split ---------- */
await err(call(ben, "company/ANN/split", "POST", { ratio: 2 }), 403, /founder/, "only the founder asks");
await err(call(ann, "company/ANN/split", "POST", { ratio: 7 }), 400, /2, 3, 4, 5, 10 for 1/, "set ratios");
const req = (await ok(call(ann, "company/ANN/split", "POST", { ratio: 2 }), "ask for 2-for-1")).action;
await err(call(ann, "company/ANN/split", "POST", { ratio: 3 }), 409, /already has a request/, "one request at a time");
const waiting = (await ok(cex.admin("actions", "GET", {}, {}), "admin list")).items;
assert.deepEqual(waiting.map((a) => [a.symbol, a.kind, a.params.ratio, a.requester]), [["ANN", "SPLIT", 2, "Ann"]]);
assert.equal((await ok(call(ann, "company/mine"), "mine")).company.actions[0].status, "REQUESTED", "the founder sees the request");
const priceBefore = (await ok(call(ben, "stock/ANN"), "before")).lastPrice;
const avgBefore = (await ok(call(ben, "portfolio/holdings"), "holdings")).items[0].avgCost;
const done = await ok(cex.admin("action/approve", "POST", { id: req.id, approve: true }), "approve the split");
assert.deepEqual([done.action.status, done.cancelledOrders], ["DONE", 1], "done; Ben's open order was cancelled");
const bo = (await ok(call(ben, "order/my"), "Ben's orders")).items[0];
assert.deepEqual([bo.status, bo.reason], ["CANCELLED", "Cancelled for a stock split."]);
assert.deepEqual([await held(ann), await held(ben), await held(cat)], [10000, 1000, 1000], "everyone has twice the shares");
const [co] = await q("SELECT issued_shares, authorized_shares FROM companies WHERE symbol = 'ANN'");
assert.deepEqual([co.issued_shares, co.authorized_shares], [12000, 20000]);
const after = await ok(call(ben, "stock/ANN"), "after");
assert.deepEqual([priceBefore, after.lastPrice, after.marketValue], [10, 5, 60000], "price halves; the company is worth the same");
assert.equal((await ok(call(ben, "portfolio/holdings"), "holdings after")).items[0].avgCost, avgBefore / 2, "average cost in today's shares");
await err(cex.admin("action/approve", "POST", { id: req.id, approve: true }), 409, /already been decided/, "a split happens once");
await recon("after a split");
const r3 = (await ok(call(ann, "company/ANN/split", "POST", { ratio: 3 }), "ask for 3-for-1")).action;
assert.equal((await ok(cex.admin("action/approve", "POST", { id: r3.id, approve: false, note: "not now" }), "reject")).action.status, "REJECTED");
assert.equal(await held(ann), 10000, "a rejected split changes nothing");

/* ---------- trading after the split, then delisting ---------- */
await ok(call(cat, "order/place", "POST", { symbol: "ANN", side: "SELL", type: "LIMIT", qty: 50, price: 6, key: key() }), "Cat offers 50 @ 6");
const delisted = await ok(cex.admin("company/delist", "POST", { id: "ANN", note: "closing" }), "delist");
assert.deepEqual([delisted.company.status, delisted.cancelledOrders], ["DELISTED", 1]);
assert.equal((await q("SELECT reserved FROM share_holdings WHERE holder_id = $1", [cat.id]))[0].reserved, 0, "what the orders held is free again");
await err(call(cat, "order/place", "POST", { symbol: "ANN", side: "SELL", type: "LIMIT", qty: 50, price: 6, key: key() }), 409, /isn't trading/, "no trading once delisted");
assert.deepEqual((await ok(call(cat, "market"), "market")).items, [], "gone from the market");
assert.equal(await held(cat), 1000, "shares stay with their holders");
await err(cex.admin("company/delist", "POST", { id: "ANN" }), 409, /Only a listed or paused/, "delist once");
await recon("after delisting");

const acts = (await q("SELECT action FROM audit_logs ORDER BY id")).map((r) => r.action);
for (const a of ["dividend.pay", "company.suspend", "company.resume", "split.request", "split.approve", "action.reject", "company.delist"]) assert.ok(acts.includes(a), `audited: ${a}`);

console.log("All Cave Exchange company checks passed.");
