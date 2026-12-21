// Cave Exchange: dividends and the company's financial report (phase 5). Companies have no income yet (Terry,
// 21 Dec 2026): their cash is what the IPO raised, and a dividend can only pay out cash the company has, so nothing
// here creates coins. Rules: docs/CAVE_EXCHANGE_SPEC.md section 7.
import { randomUUID } from "node:crypto";
import { fail, int, activePlayer, audit } from "./base.mjs";
import { find } from "./companies.mjs";

// The founder pays every player holding shares right now (not the company's own treasury) perShare coins a share,
// all in one transaction under the company's book lock, so no trade moves shares while it pays.
export async function declare(q, me, id, b) {
  await activePlayer(q, me);
  const perShare = int(b.perShare, 1, 1_000_000, "Coins per share");
  const c = await find(q, id, true);
  if (c.founder_id !== me.id) fail(403, "Only the founder can pay a dividend.");
  if (c.status !== "LISTED") fail(409, "Only a listed company that's trading can pay a dividend.");
  await q("SELECT pg_advisory_xact_lock($1)", [c.id]);
  const holders = await q(`SELECT holder_id, qty FROM share_holdings WHERE company_id = $1 AND holder_type = 'PLAYER' AND qty > 0
    ORDER BY holder_id FOR UPDATE`, [c.id]);
  const shares = holders.reduce((n, h) => n + h.qty, 0), total = perShare * shares;
  if (!shares) fail(409, "No player holds shares yet.");
  const [acct] = await q("SELECT balance FROM company_accounts WHERE company_id = $1 FOR UPDATE", [c.id]);
  if (acct.balance < total) fail(422, `That pays ${total} coins in all (${shares} shares); the company has ${acct.balance}.`);
  const txn = randomUUID();
  const [d] = await q(`INSERT INTO dividends (company_id, per_share, record_at, total, status, txn_id, declared_by, paid_at)
    VALUES ($1, $2, now(), $3, 'PAID', $4, $5, now()) RETURNING *`, [c.id, perShare, total, txn, me.id]);
  const ref = String(d.id);
  const [a] = await q("UPDATE company_accounts SET balance = balance - $2, updated_at = now() WHERE company_id = $1 RETURNING balance", [c.id, total]);
  await q(`INSERT INTO coin_ledger (txn_id, account_type, account_id, amount, balance_after, kind, ref_type, ref_id)
    VALUES ($1, 'COMPANY', $2, $3, $4, 'dividend_out', 'dividend', $5)`, [txn, String(c.id), -total, a.balance, ref]);
  for (const h of holders) { // wallets in player id order, the order everything else locks them in
    const amount = perShare * h.qty;
    const [w] = await q(`INSERT INTO wallets (player_id, balance) VALUES ($1, $2)
      ON CONFLICT (player_id) DO UPDATE SET balance = wallets.balance + EXCLUDED.balance, updated_at = now() RETURNING balance`, [h.holder_id, amount]);
    await q(`INSERT INTO coin_ledger (txn_id, account_type, account_id, amount, balance_after, kind, ref_type, ref_id)
      VALUES ($1, 'PLAYER', $2, $3, $4, 'dividend_in', 'dividend', $5)`, [txn, h.holder_id, amount, w.balance, ref]);
  }
  await audit(q, "PLAYER", me.id, "dividend.pay", "company", c.id, { perShare, shares, total, holders: holders.length });
  return { dividend: { id: d.id, perShare, shares, total, holders: holders.length, at: d.paid_at }, cash: a.balance };
}

// The company's money over a period, worked out from its own coin ledger, so every number traces to transactions.
const PERIODS = { day: 1, week: 7, month: 30, all: null };
export async function financials(q, id, { period = "month" } = {}) {
  if (!(period in PERIODS)) fail(400, "Period must be day, week, month or all.");
  const c = await find(q, id);
  const since = PERIODS[period] == null ? "-infinity" : `now() - interval '${PERIODS[period]} days'`;
  const rows = await q(`SELECT kind, sum(amount)::bigint AS total, count(*)::int AS n FROM coin_ledger
    WHERE account_type = 'COMPANY' AND account_id = $1 AND created_at >= ${period === "all" ? "'-infinity'::timestamptz" : since} GROUP BY kind`, [String(c.id)]);
  const sum = (k) => (rows.find((r) => r.kind === k) || { total: 0 }).total;
  const [a] = await q("SELECT balance FROM company_accounts WHERE company_id = $1", [c.id]);
  const paid = await q("SELECT per_share, total, paid_at FROM dividends WHERE company_id = $1 AND status = 'PAID' ORDER BY id DESC LIMIT 10", [c.id]);
  return {
    symbol: c.symbol, period, cash: a ? a.balance : 0,
    ipoProceeds: sum("ipo_proceeds"), revenue: 0, expenses: 0, profit: 0, // no company income yet
    dividendsPaid: 0 - sum("dividend_out"), // not -x: -0 for none
    dividends: paid.map((d) => ({ perShare: d.per_share, total: d.total, at: d.paid_at })),
  };
}
