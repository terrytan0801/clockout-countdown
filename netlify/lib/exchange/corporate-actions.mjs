// Cave Exchange: corporate actions (phase 5). Terry chose (21 Dec 2026): the admin pauses and resumes trading and
// delists companies; a founder can ask for a stock split, which happens only when the admin approves it. Buybacks
// and new shares come later. Every action is a corporate_actions row and an audit line.
import { randomUUID } from "node:crypto";
import { fail, int, activePlayer, audit } from "./base.mjs";
import { find, view } from "./companies.mjs";
import { finish } from "./orders.mjs";

const actionView = (a) => ({ id: a.id, companyId: a.company_id, kind: a.kind, params: a.params, status: a.status,
  requestedBy: a.requested_by, approvedBy: a.approved_by, createdAt: a.created_at, effectiveAt: a.effective_at });

// Cancels every open order of a company and gives back what they held. The caller holds the book lock.
async function cancelAll(q, companyId, reason) {
  const open = await q("SELECT * FROM orders WHERE company_id = $1 AND status IN ('OPEN', 'PARTIAL') ORDER BY id FOR UPDATE", [companyId]);
  for (const o of open) await finish(q, o, "CANCELLED", reason);
  return open.length;
}
const record = (q, c, kind, params, by) => q(`INSERT INTO corporate_actions (company_id, kind, params, status, requested_by, approved_by, effective_at)
  VALUES ($1, $2, $3, 'DONE', $4, $4, now()) RETURNING *`, [c.id, kind, JSON.stringify(params), by]).then((r) => r[0]);

/* ---------- admin: pause, resume, delist ---------- */
export async function suspend(q, { id, suspend: on, note = "" }) {
  if (typeof on !== "boolean") fail(400, "Say suspend: true or false.");
  const c = await find(q, id, true);
  if (on && c.status !== "LISTED") fail(409, "Only a listed company can be paused.");
  if (!on && c.status !== "SUSPENDED") fail(409, "This company isn't paused.");
  await q("SELECT pg_advisory_xact_lock($1)", [c.id]);
  // Open orders stay in the book while paused (their owners can still cancel them); nothing matches until it resumes.
  const [n] = await q("UPDATE companies SET status = $2 WHERE id = $1 RETURNING *", [c.id, on ? "SUSPENDED" : "LISTED"]);
  const a = await record(q, c, on ? "SUSPEND" : "RESUME", { note: String(note).slice(0, 300) }, "admin");
  await audit(q, "ADMIN", "admin", on ? "company.suspend" : "company.resume", "company", c.id, { note: String(note).slice(0, 300) });
  return { company: view(n), action: actionView(a) };
}

export async function delist(q, { id, note = "" }) {
  const c = await find(q, id, true);
  if (c.status !== "LISTED" && c.status !== "SUSPENDED") fail(409, "Only a listed or paused company can be delisted.");
  await q("SELECT pg_advisory_xact_lock($1)", [c.id]);
  const cancelled = await cancelAll(q, c.id, "The company was delisted.");
  // Shares stay with their holders and the company keeps its cash; they just can't be traded any more.
  const [n] = await q("UPDATE companies SET status = 'DELISTED' WHERE id = $1 RETURNING *", [c.id]);
  const a = await record(q, c, "DELIST", { note: String(note).slice(0, 300), cancelledOrders: cancelled }, "admin");
  await audit(q, "ADMIN", "admin", "company.delist", "company", c.id, { cancelled });
  return { company: view(n), action: actionView(a), cancelledOrders: cancelled };
}

/* ---------- stock split: the founder asks, the admin approves ---------- */
export const SPLIT_RATIOS = [2, 3, 4, 5, 10];

export async function requestSplit(q, me, id, b) {
  await activePlayer(q, me);
  const ratio = int(b.ratio, 2, 10, "Split ratio");
  if (!SPLIT_RATIOS.includes(ratio)) fail(400, `A split is ${SPLIT_RATIOS.join(", ")} for 1.`);
  const c = await find(q, id, true);
  if (c.founder_id !== me.id) fail(403, "Only the founder can ask for a split.");
  if (c.status !== "LISTED") fail(409, "Only a listed company can split its shares.");
  if (c.authorized_shares * ratio > 100_000_000) fail(400, "That would make too many shares.");
  if ((await q("SELECT 1 FROM corporate_actions WHERE company_id = $1 AND status = 'REQUESTED'", [c.id])).length) fail(409, "This company already has a request waiting for the admin.");
  const [a] = await q(`INSERT INTO corporate_actions (company_id, kind, params, requested_by) VALUES ($1, 'SPLIT', $2, $3) RETURNING *`,
    [c.id, JSON.stringify({ ratio }), me.id]);
  await audit(q, "PLAYER", me.id, "split.request", "company", c.id, { ratio });
  return { action: actionView(a) };
}

// Every holder (players and the treasury) gets ratio times the shares; open orders are cancelled first, so nothing
// is reserved; past candles are divided by the ratio so charts and the last price line up with the new share count.
async function doSplit(q, c, a) {
  const r = a.params.ratio, txn = randomUUID();
  await q("SELECT pg_advisory_xact_lock($1)", [c.id]);
  const cancelled = await cancelAll(q, c.id, "Cancelled for a stock split.");
  const holders = await q("SELECT holder_type, holder_id, qty FROM share_holdings WHERE company_id = $1 AND qty > 0 ORDER BY holder_type, holder_id FOR UPDATE", [c.id]);
  await q(`UPDATE companies SET authorized_shares = authorized_shares * $2, issued_shares = issued_shares * $2,
    founder_shares = founder_shares * $2, public_shares = public_shares * $2 WHERE id = $1`, [c.id, r]);
  for (const h of holders) {
    const [n] = await q(`UPDATE share_holdings SET qty = qty * $4, updated_at = now() WHERE company_id = $1 AND holder_type = $2 AND holder_id = $3 RETURNING qty`,
      [c.id, h.holder_type, h.holder_id, r]);
    await q(`INSERT INTO share_ledger (txn_id, company_id, holder_type, holder_id, qty, qty_after, kind, ref_type, ref_id)
      VALUES ($1, $2, $3, $4, $5, $6, 'split', 'action', $7)`, [txn, c.id, h.holder_type, h.holder_id, h.qty * (r - 1), n.qty, String(a.id)]);
  }
  await q(`UPDATE candles SET open = greatest(1, round(open::numeric / $2)), high = greatest(1, round(high::numeric / $2)),
    low = greatest(1, round(low::numeric / $2)), close = greatest(1, round(close::numeric / $2)), volume = volume * $2 WHERE company_id = $1`, [c.id, r]);
  return { txn, cancelled, holders: holders.length };
}

export async function adminActions(q, { status = "REQUESTED" } = {}) {
  const rows = await q(`SELECT a.*, c.symbol, c.name, p.name AS requester FROM corporate_actions a JOIN companies c ON c.id = a.company_id
    LEFT JOIN players p ON p.id = a.requested_by WHERE a.status = $1 ORDER BY a.id LIMIT 200`, [status]);
  return { items: rows.map((a) => ({ ...actionView(a), symbol: a.symbol, name: a.name, requester: a.requester || a.requested_by })) };
}

export async function decide(q, { id, approve, note = "" }) {
  if (typeof approve !== "boolean") fail(400, "Say approve: true or false.");
  const [a] = await q("SELECT * FROM corporate_actions WHERE id = $1 FOR UPDATE", [int(Number(id), 1, Number.MAX_SAFE_INTEGER, "Action id")]);
  if (!a) fail(404, "No such request.");
  if (a.status !== "REQUESTED") fail(409, "This request has already been decided.");
  const c = await find(q, a.company_id, true);
  if (!approve) {
    const [n] = await q("UPDATE corporate_actions SET status = 'REJECTED', approved_by = 'admin' WHERE id = $1 RETURNING *", [a.id]);
    await audit(q, "ADMIN", "admin", "action.reject", "company", c.id, { action: a.id, note: String(note).slice(0, 300) });
    return { action: actionView(n) };
  }
  if (a.kind !== "SPLIT") fail(409, "Only splits can be approved here.");
  if (c.status !== "LISTED") fail(409, "The company has to be listed and trading to split.");
  const done = await doSplit(q, c, a);
  const [n] = await q("UPDATE corporate_actions SET status = 'DONE', approved_by = 'admin', txn_id = $2, effective_at = now() WHERE id = $1 RETURNING *", [a.id, done.txn]);
  await audit(q, "ADMIN", "admin", "split.approve", "company", c.id, { action: a.id, ratio: a.params.ratio, cancelledOrders: done.cancelled });
  return { action: actionView(n), cancelledOrders: done.cancelled };
}

// A company's own requests, for its founder's screen.
export const mineFor = async (q, companyId) =>
  (await q("SELECT * FROM corporate_actions WHERE company_id = $1 ORDER BY id DESC LIMIT 10", [companyId])).map(actionView);
