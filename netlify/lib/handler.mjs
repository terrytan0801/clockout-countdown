// Clock-out Countdown API (v9). All state lives in one Netlify Blobs store.
// Every record has its own key, so two people acting at once never overwrite each other.
//
//   person/<pid>               {id,name,h,m,sh,sm,lunch,color,monster,buzz,cave,at,salt,hash}
//                              sh:sm = start of work (v35, 9:00 if not set); lunch = {h,m,dur} or null
//   uname/<lower name>         pid                       (makes names unique)
//   sessions/<token>           {pid, at}
//   lock/<lower name>          {fails, until}            (wrong-PIN lockout)
//   cave/<cid>                 {id,name,owner,code,at}
//   code/<CODE>                cid
//   member/<cid>/<pid>         {at}
//   ot/<YYYY-MM-DD>/<pid>      {on, end}                 (end = seconds after midnight, SG time)
//   subs/<pid>                 [PushSubscription JSON]
//   zap/<from>/<to>            {at}
//   don/<cid>/<building>/<id>/<pid>/<coins>   0   v50: a donation to a village building
//   built/<cid>/<building>/<openAt>           0   v50: a building that's fully funded (open from openAt)
//   plot/<cid>/<n>/<id>/<crop>/<pid>/<at>     0   v50: a crop planted on farm plot n
//   pw/<cid>/<cropId>/<at>/<pid>              0   v50: someone watered that crop
//   hpush/<day>/<pid>                         0   v51: the holiday planner sent a tip that day
//   chat/<cid>/<ts>-<rand>     {pid,name,color,monster,text,at}
//   ctc/<cid>/<monday>/<ts>-<rand>  {pid,name,color,monster,text,at,ep}  a comment on the week's cartoon (v84)
//   kopi/<cid>/<day>/<to>/<from>   at   v89: <from> bought <to> a kopi that day (one each a day; costs COINS.kopi)
//   cfund/<cid>/<ep>/<id>/<pid>/<coins>  0   v89: coins given towards cartoon episode <ep> (CARTOON_FUND in all)
//   cfunded/<cid>/<ep>          {at, top, topic}  v89: that episode is paid for; <top> gave the most and picks the topic
//   Siege (v90): build a house, raid cave-mates' houses
//   house/<pid>                 {pieces:[{id,m,s,x,y,a}], mon:{x,y}, at}  someone's house (v92: free-form, where each piece
//                               came to rest: x from the plot's left edge, y height of its centre above the ground, a angle)
//                               v94: pieces can be weapons (m "weapon", s = which) and rubble (s "r"); a raid leaves the house
//                               as it fell, broken pieces turned into rubble that only the owner clears
//   inv/<pid>/<id>/<item>/<n>   0   ammo bought (+n) or fired (-n), and weapons owned (+1); the count is the sum
//   siegeday/<to>/<day>/<from>  at  <from> raided <to> that day (once a day each)
//   raid/<to>/<ts>-<rand>       {id,by,name,color,monster,at,weapon,broken,hit,loot,shots:[{ammo,a,p,s}],scene:{to,from}}
//                               a raid on <to>'s house (the newest 20 are kept). v91: scene is both houses as they stood
//                               (standing blocks + monster) and s the physics step each shot left on, so it can be replayed
//   Cave World (v1.5): the 3D world's home plots
//   wplot/<pid>                 {cells:[[x,y,z,v]], at}  what someone has built on their 16x16 plot; v is a material, or
//                               piece/material/turn (furniture: piece/x/turn). No record yet = the starter house the game draws
//   wrev/<cid>                  {rv} changes whenever a plot in the cave changes, so the world can ask "still the same?"
//   wheal/<cid>/<pid>/<at>-<rand>  {cells}  v1.6: blocks a raid knocked off <pid>'s plot; they come back WORLD.heal after <at>
//   wshot/<pid>/<day>/<ts>-<rand>  0        v1.6: a shell that hit a cave-mate's house (WORLD.shotsPerDay a day)
//   wwind/<pid>                 {x,z}      v1.6: the wind for that person's next shot (the server picks it, not the phone)
//   wpush/<to>/<from>           {at}       v1.6: last "your house was hit" push, at most one an hour per shooter
//   wonline/<cid>               {<pid>: at} v1.6: when each person last had Cave World open (asked every 8 s)
//   vapid                      {publicKey, privateKey}
//   meta/v9                    marks the v8 -> v9 migration as done
//   clip/<cid>/<day>/<slot>     video bytes (metadata: {type})          Cave Calendar; slot = <pid>.<ring 0-3>
//   thumb/<cid>/<day>/<slot>    JPEG cover frame                        (v15 clips have slot = <pid>, ring 0)
//   clipmeta/<cid>/<day>/<slot> {pid,r,name,color,monster,at,late,dur,type,size,thumb}
//   myclip/<pid>/<cid>/<day>/<slot>_<bytes>   index for account deletion and the admin storage total
//   ringsent/<cid>/<day>.<r>    that ring's push went out
//   dayoff/<day>/<pid>          someone took the day off (v24)
//   leave/<pid>/<day>           the same, listed per person (for streaks)
//   al/<pid>/<year>/<day>       a day of annual leave used (paid x2), v81; 10 a calendar year (ANNUAL_LEAVE)
//   ver/<cid>                   changes whenever anything the cave's board shows changes (v32): phones ask
//                               "still the same?" and skip the full read when it is
//   chatlast/<cid>              {at,pid,id} of the newest chat message, so nobody lists the chat to find it
//   daysum/<cid>/<day>          {sig, clips} one record per calendar day, rebuilt when the clips' etags change
//   react/<cid>/<msgid>/<pid>/<emoji as hex>   0   a chat reaction (v33); everything is in the key, so one listing
//                               gives all of a cave's reactions, and each person only ever writes their own keys
//   chatre/<cid>                {rv} changes whenever someone reacts, so phones know to fetch reactions again
//   mediakey                    secret for signing clip links (v34)
//   hi/<cid>/<id>/<kind>/<x>/<y>/<flip>/<pid>   0   a decoration in the cave's home (v42). Everything is in the key:
//                               one listing draws the whole home, and moving one deletes it and writes it again
//   homerev/<cid>               {rv} changes whenever the home's decorations change
//                               (v44: the key ends /<paid>, the monster coins it cost; free things from before have none)
//   Monster coins (v44):
//   led/<pid>/<id>/<amount>/<why>   0   one line of someone's coin ledger; the balance is the sum, so two things
//                               paying the same person at once can never lose coins
//   coinbase/<pid>              {bal, upto}  old ledger lines folded into one number (lines up to id <upto>)
//   wv/<pid>                    changes whenever that person's coins change (part of the "still the same?" check)
//   paid/<pid>/<day>/<what>     0   paid once: pay, streak, clip<r>, water, pet, vend; paid/<pid>/welcome
//   work/<pid>/<day>            0   opened the app on that workday and not paid for it yet
//   Fishing (v45):
//   cast/<pid>                  {kind,size,at}  the fish on the line right now (decided when the line is cast)
//   bag/<pid>/<id>/<kind>/<size>          0   a fish in someone's bag
//   tank/<cid>/<id>/<kind>/<size>/<pid>   0   a fish living in the cave's aquariums (still <pid>'s fish)
import { createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";
import { makeStats } from "./stats.mjs";
import {
  POWERS, READY, M, CHEERS_PER_DAY, NOTES_AT_ONCE, levelInfo, streakUpdate, backfill, isWorkday, weekdayOf, addDays,
  dayStartMs, monthOf, sgSeconds, getWeather, weatherAt, dailyOf, geocode,
} from "./powers.mjs";
import { REGIONS, regionOf, holidayOf } from "./holidays.mjs";
import { longBreaks } from "./planner.mjs";
import { makeExchange } from "./exchange/index.mjs";
import { ringTimes, currentRing, slotKey, parseSlot, RING_COUNT, RING_FROM, RING_TO, CLIP_MIN_S, CLIP_MAX_S, CLIP_MAX_BYTES, THUMB_MAX_BYTES, CLIP_TYPES } from "./clips.mjs";

export const ZAP_COOLDOWN_MS = 10 * 60 * 1000;
export const LOCK_AFTER = 5;
export const LOCK_MS = 10 * 60 * 1000;
export const COLORS = ["orange", "red", "pink", "violet", "indigo", "blue", "cyan", "teal", "green", "amber", "gold", "brown"];
export const MONSTER_COUNT = 10;
export const MAX_MEMBERS = 30;
export const CHAT_KEEP = 200;
// Things that can go in the cave's home (v42). The art is in the app; the server only knows the names.
// v44: everything costs monster coins. The art, names and what each thing does are in the app (cave-home.js).
export const SHOP = {
  plant: 30, poster: 30, rug: 40, lamp: 40, clock: 40, lights: 60, beanbag: 70, shelf: 80, lavalamp: 80, mushlamp: 90,
  sofa: 120, cat: 120, fridge: 130, tv: 150, hammock: 150, crystal: 150, disco: 180, vending: 180, trophy: 200, aquarium: 200,
  coffee: 200, fireplace: 220, jukebox: 220, telescope: 250, luckycat: 250, arcade: 300, safe: 300, piano: 350, chest: 350,
  hottub: 400, bigtank: 450, throne: 500, rocket: 600,
};
export const HOME_KINDS = Object.keys(SHOP);
// How monster coins are earned and lost. Change the numbers here to rebalance.
// v1.5: Cave World plots. The game (world-godot/main.gd) uses the same pieces and limits.
export const WORLD = { plot: 16, maxH: 16, mats: ["wood", "stone", "brick", "glass", "white", "dark", "roof", "leaf", "gold"],
  shapes: ["slab", "stairs", "fence", "pillar"], furniture: ["window", "door", "table", "chair", "bed", "lamp", "plant", "shelf"],
  // v1.6 raids: the server flies every shell itself with these numbers (main.gd has the same ones)
  slots: [[95, 80], [68, 96], [122, 94], [285, 82], [148, 82], [312, 97], [232, 84], [257, 100], [202, 96], [42, 86]],
  grav: 18, dt: 1 / 60, maxSteps: 720, island: 150, maxWind: 5,
  // v1.14: what the cannon fires (weapons.gd has the same table). vmin/vmax: speed at no and full power; blast: how far it breaks blocks
  weapons: {
    shell: { vmin: 12, vmax: 58, blast: 2.6 },
    bomb: { vmin: 10, vmax: 44, blast: 3.8 },                     // heavy: a short throw and a big hole
    cluster: { vmin: 12, vmax: 58, blast: 2.6, split: 1.8 },      // opens at the top of its arc into five bomblets, each with a blast of split
    rocket: { vmin: 46, vmax: 46, blast: 2.3, burn: [0.4, 1.8] }, // flies straight while its motor burns: seconds at no power, and more at full
    fire: { vmin: 12, vmax: 50, blast: 1.3, fire: [2, 3] },       // lights what burns this near, then it spreads this many blocks
    zap: { vmin: 12, vmax: 58, blast: 1.5 },                      // lightning: every block above and below where it lands
  },
  spread: [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]], // the bomblets' extra speed, forward and to the right
  burns: ["wood", "leaf", "roof", "x"], // x: furniture
  span: 3, load: 40, // v1.14: how far blocks reach out sideways, and how much a support carries, once a blast has weakened a house
  heal: 2 * 3600 * 1000, shotsPerDay: 10, onlineMs: 25000 };
const roundGd = (v) => Math.sign(v) * Math.round(Math.abs(v)); // Godot's roundf: halves away from zero
export const plotOrigin = (i) => {
  const [deg, d] = WORLD.slots[i], a = (deg * Math.PI) / 180;
  return [roundGd(Math.cos(a) * d - WORLD.plot / 2), roundGd(Math.sin(a) * d - WORLD.plot / 2)];
};
/** Flies one shot. plots: [{origin:[x,z], cells:Set("x,y,z")}]; from is plot <from>'s cannon. Calls land(at, blast) wherever
 *  the shell or a bomblet bursts, before the others fly on. Returns those bursts, [{step, at}]; none if it left the island.
 *  caps: the steps the game saw them burst on. Those come first, since only the game knows the city and the trees. */
export function flyShell(plots, from, { yaw, elev, power, weapon = "shell" }, wind, caps = [], land = () => {}) {
  const W = WORLD, w = W.weapons[weapon], e = (elev * Math.PI) / 180, [ox, oz] = plotOrigin(from), bursts = [];
  const dir = [-Math.sin(yaw) * Math.cos(e), Math.sin(e), -Math.cos(yaw) * Math.cos(e)];
  const sp = w.vmin + (w.vmax - w.vmin) * power, burn = w.burn ? Math.round((w.burn[0] + w.burn[1] * power) / W.dt) : 0;
  let parts = [{ p: [ox + 2.5 + dir[0] * 1.9, 1 + dir[1] * 1.9, oz + 14.5 + dir[2] * 1.9], v: dir.map((c) => c * sp), r: w.blast, cap: caps.length > 1 ? null : caps[0] }];
  let whole = !!w.split;
  for (let step = 1; step <= W.maxSteps && parts.length; step++) {
    parts = parts.filter((b) => {
      b.v = [b.v[0] + wind.x * W.dt, b.v[1] - (step > burn ? W.grav * W.dt : 0), b.v[2] + wind.z * W.dt];
      const n = [b.p[0] + b.v[0] * W.dt, b.p[1] + b.v[1] * W.dt, b.p[2] + b.v[2] * W.dt], flat = Math.hypot(n[0], n[2]);
      const hit = n[1] <= 0.3 || plots.some((pl) => pl && pl.cells.has(`${Math.floor(n[0] - pl.origin[0])},${Math.floor(n[1])},${Math.floor(n[2] - pl.origin[1])}`));
      if (!hit || flat >= W.island - 0.5) {
        if (flat > W.island + 40 || n[1] < -60) return false;
        if (step !== b.cap) { b.p = n; return true; }
      }
      bursts.push({ step, at: n });
      land(n, b.r);
      return false;
    });
    if (whole && parts.length && parts[0].v[1] <= 0) { // the top of the arc
      whole = false;
      const { p, v } = parts[0], fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      parts = W.spread.map(([fwd, right], i) => ({ p, v: [v[0] + fx * fwd - fz * right, v[1], v[2] + fz * fwd + fx * right], r: w.split, cap: caps[i] }));
    }
  }
  return bursts;
}
// v1.14: a plot's cells as single numbers, in an 18x18x18 box, so that a neighbour is always one addition away
const SZ = WORLD.plot + 2, SY = SZ * SZ, SIDES = [1, -1, SZ, -SZ];
const NEAR = [SY, -SY, ...SIDES, ...SIDES.map((s) => s + SY), ...SIDES.map((s) => s - SY)]; // what holds on to a cell: its faces, and the edges stair-steps share
const cellNo = ([x, y, z]) => x + 1 + (z + 1) * SZ + (y + 1) * SY;
const xOf = (k) => k % SZ, zOf = (k) => Math.floor(k / SZ) % SZ, yOf = (k) => Math.floor(k / SY) - 1;
const joined = (seeds, ok) => { const all = new Set(seeds); for (const k of all) for (const d of NEAR) if (ok(k + d)) all.add(k + d); return all; };
// does cell k stand on the ground, on the block under it, or like a stair-step on the edge of a block with nothing else on top?
const stands = (k, cells) => yOf(k) === 0 || cells.has(k - SY) || SIDES.some((s) => cells.has(k - SY + s) && !cells.has(k + s));
/** How many blocks out from firm footing each cell hangs: standing right on another costs nothing, any other hold costs 1. */
function reach(cells) {
  const far = new Map();
  let ring = [...cells].filter((k) => yOf(k) === 0);
  for (let d = 0; ring.length; d++) {
    ring = ring.filter((k) => !far.has(k) && far.set(k, d));
    for (const k of ring) if (cells.has(k + SY) && !far.has(k + SY)) { far.set(k + SY, d); ring.push(k + SY); }
    ring = ring.flatMap((k) => NEAR.map((s) => k + s).filter((n) => cells.has(n) && !far.has(n)));
  }
  return far;
}
/** The weight on the hardest-pressed block that <part> (everything above level y) stands on: more when it stands off-centre. */
function strain(part, y, left) {
  const feet = part.filter((k) => yOf(k) === y && stands(k, left));
  if (!feet.length) return Infinity;
  const mean = (list, f) => list.reduce((s, k) => s + f(k), 0) / list.length;
  let lean = 1;
  for (const axis of [xOf, zOf]) {
    const mid = mean(feet, axis), off = mean(part, axis) - mid, side = Math.sign(off);
    lean += (Math.abs(off) * (Math.max(...feet.map((k) => (axis(k) - mid) * side)) + 0.5)) / (mean(feet, (k) => (axis(k) - mid) ** 2) + 1 / 12);
  }
  return (part.length / feet.length) * lean;
}
/** From the bottom up: the first level that lost supports where what's above is now too much for the ones left. Returns all that's above. */
function overloaded(left, lost, was) {
  const cuts = new Map(), add = (y, k) => { if (left.has(k)) (cuts.get(y) || cuts.set(y, []).get(y)).push(k); };
  for (const k of lost) {
    const y = yOf(k);
    add(y + 1, k + SY);
    if (!was.has(k + SY)) for (const s of SIDES) add(y + 1, k + SY + s);
    if (stands(k, was)) for (const d of NEAR) if (yOf(k + d) >= y) add(y, k + d);
  }
  for (const y of [...cuts.keys()].sort((a, b) => a - b)) {
    const seen = new Set(), drop = [];
    for (const k of cuts.get(y)) {
      if (seen.has(k)) continue;
      const part = [...joined([k], (n) => left.has(n) && yOf(n) >= y)];
      part.forEach((n) => seen.add(n));
      if (strain(part, y, left) > WORLD.load) drop.push(...part);
    }
    if (drop.length) return drop;
  }
  return [];
}
/** What comes down after a blast takes <gone> out of <cells> (Sets of cell numbers): blocks left hanging in the air or reaching out
 *  too far, then whatever the remaining supports can't carry. Only the building that was hit is looked at, and nothing falls that the
 *  blast didn't weaken. weapons.gd has the same rules. */
function collapse(cells, gone) {
  const left = joined(gone, (k) => cells.has(k)), was = reach(left), lost = [...gone], fell = [];
  gone.forEach((k) => left.delete(k));
  for (;;) {
    const now = reach(left);
    let drop = [...left].filter((k) => !now.has(k) || (now.get(k) > WORLD.span && now.get(k) > was.get(k)));
    if (!drop.length) drop = overloaded(left, lost, was);
    if (!drop.length) return fell;
    for (const k of drop) { left.delete(k); lost.push(k); fell.push(k); }
  }
}
/** A <weapon> bursts at <at> with a blast of r: some cells go, and what they held up falls. Returns the cells removed, as
 *  [x,y,z,v]. Changes plot.cells (Set) and plot.list (the [x,y,z,v] array) in place. */
export function blastPlot(plot, at, weapon = "shell", r = WORLD.weapons[weapon].blast) {
  const [ox, oz] = plot.origin, { fire } = WORLD.weapons[weapon], cells = new Set(plot.list.map(cellNo));
  const within = (m) => new Set(plot.list.filter(([x, y, z]) => Math.hypot(ox + x + 0.5 - at[0], weapon === "zap" ? 0 : y + 0.5 - at[1], oz + z + 0.5 - at[2]) <= m).map(cellNo));
  const gone = within(r);
  if (fire) {
    const burns = new Set(plot.list.filter(([, , , v]) => WORLD.burns.includes(v.split("/")[1] || v)).map(cellNo));
    let lit = [...within(fire[0])].filter((k) => burns.has(k));
    for (let d = 0; d <= fire[1]; d++) {
      lit.forEach((k) => gone.add(k));
      lit = lit.flatMap((k) => NEAR.map((s) => k + s).filter((n) => burns.has(n) && !gone.has(n)));
    }
  }
  if (!gone.size) return [];
  collapse(cells, gone).forEach((k) => gone.add(k));
  const removed = plot.list.filter((c) => gone.has(cellNo(c)));
  plot.list = plot.list.filter((c) => !gone.has(cellNo(c)));
  plot.cells = new Set(plot.list.map(([x, y, z]) => `${x},${y},${z}`));
  return removed;
}
const newWind = () => { const a = Math.random() * 2 * Math.PI, m = Math.round(Math.random() * WORLD.maxWind * 10) / 10; return { x: Math.round(Math.cos(a) * m * 100) / 100, z: Math.round(Math.sin(a) * m * 100) / 100 }; };
export function cleanPlot(cells) {
  const W = WORLD;
  if (!Array.isArray(cells) || cells.length > W.plot * W.plot * W.maxH) return null;
  const seen = new Set();
  for (const c of cells) {
    if (!Array.isArray(c) || c.length !== 4) return null;
    const [x, y, z, v] = c;
    if (![x, y, z].every(Number.isInteger) || x < 0 || z < 0 || y < 0 || x >= W.plot || z >= W.plot || y >= W.maxH || typeof v !== "string") return null;
    const p = v.split("/");
    const ok = p.length === 1 ? W.mats.includes(v) : p.length === 3 && /^[0-3]$/.test(p[2]) &&
      (W.shapes.includes(p[0]) ? W.mats.includes(p[1]) : W.furniture.includes(p[0]) && p[1] === "x");
    if (!ok || seen.has(`${x},${y},${z}`)) return null;
    seen.add(`${x},${y},${z}`);
  }
  return cells.map(([x, y, z, v]) => [x, y, z, v]);
}
export const ANNUAL_LEAVE = 10; // v81: days off a calendar year that pay x2; any more pay nothing
export const COINS = {
  welcome: 100,          // once, so everyone can buy something on day one; since v48 also given the first time someone is zapped
  day: 250, coffee: 10,  // per workday, paid at your clock-out time (+10 with your coffee machine at home); 50 until v78.
                         // v79: paid by the clock without opening the app, and twice over on a public holiday
  // v78: an active bonus on the wage, from the last 7 days in the cave: 1 point a chat message (up to 20), 2 a zap sent
  // (up to 10 zaps), 5 a vlog clip (up to 6). [points, % more] from the top tier down.
  active: [[45, 20], [25, 10], [10, 5]],
  streakEvery: 5, streak: 50, // every 5 workdays in a row
  clip: 15, clipLate: 5, // filming a ring on time / late (the first take only)
  water: 2, pet: 2, vend: 3, // once a day each: water a plant, pet the cat, use the vending machine
  zapMinPct: 1, zapMaxPct: 10, safeKeeps: 0.5, shield: { 1: 0.2, 2: 0.4 }, // every zap takes 1-10% of their coins (v48; half is safe with a safe)
  refund: 0.5,           // selling gives half back
  kopi: 20,              // v89: buy a cave-mate a kopi (once a day each)
};
// v89: the cave pays for the next cartoon together. FILMS_MADE is how many films exist; once the next one is paid for,
// the fund waits until that film is made (raise FILMS_MADE when it's in the app) before the one after opens.
export const CARTOON_FUND = 3000, FILMS_MADE = 1;
// v90: Siege. v92: a house is built freely under gravity, like a toy-block physics game: pieces of wood, stone or glass
// (block, plank, beam, triangle, log) dropped anywhere on a plot and saved where they came to rest. A piece costs its
// material's price times its size (u); saving charges what the new house costs beyond what's still standing (so it also repairs).
// Raids: once a day on each cave-mate, at most raidsPerDay raids on any house a day. Every coin's worth of pieces knocked
// down loots lootPerCoin coins, a hit on the monster inside lootHit more, never more than lootPct % of the owner's coins.
export const SIEGE = {
  plot: { w: 600, h: 620 }, maxBlocks: 80, maxRubble: 80,
  shapes: { b: { w: 44, h: 44, u: 1 }, p: { w: 132, h: 22, u: 2 }, l: { w: 220, h: 22, u: 3 }, t: { w: 88, h: 76, u: 1 }, c: { w: 44, h: 44, u: 1 }, r: { w: 26, h: 16, u: 0 } },
  mats: { wood: 4, stone: 12, glass: 2 },
  // v94: weapons are big pieces you place in your house; the fan and the magnet are used once per raid, the rest fire ammo
  weapons: { sling: { price: 0, w: 44, h: 76 }, cannon: { price: 800, w: 104, h: 60 }, mortar: { price: 600, w: 72, h: 64 }, ballista: { price: 1000, w: 112, h: 58 },
    rocket: { price: 1500, w: 100, h: 54 }, fan: { price: 700, w: 86, h: 86, once: true }, magnet: { price: 900, w: 72, h: 86, once: true } },
  ammo: { stone: 2, iron: 12, bomb: 30, fire: 20, cluster: 25, zap: 40 }, // shared by every weapon that fires; ZUPPER ZAP strikes from the sky
  starterAmmo: {}, shots: 60, raidsPerDay: 3, lootPerCoin: 3, lootHit: 40, lootPct: 10,
};
const STARTER_HOUSE = { mon: { x: 300, y: 22 }, pieces: [
  { id: "s1", m: "wood", s: "b", x: 256, y: 22, a: 0 }, { id: "s2", m: "wood", s: "b", x: 256, y: 66, a: 0 },
  { id: "s3", m: "wood", s: "b", x: 344, y: 22, a: 0 }, { id: "s4", m: "wood", s: "b", x: 344, y: 66, a: 0 },
  { id: "s5", m: "glass", s: "b", x: 300, y: 66, a: 0 }, { id: "s6", m: "wood", s: "p", x: 300, y: 99, a: 0 },
  { id: "s7", m: "wood", s: "t", x: 300, y: 135, a: 0 }, { id: "ws", m: "weapon", s: "sling", x: 420, y: 38, a: 0 } ] };
// what a piece is worth: material x size; a weapon a tenth of its price (to loot, not to place: weapons are bought once); rubble nothing
export const blockCost = (b) => (b.m === "weapon" ? Math.max(5, Math.round(((SIEGE.weapons[b.s] || {}).price || 0) / 10)) : b.s === "r" ? 0 : (SIEGE.mats[b.m] || 0) * ((SIEGE.shapes[b.s] || {}).u || 1));
const buildCost = (b) => (b.m === "weapon" || b.s === "r" ? 0 : blockCost(b)); // what placing a piece costs
// a house from the phone, checked: known materials and shapes, every piece and the monster on the plot (a little
// overhang allowed), at most maxBlocks pieces. Overlaps are the physics' business.
export function cleanHouse(h) {
  const P = SIEGE.plot, num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);
  if (!h || !Array.isArray(h.pieces) || h.pieces.length > SIEGE.maxBlocks + SIEGE.maxRubble + Object.keys(SIEGE.weapons).length) return null;
  const ids = new Set(), pieces = [], guns = new Set();
  for (const raw of h.pieces) {
    const b = { id: String(raw && raw.id), m: String(raw && raw.m), s: String(raw && raw.s), x: num(raw && raw.x), y: num(raw && raw.y), a: num(raw && raw.a) };
    if (!/^[a-z0-9]{1,8}$/.test(b.id) || ids.has(b.id)) return null;
    if (b.m === "weapon") { if (!SIEGE.weapons[b.s] || guns.has(b.s)) return null; guns.add(b.s); } // one of each weapon
    else if (!SIEGE.mats[b.m] || !SIEGE.shapes[b.s]) return null;
    if (!(b.x >= -40 && b.x <= P.w + 40 && b.y >= 0 && b.y <= P.h) || !Number.isFinite(b.a)) return null;
    b.x = Math.round(b.x * 10) / 10; b.y = Math.round(b.y * 10) / 10; b.a = Math.round((((b.a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) * 1e4) / 1e4;
    ids.add(b.id); pieces.push(b);
  }
  if (pieces.filter((b) => b.m !== "weapon" && b.s !== "r").length > SIEGE.maxBlocks || pieces.filter((b) => b.s === "r").length > SIEGE.maxRubble) return null;
  const mon = { x: num(h.mon && h.mon.x), y: num(h.mon && h.mon.y) };
  if (!(mon.x >= 0 && mon.x <= P.w && mon.y >= 0 && mon.y <= P.h)) return null;
  return { pieces, mon: { x: Math.round(mon.x * 10) / 10, y: Math.round(mon.y * 10) / 10 } };
}
export const HOME_MAX = 60;
// Fishing (v45). Each cast hooks one fish, decided by the server; land it and it goes in your bag.
// w: how common (out of the total), cm: smallest and largest, coins: what Mr. Fishfish pays for a middling one,
// hard: 1 easy .. 5 very hard to reel in (the app uses it for the reeling game).
export const FISH = {   // w = chance out of 10,000 casts
  boot: { w: 1200, cm: [25, 25], coins: 1, hard: 1 }, tadpole: { w: 2985, cm: [3, 8], coins: 4, hard: 1 }, carp: { w: 2400, cm: [20, 45], coins: 9, hard: 2 },
  koi: { w: 1400, cm: [25, 60], coins: 16, hard: 2 }, puffer: { w: 900, cm: [15, 35], coins: 24, hard: 3 }, catfish: { w: 600, cm: [50, 110], coins: 35, hard: 4 },
  shark: { w: 300, cm: [90, 160], coins: 70, hard: 5 }, golden: { w: 200, cm: [20, 40], coins: 150, hard: 5 },
  // legendary (v47): each under 0.1%
  dragon: { w: 5, cm: [60, 120], coins: 400, hard: 5 }, ghost: { w: 4, cm: [30, 70], coins: 500, hard: 5 }, coela: { w: 3, cm: [100, 200], coins: 700, hard: 5 },
  kraken: { w: 2, cm: [40, 90], coins: 900, hard: 5 }, cosmic: { w: 1, cm: [50, 100], coins: 1500, hard: 5 },
  // deep sea (v50): only at the harbor, so they never bite in the pond (w: 0); their chances are in SEA
  squid: { w: 0, cm: [20, 60], coins: 20, hard: 2, sea: true }, tuna: { w: 0, cm: [60, 200], coins: 45, hard: 3, sea: true },
  sword: { w: 0, cm: [100, 300], coins: 80, hard: 4, sea: true }, angler: { w: 0, cm: [30, 100], coins: 120, hard: 4, sea: true },
  whaleshark: { w: 0, cm: [400, 1200], coins: 300, hard: 5, sea: true },
};
// Chances out of 10,000 casts from the harbor (v50). Legendary fish are a little likelier than in the pond, still under 0.1% each.
export const SEA = { boot: 800, squid: 2826, tuna: 2000, sword: 1200, angler: 700, whaleshark: 150, shark: 1500, puffer: 500, golden: 300,
  dragon: 8, ghost: 6, coela: 5, kraken: 3, cosmic: 2 };
export const FISHING = {
  bag: 24,             // fish a bag holds
  rare: ["catfish", "shark", "golden", "sword", "angler", "whaleshark"],  // a lucky cat at home doubles the chance of these, and you never hook a boot
  legend: ["dragon", "ghost", "coela", "kraken", "cosmic"],  // legendary: under 0.1% each, lucky cat or not
  tank: { aquarium: 3, bigtank: 8 },     // fish each aquarium holds
  visits: [[12 * 60, 14 * 60], [19 * 60, 22 * 60]], // when Mr. Fishfish is in the yard (minutes of the day, Singapore time)
  wantsBonus: 2,       // he pays double for the fish he's after that day
};
// What a fish is worth: 70% to 130% of its price, by how big it is for its kind.
export function fishPrice(kind, size, wants) {
  const f = FISH[kind];
  if (!f) return 0;
  const frac = f.cm[1] > f.cm[0] ? (Math.min(f.cm[1], Math.max(f.cm[0], size)) - f.cm[0]) / (f.cm[1] - f.cm[0]) : 0.5;
  return Math.max(1, Math.round(f.coins * (0.7 + 0.6 * frac) * (kind === wants ? FISHING.wantsBonus : 1)));
}
// Mr. Fishfish's visit that is on now, or the next one: { from, until, wants } (times in ms).
const hash32 = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; };
// A travelling buyer: when they're next in the yard ({from, until}) and what they pay double for that day.
// allDay (v50): there all day (Mr. Fishfish once the harbor is built; both of them on the test site).
function visitor(t, salt, visits, wanted, allDay) {
  if (allDay) { const day = sgDay(t), start = dayStartMs(day); return { from: start, until: start + 864e5, wants: wanted[hash32(salt + "|" + day) % wanted.length], allDay: true }; }
  for (let d = 0; d < 2; d++) {
    const day = sgDay(t + d * 864e5), start = dayStartMs(day);
    for (const [a, b] of visits) {
      const from = start + a * 60e3, until = start + b * 60e3;
      if (t < until) return { from, until, wants: wanted[hash32(salt + "|" + day) % wanted.length] };
    }
  }
  return null;
}
export function fishmonger(t, allDay = false) {
  const wanted = Object.keys(FISH).filter((k) => k !== "boot" && k !== "golden" && !FISHING.legend.includes(k) && !FISH[k].sea);
  return visitor(t, "fishfish", FISHING.visits, wanted, allDay);
}

/* ---------- the village (v50): buildings the cave pays for together ---------- */
export const BUILDINGS = { weather: 2000, farm: 3000, harbor: 4000, cinema: 5000, planner: 2500 }; // coins to build (v51: the holiday planner)
export const BUILD_MS = 0; // v85: a building opens the moment it's paid for (it used to take a day)
// Farm crops: seed price, hours to grow, coins for a 1-star crop.
export const CROPS = {
  radish: { seed: 10, hours: 4, coins: 22 }, tomato: { seed: 25, hours: 24, coins: 60 },
  pumpkin: { seed: 60, hours: 72, coins: 170 }, monflower: { seed: 150, hours: 168, coins: 520 },
};
export const FARM = {
  plots: 6,
  thirstHours: 24,   // a crop not watered for this long dies (planting counts as watering; ripe crops don't die)
  tip: 2,            // coins for watering someone else's crop, once a day per crop
  stars: [[70, 1], [25, 2], [5, 3]], starPay: { 1: 1, 2: 1.5, 3: 2.5 }, // how good a harvest turns out, and what that's worth
  visits: [[8 * 60, 10 * 60], [17 * 60, 19 * 60]], // when Mr. Veggie is in the yard
  wantsBonus: 2,
};
export function cropPrice(kind, stars, wants) {
  const c = CROPS[kind];
  return c ? Math.round(c.coins * (FARM.starPay[stars] || 1) * (kind === wants ? FARM.wantsBonus : 1)) : 0;
}
export function veggieman(t, allDay = false) { return visitor(t, "veggie", FARM.visits, Object.keys(CROPS), allDay); }
export const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"]; // WhatsApp's quick six
const emojiHex = (e) => [...e].map((c) => c.codePointAt(0).toString(16)).join("-");
const hexEmoji = (h) => { try { return String.fromCodePoint(...h.split("-").map((x) => parseInt(x, 16))); } catch { return null; } };
const SESSION_CACHE_MS = 60e3;  // a warm server remembers who a token belongs to for a minute
const VER_BUCKET_MS = 10 * 60e3; // phones do a full read at least this often (weather, expiring notes)
const MAX_SUBS_PER_PERSON = 5;
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

export function sgDay(now = Date.now()) {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date(now)).reduce((o, x) => ((o[x.type] = x.value), o), {});
  return `${p.year}-${p.month}-${p.day}`;
}

const cleanName = (s) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 20);
const cleanText = (s, n) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, n);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const validPin = (p) => typeof p === "string" && p.length >= 4 && p.length <= 32;
const nameKey = (name) => encodeURIComponent(name.toLowerCase());
const hashPin = (pin, salt) => scryptSync(pin, salt, 32).toString("hex");
const newCode = () => Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
export const LUNCH_LENGTHS = [30, 45, 60, 90];
const publicPerson = ({ id, name, h, m, sh = 9, sm = 0, lunch = null, color, monster }) => ({ id, name, h, m, sh, sm, lunch, color, monster });
const chatKeyTs = (key) => Number(key.split("/").pop().split("-")[0]);

export const makeHandler = (opts) => makeApp(opts).handle;
// A branch deploy (dev--<site>.netlify.app) keeps its own data, so testing never touches the real caves.
export function isDevDeploy(req, context) {
  const host = new URL(req.url).hostname;
  return /^(?!main--)[a-z0-9-]+--/.test(host) && context?.deploy?.context !== "production";
}
const fmt12 = (h, m) => `${(h % 12) || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;

// cache: things a warm server may remember between requests (pass the same object each time).
// purge(tags): empties Netlify's CDN of those cache tags (a removed clip must not stay in the CDN).
// warm(url): fetches a link once so Netlify's CDN keeps it before anyone asks for it.
export function makeApp({ store, webpush, now = () => Date.now(), adminKey = null, fetchFn = (...a) => globalThis.fetch(...a), dev = false, region = null, cache = {}, purge = async () => {}, warm = async () => {}, cexDb = null }) {
  const stats = makeStats({ store, now, adminKey });
  cache.sessions ||= new Map(); cache.streak ||= new Map(); cache.settled ||= new Map();
  // Work the reply doesn't depend on (stats, tidying up). With waitUntil it runs after the reply has gone.
  // v1.6: blocks knocked off by raids come back WORLD.heal later, where nothing has been built since. Returns true if any did.
  async function healDue(cid, members, t) {
    const due = (await keys(`wheal/${cid}/`)).filter((k) => t - Number(k.split("/")[3].split("-")[0]) >= WORLD.heal);
    if (!due.length) return false;
    const inCave = new Set(members.map((p) => p.id)), byPid = {};
    for (const k of due) (byPid[k.split("/")[2]] ||= []).push(k);
    await Promise.all(Object.entries(byPid).map(async ([pid, ks]) => {
      if (inCave.has(pid)) {
        const w = await getJSON(`wplot/${pid}`), cells = w ? w.cells : [], taken = new Set(cells.map(([x, y, z]) => `${x},${y},${z}`));
        for (const k of ks) for (const c of (await getJSON(k))?.cells || []) {
          const key = `${c[0]},${c[1]},${c[2]}`;
          if (!taken.has(key) && cells.length < WORLD.plot * WORLD.plot * WORLD.maxH) { taken.add(key); cells.push(c); }
        }
        await store.setJSON(`wplot/${pid}`, { cells, at: t });
      }
      await Promise.all(ks.map((k) => store.delete(k)));
    }));
    await store.setJSON(`wrev/${cid}`, { rv: rv() });
    return true;
  }
  const later = (ctx, p) => {
    const q = Promise.resolve(p).catch((e) => console.error("later", e));
    if (ctx && typeof ctx.waitUntil === "function") { ctx.waitUntil(q); return null; }
    return q;
  };
  const SPEED = dev ? 60 : 1; // the test site builds and grows 60x faster
  // Village buildings: {kind: openAt} for the ones paid for. Open once openAt has passed.
  // v85: ones paid for before v85 were still due to open up to a day later; they open now.
  const builtOf = async (cid) => (cid ? Object.fromEntries((await keys(`built/${cid}/`)).map((k) => { const [, , kind, at] = k.split("/"); return [kind, Math.min(Number(at), now())]; })) : {});
  const isOpen = (built, kind, t) => !!built[kind] && built[kind] <= t;
  const bump = async (cid) => { if (cid) await store.setJSON(`ver/${cid}`, now().toString(36) + randomBytes(2).toString("hex")); };
  // The ring that counts right now. On the test site you can film before the first ring.
  const ringOf = (cid, day, t) => currentRing(cid, day, t) || (dev ? { r: 0, at: dayStartMs(day), until: dayStartMs(day), closes: ringTimes(cid, day)[0] } : null);
  const verToken = (ver, cid, day, t) => { const r = ringOf(cid, day, t); return `${ver || "0"}.${day}.${r ? r.r : "-"}.${Math.floor(t / VER_BUCKET_MS)}`; };
  const getJSON = async (key, fallback = null) => (await store.get(key, { type: "json" })) ?? fallback;
  const exists = async (key) => (await store.getMetadata(key)) !== null;
  // Write a key only if nobody has it yet; true if we got it. The installed @netlify/blobs (8.2.0) ignores
  // onlyIfNew, so look first (newer versions also honour onlyIfNew, which closes the small gap in between).
  const claimKey = async (key, value) => {
    if (await exists(key)) return false;
    const r = await store.setJSON(key, value, { onlyIfNew: true });
    return !(r && r.modified === false);
  };
  const keys = async (prefix) => (await store.list({ prefix })).blobs.map((b) => b.key);
  const getPerson = (pid) => getJSON(`person/${pid}`);
  const putPerson = (p) => store.setJSON(`person/${p.id}`, p);

  /* ---------- one-time move of v8 data (single "people" list) into a cave ---------- */
  async function migrate() {
    if (cache.migrated) return;
    if (await exists("meta/v9")) { cache.migrated = true; return; }
    const old = await getJSON("people");
    if (!old || !old.length) { await store.setJSON("meta/v9", { at: now(), moved: 0 }); cache.migrated = true; return; }
    if (!(await claimKey("meta/v9-lock", { at: now() }))) return; // another request is migrating right now
    const v8Colors = ["orange", "violet", "teal", "pink", "blue", "amber", "green"];
    const sorted = old.slice().sort((a, b) => (a.at || 0) - (b.at || 0));
    const cid = "c-" + randomBytes(5).toString("hex");
    const code = newCode();
    await store.setJSON(`cave/${cid}`, { id: cid, name: "The Original Cave", owner: sorted[0].id, code, at: now() });
    await store.setJSON(`code/${code}`, cid);
    const day = sgDay(now());
    const oldOt = await getJSON(`ot/${day}`, {});
    await Promise.all(sorted.map(async (p, i) => {
      await putPerson({ id: p.id, name: p.name, h: p.h, m: p.m, color: v8Colors[i % v8Colors.length], monster: i % 4,
        buzz: true, cave: cid, at: p.at || now(), salt: p.salt, hash: p.hash });
      await store.setJSON(`uname/${nameKey(p.name)}`, p.id);
      await store.setJSON(`member/${cid}/${p.id}`, { at: p.at || now() });
      if (oldOt[p.id]) await store.setJSON(`ot/${day}/${p.id}`, oldOt[p.id]);
    }));
    await store.setJSON("meta/v9", { at: now(), moved: sorted.length, cave: cid });
    await Promise.all(["people", "zaps", `ot/${day}`, "meta/v9-lock"].map((k) => store.delete(k)));
    cache.migrated = true;
  }

  async function vapidKeys() {
    if (cache.vapid) return cache.vapid;
    let k = await getJSON("vapid");
    if (!k) {
      k = webpush.generateVAPIDKeys();
      if (!(await claimKey("vapid", k))) k = await getJSON("vapid", k);
    }
    return (cache.vapid = k);
  }

  /* ---------- signed clip links (v34) ----------
     A clip's link carries a signature, so it can be fetched without logging in and kept by Netlify's CDN.
     The first person to watch a clip pulls it across from the store; everyone after that gets the CDN's copy,
     from the edge nearest them, and the phone keeps its own copy too. Links are only handed to the cave. */
  // One lookup per warm server, shared by every link in a reply (so they never disagree).
  function mediaKey() {
    cache.mediaKey ||= (async () => {
      let k = await getJSON("mediakey");
      if (!k) {
        k = randomBytes(32).toString("hex");
        await claimKey("mediakey", k);
        k = await getJSON("mediakey", k); // whoever wrote last, everyone uses what's stored
      }
      return k;
    })();
    cache.mediaKey.catch(() => { cache.mediaKey = null; });
    return cache.mediaKey;
  }
  const mediaSig = (key, kind, cid, day, slot, at) => createHmac("sha256", key).update(`${kind}|${cid}|${day}|${slot}|${at}`).digest("base64url").slice(0, 22);
  const mediaTag = (cid, day, slot) => `clip-${cid}-${day}-${slot}`.replace(/[^\w-]/g, "_");
  async function mediaLinks(cid, day, c) {
    const key = await mediaKey();
    const link = (kind) => `/api/m/${kind}/${cid}/${day}/${c.slot}/${c.at}/${mediaSig(key, kind, cid, day, c.slot, c.at)}`;
    return { src: link("clip"), ...(c.thumb ? { tsrc: link("thumb") } : {}) };
  }

  async function newSession(pid) {
    const token = randomBytes(24).toString("hex");
    await store.setJSON(`sessions/${token}`, { pid, at: now() });
    return token;
  }

  async function auth(req) {
    const m = /^Bearer ([0-9a-f]{48})$/.exec(req.headers.get("authorization") || "");
    if (!m) return null;
    const hit = cache.sessions.get(m[1]);
    let pid = hit && hit.until > now() ? hit.pid : null;
    if (!pid) {
      const s = await getJSON(`sessions/${m[1]}`);
      if (!s) return null;
      pid = s.pid;
      if (cache.sessions.size > 5000) cache.sessions.clear();
      cache.sessions.set(m[1], { pid, until: now() + SESSION_CACHE_MS });
    }
    const me = await getPerson(pid);
    if (!me) cache.sessions.delete(m[1]);
    return me ? { me, token: m[1] } : null;
  }

  // Members in the order they joined the cave (joinedAt comes from the member record).
  async function caveMembers(cid) {
    const mkeys = await keys(`member/${cid}/`);
    const rows = await Promise.all(mkeys.map(async (k) => {
      const pid = k.split("/")[2];
      const [p, mem, lv] = await Promise.all([getPerson(pid), getJSON(k), getJSON(`lvl/${pid}`)]);
      return p && p.cave === cid ? { ...p, joinedAt: mem?.at ?? p.at, level: levelInfo(lv).level } : null;
    }));
    return rows.filter(Boolean).sort((x, y) => x.joinedAt - y.joinedAt || (x.id < y.id ? -1 : 1));
  }

  // The newest chat message, from its own small record (written on every post).
  async function chatLast(cid) {
    let l = await getJSON(`chatlast/${cid}`);
    if (!l) { // caves from before v32: look once, then remember
      const ks = await keys(`chat/${cid}/`);
      const last = ks.length ? ks.reduce((a, b) => (chatKeyTs(b) > chatKeyTs(a) ? b : a)) : null;
      const msg = last && (await getJSON(last));
      l = msg ? { at: msg.at, pid: msg.pid, id: msg.id || last.split("/").pop() } : { at: 0, pid: null, id: null };
      await store.setJSON(`chatlast/${cid}`, l);
    }
    return l;
  }
  // All reactions in a cave: { msgid: { pid: emoji } }, from one listing.
  async function reactionsOf(cid) {
    const out = {};
    for (const k of await keys(`react/${cid}/`)) {
      const [, , mid, pid, hex] = k.split("/");
      const e = hexEmoji(hex);
      if (e) (out[mid] ||= {})[pid] = e;
    }
    return out;
  }
  // The cave home's decorations, from one listing.
  async function homeItems(cid) {
    return (await keys(`hi/${cid}/`)).map((k) => {
      const [, , id, kind, x, y, f, pid, paid] = k.split("/");
      return { id, kind, x: Number(x), y: Number(y), flip: f === "1", by: pid, paid: Number(paid) || 0 };
    }).filter((i) => HOME_KINDS.includes(i.kind));
  }
  const hasAtHome = async (cid, pid, kind) => !!cid && (await homeItems(cid)).some((i) => i.kind === kind && i.by === pid);

  /* ---------- monster coins (v44) ---------- */
  const rv = () => now().toString(36) + randomBytes(2).toString("hex");
  async function credit(pid, amount, why) {
    const amt = Math.trunc(amount);
    if (!amt) return;
    const id = `${String(now()).padStart(13, "0")}-${randomBytes(3).toString("hex")}`;
    await Promise.all([store.setJSON(`led/${pid}/${id}/${amt}/${why}`, 0), store.setJSON(`wv/${pid}`, rv())]);
  }
  async function wallet(pid) {
    const [base, ks] = await Promise.all([getJSON(`coinbase/${pid}`), keys(`led/${pid}/`)]);
    const upto = (base && base.upto) || "";
    const log = ks.map((key) => { const [, , id, amt, why] = key.split("/"); return { id, amt: Number(amt), why: why || "", key }; })
      .filter((e) => e.id > upto && Number.isFinite(e.amt)).sort((a, b) => (a.id < b.id ? -1 : 1));
    return { coins: ((base && base.bal) || 0) + log.reduce((n, e) => n + e.amt, 0), log, base };
  }
  const touchWallet = (pid) => store.setJSON(`wv/${pid}`, rv());
  // Cave Exchange (v82): only when it has a database (cexDb); until then its routes answer 503 and the village shows
  // no Exchange station. The game wallet side of the custody bridge is these few calls.
  const exchange = cexDb && makeExchange({ db: cexDb, now, game: {
    coins: async (pid) => (await wallet(pid)).coins,
    writeLine: (key) => Promise.all([store.setJSON(key, 0), touchWallet(key.split("/")[1])]),
    hasLine: (key) => exists(key),
    upto: async (pid) => ((await getJSON(`coinbase/${pid}`)) || {}).upto || "",
    credit,
  } });
  async function cexAnswer(fn) {
    if (!exchange) return json({ error: "The exchange isn't open yet.", cexDown: true }, 503);
    try { const r = await fn(); return json(r.body, r.status); }
    catch (e) { console.error("exchange", e); return json({ error: "The exchange is closed for a moment. Try again soon.", cexDown: true }, 503); }
  }
  // Annual leave left this calendar year (v81): 10, less days off already paid and weekday days off still to come.
  async function leaveLeft(p, today) {
    const yr = today.slice(0, 4);
    const [used, planned] = await Promise.all([keys(`al/${p.id}/${yr}/`), keys(`leave/${p.id}/`)]);
    const done = new Set(used.map((k) => k.split("/")[3]));
    const ahead = planned.map((k) => k.split("/")[2]).filter((d) => d >= today && d.startsWith(yr) && !done.has(d)
      && weekdayOf(d) >= 1 && weekdayOf(d) <= 5 && !holidayOf(regionOf(p), d));
    return Math.max(0, ANNUAL_LEAVE - done.size - ahead.length);
  }
  // v78: events since a time, from the stats log (ev/<kind>/<ts13>_<parts>). The log is listed in 1e8 ms (~28 h) slices
  // by the first 5 digits of the time, so a week is about 7 small listings instead of 90 days of events.
  async function evSince(kind, since) {
    const a = Math.floor(since / 1e8), b = Math.floor(now() / 1e8), pre = `ev/${kind}/`;
    const lists = await Promise.all(Array.from({ length: b - a + 1 }, (_, i) => keys(pre + String(a + i).padStart(5, "0"))));
    return lists.flat().map((k) => k.slice(pre.length).split("_")).filter((p) => Number(p[0]) >= since);
  }
  // One day's wage, once (v79: shared by the app and the clock). times = 2 on a public holiday.
  // Twice the wage on a public holiday in their region, and (v81) on their own day off while they have annual
  // leave left that year; a day off after that pays nothing.
  async function payWage(p, day) {
    if (!(await payOnce(p.id, day, "pay"))) return false;
    const [coffee, act, leave] = await Promise.all([hasAtHome(p.cave, p.id, "coffee"), activeBonus(p.id), exists(`leave/${p.id}/${day}`)]);
    const kind = holidayOf(regionOf(p), day) ? "holiday" : leave ? "leave" : "pay";
    if (kind === "leave") {
      const used = (await keys(`al/${p.id}/${day.slice(0, 4)}/`)).length;
      if (used >= ANNUAL_LEAVE || !(await claimKey(`al/${p.id}/${day.slice(0, 4)}/${day}`, 0))) return false;
    }
    await credit(p.id, Math.round((COINS.day + (coffee ? COINS.coffee : 0)) * (kind === "pay" ? 1 : 2) * (1 + act.pct / 100)), `${kind}.${day}`);
    return true;
  }
  // v79: wages arrive on their own. Every 15 minutes the clock pays anyone whose clock-out has passed today: a workday's
  // wage, or twice that on a public holiday in their region. Weekends pay nothing; a personal day off pays double (v81), and nobody
  // has to open the app (the 5-day streak bonus still comes from opening it).
  // A note from the app in a cave's chat (v80): no sender, shown centred.
  async function sysChat(cid, text) {
    const at = now(), id = `${String(at).padStart(13, "0")}-${randomBytes(3).toString("hex")}`;
    const msg = { id, sys: true, pid: "sys", name: "Clock-out", color: "green", monster: 0, text, at }; // name/monster for phones before v80
    await Promise.all([store.setJSON(`chat/${cid}/${id}`, msg), store.setJSON(`chatlast/${cid}`, { at, pid: "sys", id })]);
    await bump(cid);
  }
  // v80, once: a +500 village button gave Shunyi's coins away without asking (it asks first now). Terry sends her 300
  // back with an apology in her cave. Her name is matched without spaces or case; if nobody matches, nothing happens.
  async function fixups() {
    if (await exists("fix/v80-shunyi")) return;
    const k = (await keys("uname/")).find((x) => decodeURIComponent(x.slice(6)).replace(/\s+/g, "") === "shunyi");
    const p = k && (await getPerson(await getJSON(k)));
    if (!p) return;
    if (!(await claimKey("fix/v80-shunyi", { at: now(), pid: p.id }))) return;
    await credit(p.id, 300, "sorry.v80");
    if (p.cave) await sysChat(p.cave, `Sorry ${p.name}! The +500 button in the village gave your coins away without asking. It asks first now, and you've got 300 coins back from us. 🙏`);
  }
  async function payday() {
    await fixups();
    const t = now(), today = sgDay(t), sec = sgSeconds(t), wd = weekdayOf(today);
    if (wd < 1 || wd > 5) return { paid: 0 };
    let paid = 0;
    const people = (await Promise.all((await keys("person/")).map((k) => getJSON(k)))).filter(Boolean);
    for (const p of people) {
      if (sec < p.h * 3600 + p.m * 60 || (await exists(`paid/${p.id}/${today}/pay`))) continue;
      if (await payWage(p, today)) paid++;
    }
    return { paid };
  }
  // The active bonus (v78): chat, zaps and vlogs over the last 7 days.
  async function activeBonus(pid) {
    const [m, z, c] = await Promise.all(["msg", "zap", "clip"].map((k) => evSince(k, now() - 7 * 864e5)));
    const n = (list) => list.filter((e) => e[1] === pid).length, msgs = n(m), zaps = n(z), clips = n(c);
    const points = Math.min(msgs, 20) + 2 * Math.min(zaps, 10) + 5 * Math.min(clips, 6);
    const tier = COINS.active.find(([at]) => points >= at);
    return { msgs, zaps, clips, points, pct: tier ? tier[1] : 0 };
  }
  const fishOf = (k, at) => { const seg = k.split("/"); return { id: seg[at], kind: seg[at + 1], size: Number(seg[at + 2]), ...(seg[at + 3] ? { by: seg[at + 3] } : {}) }; };
  const bagOf = async (pid) => (await keys(`bag/${pid}/`)).map((k) => fishOf(k, 2)).filter((f) => FISH[f.kind] || CROPS[f.kind]); // fish and (v50) crops
  // v90: Siege helpers. Ammo and weapons are counted from ledger-style keys, like coins.
  async function invOf(pid) {
    const out = {};
    for (const k of await keys(`inv/${pid}/`)) { const [, , , item, n] = k.split("/"); out[item] = (out[item] || 0) + (Number(n) || 0); }
    out.sling = 1; // everyone has a slingshot
    return out;
  }
  const addInv = (pid, item, n) => store.setJSON(`inv/${pid}/${String(now()).padStart(13, "0")}-${randomBytes(3).toString("hex")}/${item}/${n}`, 0);
  async function houseOf(pid) {
    const h = await getJSON(`house/${pid}`);
    return h && Array.isArray(h.pieces) ? { ...h, broken: [] } : null; // grid houses (v90-91, dev only) don't count; v94: nothing is "broken", it's rubble
  }
  // the first visit: a little wooden hut and ten pebbles, free
  async function siegeStart(pid) {
    const old = await getJSON(`house/${pid}`);
    if (old && Array.isArray(old.pieces)) return;
    if (old) await store.setJSON(`house/${pid}`, { ...STARTER_HOUSE, at: now() }); // a grid house from v90-91 (dev only) starts over as the hut
    if (!(await claimKey(`paid/${pid}/siegestart`, 0))) return;
    await Promise.all([store.setJSON(`house/${pid}`, { ...STARTER_HOUSE, at: now() }),
      ...Object.entries(SIEGE.starterAmmo).map(([item, n]) => addInv(pid, item, n))]);
  }
  // v89: the fund for the next cartoon: which episode, how much is in, who gave, and whether it's paid for
  async function cartoonFund(cid) {
    const funded = await keys(`cfunded/${cid}/`), waiting = funded.map((k) => Number(k.split("/")[2])).filter((e) => e > FILMS_MADE).sort((a, b) => a - b)[0];
    const ep = waiting || FILMS_MADE + 1, give = {};
    let raised = 0;
    for (const k of await keys(`cfund/${cid}/${ep}/`)) { const [, , , , pid, amt] = k.split("/"), a = Number(amt) || 0; raised += a; give[pid] = (give[pid] || 0) + a; }
    const donors = Object.entries(give).map(([pid, amt]) => ({ pid, amt })).sort((x, y) => y.amt - x.amt);
    return { ep, price: CARTOON_FUND, raised, donors, funded: waiting ? await getJSON(`cfunded/${cid}/${ep}`) : null, made: FILMS_MADE };
  }
  // The village: what each building costs, what's been given and by whom, and when it opens.
  async function villageOf(cid) {
    const [dons, built] = await Promise.all([keys(`don/${cid}/`), builtOf(cid)]);
    const out = {};
    for (const [kind, price] of Object.entries(BUILDINGS)) out[kind] = { price, raised: 0, donors: {}, openAt: built[kind] || null };
    for (const k of dons) {
      const [, , kind, , pid, amt] = k.split("/"), b = out[kind], a = Number(amt) || 0;
      if (b) { b.raised += a; b.donors[pid] = (b.donors[pid] || 0) + a; }
    }
    for (const b of Object.values(out)) b.donors = Object.entries(b.donors).map(([pid, amt]) => ({ pid, amt })).sort((x, y) => y.amt - x.amt);
    return out;
  }
  // The farm: each plot's crop and how it's doing. A crop dies if it goes FARM.thirstHours without water before it's ripe.
  async function farmOf(cid, t) {
    const [pks, wks] = await Promise.all([keys(`plot/${cid}/`), keys(`pw/${cid}/`)]);
    const waters = {};
    for (const k of wks) { const [, , cropId, at, pid] = k.split("/"); (waters[cropId] ||= []).push({ at: Number(at), pid, k }); }
    const plots = Array.from({ length: FARM.plots }, (_, n) => ({ n, crop: null }));
    for (const k of pks) {
      const [, , n, id, kind, by, at] = k.split("/"), p = plots[Number(n)];
      if (!p || !CROPS[kind]) continue;
      if (p.crop && p.crop.at <= Number(at)) continue; // two planted at once: the first one counts
      p.crop = { id, kind, by, at: Number(at), k };
    }
    const thirst = FARM.thirstHours * 3600e3 / SPEED;
    for (const p of plots) {
      const c = p.crop;
      if (!c) continue;
      c.ripeAt = c.at + CROPS[c.kind].hours * 3600e3 / SPEED;
      const ws = (waters[c.id] || []).sort((a, b) => a.at - b.at);
      c.wk = ws.map((w) => w.k);
      let last = c.at, dead = null;
      for (const w of ws) { if (w.at > c.ripeAt) break; if (w.at - last > thirst) { dead = last + thirst; break; } last = w.at; }
      const end = Math.min(t, c.ripeAt);
      if (!dead && end - last > thirst) dead = last + thirst;
      c.lastWater = last; c.dryAt = last + thirst; c.lastBy = ws.length ? ws[ws.length - 1].pid : c.by;
      c.status = dead ? "dead" : t >= c.ripeAt ? "ripe" : "growing";
      c.waterers = [...new Set(ws.filter((w) => w.at >= dayStartMs(sgDay(t))).map((w) => w.pid))]; // who watered it today
    }
    return plots;
  }
  const farmOut = (plots) => plots.map((p) => ({ n: p.n, crop: p.crop && (({ k, wk, ...c }) => c)(p.crop) }));
  const tankOf = async (cid) => (await keys(`tank/${cid}/`)).map((k) => fishOf(k, 2)).filter((f) => FISH[f.kind]);
  const tankRoom = (items) => items.reduce((n, i) => n + (FISHING.tank[i.kind] || 0), 0);
  const paidToday = async (pid, day) => new Set((await keys(`paid/${pid}/${day}/`)).map((k) => k.split("/")[3]));
  // Once per person per day (or once ever): true the first time.
  const payOnce = (pid, day, what) => claimKey(`paid/${pid}/${day}/${what}`, 0);
  // Runs when the app is opened: welcome coins, today's attendance, wages that are due, and tidying a long ledger.
  // The 100 welcome coins, once. Given when you open the app, or (v48) when someone zaps you first, so nobody is left at 0.
  async function welcome(pid) {
    if (cache.welcomed?.has(pid)) return;
    if (!(await exists(`paid/${pid}/welcome`)) && (await claimKey(`paid/${pid}/welcome`, 0))) await credit(pid, COINS.welcome, "welcome");
    (cache.welcomed ||= new Set()).add(pid);
  }
  async function settle(me) {
    const t = now(), day = sgDay(t), sec = sgSeconds(t), offSec = me.h * 3600 + me.m * 60;
    const memo = `${day}|${sec >= offSec}`;
    if (cache.settled.get(me.id) === memo) return;
    const [, w, marks, paid, off] = await Promise.all([welcome(me.id), wallet(me.id), keys(`work/${me.id}/`), paidToday(me.id, day), offFn(me)]); // w is only for tidying the ledger
    const days = new Set(marks.map((k) => k.split("/")[2]));
    if (isWorkday(day, off) && !days.has(day) && !paid.has("pay")) { await store.setJSON(`work/${me.id}/${day}`, 0); days.add(day); }
    // A worked day is paid from clock-out time on; a day you only opened before clocking out is paid the next time you open.
    const due = [...days].filter((d) => d < day || sec >= offSec).sort();
    if (due.length) {
      for (const d of due) {
        await payWage(me, d);
        await store.delete(`work/${me.id}/${d}`);
      }
    }
    // Fold old lines into one number so the ledger stays short (never the last 10, never the last minute).
    if (w.log.length > 40) {
      let n = 0;
      while (n < w.log.length - 10 && Number(w.log[n].id.slice(0, 13)) < t - 60e3) n++;
      if (n > 0) {
        const fold = w.log.slice(0, n);
        await store.setJSON(`coinbase/${me.id}`, { bal: ((w.base && w.base.bal) || 0) + fold.reduce((x, e) => x + e.amt, 0), upto: fold[n - 1].id });
        await Promise.all(fold.map((e) => store.delete(e.key)));
      }
    }
    cache.settled.set(me.id, memo);
  }
  const homeRv = async (cid) => (await getJSON(`homerev/${cid}`))?.rv || "0";
  const chatRv = async (cid) => (await getJSON(`chatre/${cid}`))?.rv || "0";
  async function chatLatest(cid) {
    const l = await chatLast(cid);
    return l.at ? { at: l.at, pid: l.pid } : null;
  }

  async function state(me) {
    const t = now();
    const day = sgDay(t);
    // v1.8: the player's own reads and the cave's reads start together (they used to run one after the other).
    const mineP = Promise.all([getJSON(`lvl/${me.id}`), wallet(me.id), paidToday(me.id, day), getJSON(`wv/${me.id}`), bagOf(me.id), leaveLeft(me, day)]);
    const cid = me.cave, ring = cid ? ringOf(cid, day, t) : null;
    const P = cid && {
      cave: getJSON(`cave/${cid}`), ver: getJSON(`ver/${cid}`), members: caveMembers(cid), leave: keys(`dayoff/${day}/`),
      latest: chatLatest(cid), clips: ring ? clipsOf(cid, day) : Promise.resolve([]), built: builtOf(cid), kopi: keys(`kopi/${cid}/${day}/`),
      pow: Promise.all([cheersToday(day), liveNotes(cid, t), keys(`roar/${day}/`).then((ks) => Promise.all(ks.map((k) => getJSON(k))))]),
      // each member's overtime, my last zap at them and whether they get pushes, read alongside their person records
      each: keys(`member/${cid}/`).then((ks) => Promise.all(ks.map(async (k) => {
        const pid = k.split("/")[2];
        const [ot, zap, reach] = await Promise.all([getJSON(`ot/${day}/${pid}`), pid === me.id ? null : getJSON(`zap/${me.id}/${pid}`), exists(`subs/${pid}`)]);
        return [pid, { ot, zap, reach }];
      }))).then((rows) => new Map(rows)),
    };
    if (P) Object.values(P).forEach((q) => q.catch(() => {}));
    const [lvRec, w, paid, wver, bag, leaveLeftNow] = await mineP;
    const lv = levelInfo(lvRec);
    const power = POWERS[me.monster] || "jelly";
    const sameMonth = me.monsterChangedAt && monthOf(me.monsterChangedAt) === monthOf(t);
    const [yy, mm] = monthOf(t).split("-").map(Number);
    const base = {
      now: t, day, cooldownMs: ZAP_COOLDOWN_MS, colors: COLORS, ...(dev ? { dev: true } : {}), ...(exchange ? { cex: true } : {}),
      me: {
        ...publicPerson(me), buzz: me.buzz !== false, fx: me.fx !== false, city: me.city || null,
        region: regionOf(me), off: holidayOf(regionOf(me), day) ? { kind: "holiday", name: holidayOf(regionOf(me), day) } : null,
        ...lv, power, ready: READY.has(power),
        canReroll: !sameMonth,
        nextReroll: sameMonth ? `${mm === 12 ? yy + 1 : yy}-${String(mm === 12 ? 1 : mm + 1).padStart(2, "0")}-01` : null,
        cheersLeft: 0, notesLeft: 0, canPin: false, roared: false,
        leave: { left: leaveLeftNow, of: ANNUAL_LEAVE },
        coins: w.coins, coinLog: w.log.slice(-10).map(({ id, amt, why }) => ({ id, amt, why })),
        did: { water: paid.has("water"), pet: paid.has("pet"), vend: paid.has("vend") },
        bag: bag.map((f) => (CROPS[f.kind] ? { ...f, crop: true, worth: cropPrice(f.kind, f.size, veggieman(t, dev).wants) }
          : { ...f, worth: fishPrice(f.kind, f.size, (fishmonger(t, dev) || {}).wants) })),
      },
      fishfish: fishmonger(t, dev), veggie: veggieman(t, dev), bagMax: FISHING.bag,
      cave: null,
    };
    if (!P) return base;
    const [cave, ver] = await Promise.all([P.cave, P.ver]);
    if (!cave) return base;
    const [members, built] = await Promise.all([P.members, P.built]);
    if (isOpen(built, "harbor", t)) { // Mr. Fishfish lives at the harbor now: here all day
      base.fishfish = fishmonger(t, true);
      base.me.bag = base.me.bag.map((f) => (f.crop ? f : { ...f, worth: fishPrice(f.kind, f.size, base.fishfish.wants) }));
    }
    const leaveToday = new Set((await P.leave).map((k) => k.split("/")[2]));
    const offOf = (p) => (leaveToday.has(p.id) ? { kind: "leave", name: "Day off" } : (holidayOf(regionOf(p), day) ? { kind: "holiday", name: holidayOf(regionOf(p), day) } : null));
    base.me.off = offOf(me);
    const ids = new Set(members.map((p) => p.id));
    const [each, latest, extra, today] = await Promise.all([
      P.each,
      P.latest,
      powersState(me, lv.level, power, cave, members, ids, day, t, base.me, P.pow, isOpen(built, "weather", t)),
      P.clips,
    ]);
    const otMap = {}, zapMap = {}, none = {};
    members.forEach((p) => {
      const { ot, zap } = each.get(p.id) || none;
      if (ot) otMap[p.id] = ot;
      if (zap && t - zap.at < ZAP_COOLDOWN_MS) zapMap[p.id] = zap.at;
    });
    const mine = ring && today.find((c) => c.pid === me.id && c.r === ring.r);
    base.me.clip = mine ? { at: mine.at, late: mine.late, r: mine.r } : null;
    return {
      ...base, v: `${verToken(ver, cid, day, t)}.${wver || "0"}`,
      cave: {
        id: cave.id, name: cave.name, owner: cave.owner, code: cave.code,
        members: members.map((p) => ({ ...publicPerson(p), level: p.level, off: offOf(p) })),
        ot: otMap, zaps: zapMap,
        reachable: members.filter((p) => (each.get(p.id) || none).reach).map((p) => p.id),
        chatLatest: latest,
        ring: ring ? { ...ring, of: RING_COUNT } : null,
        clipsToday: today.map((c) => ({ pid: c.pid, at: c.at, late: c.late, r: c.r })),
        built, // v50: village buildings, {kind: openAt}
        kopi: (await P.kopi).map((k) => { const [, , , to, from] = k.split("/"); return { to, from }; }), // v89: today's kopis
        ...extra,
      },
    };
  }

  /* ---------- monster powers in the cave state ---------- */
  async function cheersToday(day) {
    return (await keys(`cheer/${day}/`)).map((k) => { const [, , to, rest] = k.split("/"); const [ts, from, l] = rest.split("_"); return { to, from, at: Number(ts), lv: Number(l) || 1 }; });
  }
  async function liveNotes(cid, t) {
    const rows = (await Promise.all((await keys(`note/${cid}/`)).map(async (k) => { const v = await getJSON(k); return v && { ...v, k }; }))).filter(Boolean);
    const dead = rows.filter((n) => n.expires <= t);
    await Promise.all(dead.map((n) => store.delete(n.k)));
    return rows.filter((n) => n.expires > t).sort((a, b) => (b.pinned - a.pinned) || (a.at - b.at)).map(({ k, ...n }) => n);
  }
  async function powersState(me, level, power, cave, members, ids, day, t, meOut, pre, station = false) {
    const [cheers, notes, allRoars] = await pre;
    const roars = allRoars.filter((r) => r && ids.has(r.pid)).sort((a, b) => a.at - b.at);
    const cheerMap = {};
    for (const c of cheers) if (ids.has(c.to)) (cheerMap[c.to] ||= []).push({ from: c.from, lv: c.lv });
    if (power === "mush" && level >= 1) meOut.cheersLeft = Math.max(0, CHEERS_PER_DAY[level] - cheers.filter((c) => c.from === me.id).length);
    if (power === "tako" && level >= 1) {
      const mine = notes.filter((n) => n.pid === me.id);
      meOut.notesLeft = Math.max(0, NOTES_AT_ONCE[level] - mine.length);
      meOut.canPin = level >= 3 && !mine.some((n) => n.pinned);
    }
    meOut.roared = roars.some((r) => r.pid === me.id);

    // Fluff: weather at each Fluff's clock-out time (whole cave sees it on their card).
    // v50: once the cave's weather station is built, everyone who has set a city gets all of it.
    const weather = {};
    await Promise.all(members.filter((p) => p.city && (station || (p.monster === M.fluff && p.level >= 1))).map(async (p) => {
      try {
        const data = await getWeather({ store, fetchFn, now, lat: p.city.lat, lon: p.city.lon });
        weather[p.id] = { city: p.city.name, at: weatherAt(data, day, p.h), daily: station || p.level >= 3 ? dailyOf(data) : null };
      } catch (e) { console.error("weather", e.message); }
    }));

    const out = { cheers: cheerMap, notes, roars, weather, station };
    // Cyclo: only the Cyclo owner sees these
    if (power === "cyclo" && level >= 1) {
      const uses = await Promise.all(members.map((p) => getJSON(`use/${day}/${p.id}`)));
      out.online = members.filter((p, i) => uses[i] && t - uses[i].last < 3 * 60e3).map((p) => p.id);
      if (level >= 2) {
        const reads = await Promise.all(members.map((p) => getJSON(`read/${cave.id}/${p.id}`)));
        out.seen = Object.fromEntries(members.map((p, i) => [p.id, reads[i]?.at || 0]));
      }
      if (level >= 3) {
        const days = [];
        for (let d = addDays(day, -((weekdayOf(day) + 6) % 7)); d <= day; d = addDays(d, 1)) if (isWorkday(d)) days.push(d);
        let owl = null;
        await Promise.all(days.flatMap((d) => members.map(async (p) => {
          const o = await getJSON(`ot/${d}/${p.id}`);
          if (o && o.on && o.end != null && o.end > p.h * 3600 + p.m * 60 && (!owl || o.end > owl.end)) owl = { pid: p.id, end: o.end, day: d };
        })));
        out.nightOwl = owl;
      }
    }
    return out;
  }

  /* ---------- Cave Calendar clips ---------- */
  // Clip metadata under a prefix, each with its slot (the last key segment) and ring number.
  async function metasUnder(prefix) {
    const ks = await keys(prefix);
    return (await Promise.all(ks.map(async (k) => {
      const m = await getJSON(k), seg = k.split("/").pop();
      return m && { ...m, slot: seg, r: m.r ?? parseSlot(seg).r, day: k.split("/")[2] };
    }))).filter(Boolean);
  }
  // A month of clips for the calendar: one read per day, not one per clip. Each day's record carries the etags
  // of the clips it was built from, so a new clip, a retake or a deletion makes that day rebuild itself.
  async function monthClips(cid, month, ctx) {
    const [metaList, sumKeys] = await Promise.all([store.list({ prefix: `clipmeta/${cid}/${month}` }), keys(`daysum/${cid}/${month}`)]);
    const byDay = {};
    for (const b of metaList.blobs) (byDay[b.key.split("/")[2]] ||= []).push(b);
    const have = new Set(sumKeys.map((k) => k.split("/")[2]));
    const out = (await Promise.all(Object.entries(byDay).map(async ([day, blobs]) => {
      const sig = blobs.map((b) => `${b.key.split("/").pop()}:${b.etag}`).sort().join("|");
      const sum = have.has(day) ? await getJSON(`daysum/${cid}/${day}`) : null;
      if (sum && sum.sig === sig) return sum.clips;
      const clips = (await Promise.all(blobs.map(async (b) => {
        const m = await getJSON(b.key), seg = b.key.split("/").pop();
        return m && { ...m, slot: seg, r: m.r ?? parseSlot(seg).r, day };
      }))).filter(Boolean);
      await store.setJSON(`daysum/${cid}/${day}`, { sig, clips });
      return clips;
    }))).flat();
    const gone = sumKeys.filter((k) => !byDay[k.split("/")[2]]);
    if (gone.length) await later(ctx, Promise.all(gone.map((k) => store.delete(k))));
    return out;
  }
  const clipsOf = async (cid, day) => (await metasUnder(`clipmeta/${cid}/${day}/`)).sort((a, b) => a.r - b.r || a.at - b.at);
  async function dropClip(cid, day, slot, pid) {
    const idx = await keys(`myclip/${pid}/${cid}/${day}/${slot}_`);
    if (slot === pid) idx.push(...(await keys(`myclip/${pid}/${cid}/${day}_`))); // v15 index
    await Promise.all([`clip/${cid}/${day}/${slot}`, `thumb/${cid}/${day}/${slot}`, `clipmeta/${cid}/${day}/${slot}`, ...idx].map((k) => store.delete(k)));
    try { await purge([mediaTag(cid, day, slot)]); } catch (e) { console.error("purge", e.message); }
  }
  async function dropCaveClips(cid) {
    const metas = await keys(`clipmeta/${cid}/`);
    await Promise.all(metas.map((k) => { const [, , day, slot] = k.split("/"); return dropClip(cid, day, slot, parseSlot(slot).pid); }));
    await Promise.all((await keys(`daysum/${cid}/`)).map((k) => store.delete(k)));
  }
  async function dropPersonClips(pid) {
    const idx = await keys(`myclip/${pid}/`);
    await Promise.all(idx.map((k) => {
      const parts = k.split("/");
      return parts.length === 5 ? dropClip(parts[2], parts[3], parts[4].split("_")[0], pid) : dropClip(parts[2], parts[3].split("_")[0], pid, pid);
    }));
  }

  // Scheduled every 5 minutes: ring each cave's phones at its random times (RING_COUNT a day).
  async function ringCave(cave, day, r) {
    let sent = 0;
    await Promise.all((await caveMembers(cave.id)).map(async (p) => {
      sent += await sendPush(p.id, {
        title: `⏰ ${cave.name}: film time!`,
        body: "Film 3 seconds of what you're doing right now. You have 10 minutes.",
        tag: `ring-${day}-${r}`, url: "/?film=1", buzz: p.buzz !== false, kind: "ring",
      });
    }));
    return sent;
  }
  async function ringTick() {
    const t = now(), day = sgDay(t), sec = sgSeconds(t);
    if (sec < RING_FROM || sec > RING_TO + 35 * 60) return { caves: 0, sent: 0 }; // no rings at night: nothing to read
    let caves = 0, sent = 0;
    const all = await Promise.all((await keys("cave/")).map((k) => getJSON(k)));
    await Promise.all(all.map(async (cave) => {
      if (!cave) return;
      const r = ringTimes(cave.id, day).findIndex((at) => t >= at && t < at + 30 * 60e3); // a late job doesn't ring hours later
      if (r < 0) return;
      // Claimed once per ring, so the 5-minute runs after it don't ring again.
      if (!(await claimKey(`ringsent/${cave.id}/${day}.${r}`, { at: t }))) return;
      caves++;
      sent += await ringCave(cave, day, r);
      await bump(cave.id);
    }));
    return { caves, sent };
  }

  // A person's days off: their public holidays plus days they marked off. Off days count like weekends.
  async function offFn(p) {
    const region = regionOf(p), leave = new Set((await keys(`leave/${p.id}/`)).map((k) => k.split("/")[2]));
    return (day) => leave.has(day) || !!holidayOf(region, day);
  }
  async function touchStreak(p) {
    const today = sgDay(now()), pid = p.id;
    if (!isWorkday(today) || cache.streak.get(pid) === today) return;
    let rec = await getJSON(`lvl/${pid}`);
    if (rec && rec.lastDay === today) { cache.streak.set(pid, today); return; } // the usual case: one read, once
    const off = await offFn(p);
    if (!isWorkday(today, off)) return;
    if (!rec) {
      const days = new Set((await keys("use/")).filter((k) => k.endsWith("/" + pid)).map((k) => k.split("/")[1]));
      days.delete(today);
      rec = backfill(days, today, off);
    }
    const next = streakUpdate(rec, today, off);
    await store.setJSON(`lvl/${pid}`, next);
    if (next.streak > 0 && next.streak % COINS.streakEvery === 0 && (await payOnce(pid, today, "streak"))) await credit(pid, COINS.streak, `streak.${next.streak}`);
    await bump(p.cave); // the cave sees levels
    cache.streak.set(pid, today);
  }

  // Scheduled every 15 minutes: Fluff Lv2+ gets one rain alert 25-45 minutes before clock-out.
  async function rainAlerts() {
    const t = now(), today = sgDay(t), nowSec = sgSeconds(t);
    if (nowSec < 15 * 60) { // once a day, tidy up old power records
      const cut = addDays(today, -14);
      const old = (await Promise.all(["cheer/", "roar/", "rainalert/", "ringsent/", "dayoff/", "hpush/"].map(keys))).flat().filter((k) => k.split("/")[1] < cut);
      old.push(...(await keys("leave/")).filter((k) => k.split("/")[2] < addDays(today, -60)));
      await Promise.all(old.map((k) => store.delete(k)));
      // v82: the exchange's daily jobs (close IPOs, expire orders, finish stuck transfers), only once a day so its
      // database can sleep; a failure there never stops the rest of the clock's work.
      if (exchange) await exchange.jobs().then((r) => console.log("exchange jobs", JSON.stringify(r)), (e) => console.error("exchange jobs", e));
    }
    if (!isWorkday(today)) return { checked: 0, sent: 0 };
    let checked = 0, sent = 0;
    const people = (await Promise.all((await keys("person/")).map((k) => getJSON(k)))).filter((p) => p && p.city);
    const stations = new Map(); // cave -> weather station open? (v50: then everyone in it gets rain alerts)
    const station = async (cid) => { if (!cid) return false; if (!stations.has(cid)) stations.set(cid, isOpen(await builtOf(cid), "weather", t)); return stations.get(cid); };
    for (const p of people) {
      const off = p.h * 3600 + p.m * 60;
      if (nowSec < off - 45 * 60 || nowSec >= off - 25 * 60) continue;
      const fromStation = await station(p.cave);
      if (!fromStation && (p.monster !== M.fluff || levelInfo(await getJSON(`lvl/${p.id}`)).level < 2)) continue;
      const ak = `rainalert/${today}/${p.id}`;
      if (await exists(ak)) continue;
      if (!isWorkday(today, await offFn(p))) continue; // nobody needs a rain alert on their day off
      checked++;
      let w = null;
      try { w = weatherAt(await getWeather({ store, fetchFn, now, lat: p.city.lat, lon: p.city.lon }), today, p.h); } catch (e) { continue; }
      await store.setJSON(ak, { at: t, rain: w ? w.rain : null });
      if (w && w.rain >= 50) sent += await sendPush(p.id, {
        title: fromStation && p.monster !== M.fluff ? "Weather station: bring an umbrella" : "Fluff says: bring an umbrella",
        body: `${w.rain}% chance of rain around ${fmt12(p.h, p.m)} in ${p.city.name}.`,
        tag: "rain", url: "/", buzz: p.buzz !== false,
      });
    }
    return { checked, sent };
  }

  async function sendPush(pid, payload) {
    const key = `subs/${pid}`;
    const [subs, { publicKey, privateKey }] = await Promise.all([getJSON(key, []), vapidKeys()]);
    if (!subs.length) return 0;
    const opts = { TTL: 600, urgency: "high", vapidDetails: { subject: "mailto:clockout@example.com", publicKey, privateKey } };
    let sent = 0;
    const keep = [];
    await Promise.all(subs.map(async (sub) => {
      try { await webpush.sendNotification(sub, JSON.stringify(payload), opts); sent++; keep.push(sub); }
      catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) return; keep.push(sub); }
    }));
    if (keep.length !== subs.length) { if (keep.length) await store.setJSON(key, keep); else await store.delete(key); }
    return sent;
  }

  async function dropEndpointEverywhere(endpoint, exceptKey) {
    await Promise.all((await keys("subs/")).filter((k) => k !== exceptKey).map(async (k) => {
      const list = await getJSON(k, []);
      const next = list.filter((s) => s.endpoint !== endpoint);
      if (next.length !== list.length) { if (next.length) await store.setJSON(k, next); else await store.delete(k); }
    }));
  }

  async function claimCode(cid) {
    for (let i = 0; i < 8; i++) {
      const code = newCode();
      if (await claimKey(`code/${code}`, cid)) return code;
    }
    throw new Error("Could not create an invite code.");
  }

  // Take a person out of their cave. Hands the cave to the next member, or deletes it if empty.
  // Returns the cave id if the cave is still there (so the others can be told), or null.
  async function leaveCave(person) {
    const cid = person.cave;
    if (!cid) return null;
    await store.delete(`member/${cid}/${person.id}`);
    await putPerson({ ...person, cave: null });
    const cave = await getJSON(`cave/${cid}`);
    if (!cave) return null;
    const rest = (await caveMembers(cid)).filter((p) => p.id !== person.id);
    if (!rest.length) {
      await store.delete(`code/${cave.code}`);
      await store.delete(`cave/${cid}`);
      await Promise.all([...(await keys(`chat/${cid}/`)), ...(await keys(`ctc/${cid}/`)), ...(await keys(`react/${cid}/`)), ...(await keys(`hi/${cid}/`)), ...(await keys(`tank/${cid}/`)),
        ...(await keys(`don/${cid}/`)), ...(await keys(`built/${cid}/`)), ...(await keys(`kopi/${cid}/`)), ...(await keys(`cfund/${cid}/`)), ...(await keys(`cfunded/${cid}/`)), ...(await keys(`builtlock/${cid}/`)), ...(await keys(`plot/${cid}/`)), ...(await keys(`pw/${cid}/`)),
        `chatlast/${cid}`, `chatre/${cid}`, `ver/${cid}`, `homerev/${cid}`, `wrev/${cid}`, `wonline/${cid}`, ...(await keys(`wheal/${cid}/`))].map((k) => store.delete(k)));
      await dropCaveClips(cid);
      return null;
    }
    if (cave.owner === person.id) await store.setJSON(`cave/${cid}`, { ...cave, owner: rest[0].id });
    return cid;
  }

  async function joinCave(person, cid) {
    const count = (await keys(`member/${cid}/`)).length;
    if (count >= MAX_MEMBERS) return { error: "This cave is full.", status: 409 };
    await store.setJSON(`member/${cid}/${person.id}`, { at: now() });
    await putPerson({ ...person, cave: cid });
    return null;
  }

  async function handle(req, ctx) {
    const url = new URL(req.url);
    const route = url.pathname.replace(/^\/api\/?/, "").replace(/\/$/, "");
    const method = req.method.toUpperCase();
    let body = {};
    if (method === "POST" && route !== "clip") {
      try { const text = await req.text(); body = text ? JSON.parse(text) : {}; } catch { return json({ error: "Body must be JSON." }, 400); }
      if (!body || typeof body !== "object") return json({ error: "Body must be a JSON object." }, 400);
    }

    try {
      await migrate();

      /* ---------- admin (admin key, not a log-in) ---------- */
      if (route.startsWith("admin/")) {
        if (!stats.isAdmin(req)) return json({ error: "That admin key didn't work." }, 401);
        if (route.startsWith("admin/exchange/")) return cexAnswer(() => exchange.admin(route.slice(15), method, body, Object.fromEntries(url.searchParams)));
        if (route === "admin/stats" && method === "GET") {
          const days = [7, 30, 90].includes(Number(url.searchParams.get("days"))) ? Number(url.searchParams.get("days")) : 30;
          const idx = await keys("myclip/");
          return json({ ...(await stats.report(days)), clips: { count: idx.length, bytes: idx.reduce((n, k) => n + (Number(k.split("_").pop()) || 0), 0) } });
        }
        // v62: someone forgot their passcode. Only the hash is kept, so it can't be read back; set a new one
        // (or a random 6-digit one) for Terry to pass on in private, and lift any wrong-passcode lock.
        // v84: every cave's cartoon comments, newest first (the latest 300).
        if (route === "admin/cartoon-comments" && method === "GET") {
          const ks = (await keys("ctc/")).sort((a, b) => (a.split("/")[3] < b.split("/")[3] ? 1 : -1)).slice(0, 300);
          const caves = {};
          const items = await Promise.all(ks.map(async (k) => {
            const [, cid, week] = k.split("/"), c = await getJSON(k);
            if (!(cid in caves)) caves[cid] = getJSON(`cave/${cid}`);
            return c && { ...c, cave: ((await caves[cid]) || {}).name || cid, week };
          }));
          return json({ items: items.filter(Boolean) });
        }
        if (route === "admin/reset-pin" && method === "POST") {
          const p = typeof body.pid === "string" && (await getPerson(body.pid));
          if (!p) return json({ error: "No one with that id." }, 404);
          const pin = body.pin == null || body.pin === "" ? String(randomInt(1000000)).padStart(6, "0") : body.pin;
          if (!validPin(pin)) return json({ error: "The passcode needs 4 to 32 characters." }, 400);
          const salt = randomBytes(16).toString("hex");
          await putPerson({ ...p, salt, hash: hashPin(pin, salt) });
          await store.delete(`lock/${nameKey(p.name)}`);
          await stats.log("pinreset", p.id);
          return json({ name: p.name, pin });
        }
        return json({ error: "Not found." }, 404);
      }

      /* ---------- signed out ---------- */
      if (route === "where" && method === "GET") return json({ region, dev });
      if (route === "vapid" && method === "GET") return json({ publicKey: (await vapidKeys()).publicKey });

      if (route === "signup" && method === "POST") {
        const name = cleanName(body.name);
        if (!name) return json({ error: "Enter your name." }, 400);
        if (!isInt(body.h, 0, 23) || !isInt(body.m, 0, 59)) return json({ error: "Pick your clock-out time." }, 400);
        if (!validPin(body.pin)) return json({ error: "Your passcode needs at least 4 characters." }, 400);
        const color = COLORS.includes(body.color) ? body.color : COLORS[randomInt(COLORS.length)];
        const id = "p-" + randomBytes(5).toString("hex");
        if (!(await claimKey(`uname/${nameKey(name)}`, id))) return json({ error: `The name ${name} is taken. Try adding a letter or number.` }, 409);
        const salt = randomBytes(16).toString("hex");
        const person = { id, name, h: body.h, m: body.m, color, monster: randomInt(MONSTER_COUNT), buzz: true, cave: null, at: now(), salt, hash: hashPin(body.pin, salt) };
        await putPerson(person);
        await stats.log("signup", id);
        const token = await newSession(id);
        return json({ token, ...(await state(person)) });
      }

      if (route === "login" && method === "POST") {
        const name = cleanName(body.name);
        if (!name || typeof body.pin !== "string") return json({ error: "Enter your name and passcode." }, 400);
        const lk = `lock/${nameKey(name)}`;
        const lock = await getJSON(lk, { fails: 0, until: 0 });
        if (lock.until > now()) return json({ error: "Too many wrong passcodes. Try again later.", retryInMs: lock.until - now() }, 429);
        const pid = await getJSON(`uname/${nameKey(name)}`);
        const p = pid && (await getPerson(pid));
        const ok = p && validPin(body.pin) && timingSafeEqual(Buffer.from(hashPin(body.pin, p.salt), "hex"), Buffer.from(p.hash, "hex"));
        if (!ok) {
          const fails = (lock.until && lock.until <= now() ? 0 : lock.fails) + 1;
          await store.setJSON(lk, fails >= LOCK_AFTER ? { fails: 0, until: now() + LOCK_MS } : { fails, until: 0 });
          const left = LOCK_AFTER - fails;
          return json({ error: !p ? `No one called ${name} has joined yet. Tap Join instead.` :
            left > 0 ? `Wrong passcode. ${left} ${left === 1 ? "try" : "tries"} left.` : "Too many wrong passcodes. Try again in 10 minutes." }, 401);
        }
        await store.delete(lk);
        await stats.log("login", p.id);
        const token = await newSession(p.id);
        return json({ token, ...(await state(p)) });
      }

      // Signed clip links: no log-in, cacheable for a year (a retake has a new time, so a new link).
      const sm = /^m\/(clip|thumb)\/([\w-]+)\/(\d{4}-\d{2}-\d{2})\/([\w.-]+)\/(\d{1,15})\/([\w-]{22})$/.exec(route);
      if (sm && method === "GET") {
        const [, kind, cid, day, slot, at, sig] = sm;
        const want = mediaSig(await mediaKey(), kind, cid, day, slot, at);
        if (!timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return json({ error: "That link doesn't work." }, 403);
        // the link is for one take: after a retake (same key, new time) the old link stops working
        const [r, meta] = await Promise.all([store.getWithMetadata(`${kind}/${cid}/${day}/${slot}`, { type: "arrayBuffer" }), getJSON(`clipmeta/${cid}/${day}/${slot}`)]);
        if (!r || !r.data || !meta || String(meta.at) !== at) return json({ error: "That clip is gone." }, 404);
        return new Response(r.data, { headers: {
          "content-type": (r.metadata && r.metadata.type) || (kind === "clip" ? "video/mp4" : "image/jpeg"),
          "cache-control": "public, max-age=31536000, immutable",
          "netlify-cdn-cache-control": "public, durable, max-age=31536000, immutable",
          "netlify-cache-tag": mediaTag(cid, day, slot),
        } });
      }

      /* ---------- signed in ---------- */
      const a = await auth(req);
      if (!a) return json({ error: "Please log in again." }, 401);
      let { me } = a;
      if (route.startsWith("exchange/")) return cexAnswer(() => exchange.handle(me, route.slice(9), method, body, Object.fromEntries(url.searchParams)));
      // After a change: mark the caves it touched as changed, then send the new state.
      const fresh = async (who, ...cids) => {
        await Promise.all([...new Set([who.cave, ...cids])].filter(Boolean).map(bump));
        return json(await state(who));
      };

      if (route === "state" && method === "GET") {
        // "Still the same?" costs one read. Cyclo watches who is online, which changes all the time, so it always reads.
        const have = url.searchParams.get("v");
        if (have && me.cave && POWERS[me.monster] !== "cyclo") {
          const t = now(), [cv, wver] = await Promise.all([getJSON(`ver/${me.cave}`), getJSON(`wv/${me.id}`)]);
          const v = `${verToken(cv, me.cave, sgDay(t), t)}.${wver || "0"}`;
          if (v === have) return json({ same: true, now: t, v });
        }
        return json(await state(me));
      }

      if (route === "ping" && method === "POST") {
        // v1.8: the usage counter is written after the answer goes out (on Netlify); tests still wait for it
        const bg = later(ctx, stats.ping(me.id, body.open === true));
        await Promise.all([touchStreak(me), settle(me)]);
        if (bg) await bg;
        return json({ ok: true });
      }

      /* ---------- Cave Calendar ---------- */
      if (route === "clip" && method === "POST") {
        if (!me.cave) return json({ error: "Join a cave first." }, 409);
        const t = now(), day = sgDay(t), ring = ringOf(me.cave, day, t);
        if (!ring) return json({ error: "Your cave's phones haven't rung yet today. Wait for the ring!" }, 409);
        let fd;
        try { fd = await req.formData(); } catch { return json({ error: "That upload didn't come through. Try again." }, 400); }
        const video = fd.get("video"), thumb = fd.get("thumb"), dur = Number(fd.get("dur"));
        if (!video || typeof video === "string" || !video.size) return json({ error: "No video came through. Try again." }, 400);
        const type = String(video.type || "").split(";")[0].toLowerCase();
        if (!CLIP_TYPES.includes(type)) return json({ error: "That isn't a video this app can keep." }, 400);
        if (video.size > CLIP_MAX_BYTES) return json({ error: "That clip is too big. Film it in the app so it stays small." }, 413);
        if (!(dur >= CLIP_MIN_S && dur <= CLIP_MAX_S)) return json({ error: "Clips are 2 to 4 seconds." }, 400);
        const hasThumb = thumb && typeof thumb !== "string" && thumb.size && thumb.size <= THUMB_MAX_BYTES && /^image\/(jpeg|webp|png)$/.test(thumb.type);
        const slot = slotKey(me.id, ring.r);
        await dropClip(me.cave, day, slot, me.id); // a retake replaces the earlier clip for this ring
        await store.set(`clip/${me.cave}/${day}/${slot}`, await video.arrayBuffer(), { metadata: { type } });
        if (hasThumb) await store.set(`thumb/${me.cave}/${day}/${slot}`, await thumb.arrayBuffer(), { metadata: { type: thumb.type } });
        await store.setJSON(`clipmeta/${me.cave}/${day}/${slot}`, {
          pid: me.id, r: ring.r, name: me.name, color: me.color, monster: me.monster, at: t, late: t > ring.until,
          dur: Math.round(dur * 10) / 10, type, size: video.size, thumb: !!hasThumb,
        });
        await store.setJSON(`myclip/${me.id}/${me.cave}/${day}/${slot}_${video.size}`, 0);
        if (await payOnce(me.id, day, `clip${ring.r}`)) await (t > ring.until ? credit(me.id, COINS.clipLate, "cliplate") : credit(me.id, COINS.clip, "clip"));
        // Put the new clip in the CDN now (after the reply), so the cave's first look at it is already fast.
        const links = await mediaLinks(me.cave, day, { slot, at: t, thumb: hasThumb });
        const origin = new URL(req.url).origin;
        await later(ctx, Promise.all([stats.log("clip", me.id, me.cave), ...Object.values(links).map((l) => warm(origin + l))]));
        return fresh(me);
      }
      const media = /^(clip|thumb)\/([\w-]+)\/(\d{4}-\d{2}-\d{2})\/([\w.-]+)$/.exec(route);
      if (media && method === "GET") {
        const [, kind, cid, day, slot] = media;
        if (cid !== me.cave) return json({ error: "That clip belongs to another cave." }, 403);
        const r = await store.getWithMetadata(`${kind}/${cid}/${day}/${slot}`, { type: "arrayBuffer" });
        if (!r || !r.data) return json({ error: "That clip is gone." }, 404);
        return new Response(r.data, { headers: {
          "content-type": (r.metadata && r.metadata.type) || (kind === "clip" ? "video/mp4" : "image/jpeg"),
          "cache-control": "private, max-age=31536000, immutable", // the app adds ?v=<posted at>, so a retake gets a new URL
        } });
      }
      if (route === "days" && method === "GET") {
        if (!me.cave) return json({ error: "Join a cave first." }, 409);
        const t = now(), today = sgDay(t);
        const month = /^\d{4}-\d{2}$/.test(url.searchParams.get("month") || "") ? url.searchParams.get("month") : today.slice(0, 7);
        const metas = await monthClips(me.cave, month, ctx);
        const pids = [...new Set(metas.map((c) => c.pid))];
        const live = Object.fromEntries((await Promise.all(pids.map(getPerson))).filter(Boolean).map((p) => [p.id, p]));
        const days = {};
        metas.forEach((c) => {
          const d = c.day, p = live[c.pid];
          (days[d] ||= { rings: ringTimes(me.cave, d).filter((at) => at <= t), clips: [] }).clips.push({
            pid: c.pid, slot: c.slot, r: c.r, name: p ? p.name : c.name, color: p ? p.color : c.color, monster: p ? p.monster : c.monster,
            at: c.at, late: c.late, dur: c.dur, thumb: c.thumb,
          });
        });
        await Promise.all(Object.entries(days).map(([d, info]) => Promise.all(info.clips.map(async (c) => Object.assign(c, await mediaLinks(me.cave, d, c))))));
        Object.values(days).forEach((d) => d.clips.sort((a, b) => a.r - b.r || a.at - b.at));
        return json({ month, today, days });
      }

      if (route === "geo" && method === "GET") {
        const q = String(url.searchParams.get("q") || "").trim().slice(0, 60);
        if (q.length < 2) return json({ results: [] });
        try { return json({ results: await geocode(fetchFn, q) }); }
        catch (e) { return json({ error: "Couldn't look up places right now. Try again in a moment." }, 502); }
      }

      if (route === "logout" && method === "POST") { cache.sessions.delete(a.token); await store.delete(`sessions/${a.token}`); return json({ ok: true }); }

      // Test site only: ring my cave's phones now.
      if (route === "dev/ring" && method === "POST" && dev) {
        const cave = me.cave && (await getJSON(`cave/${me.cave}`));
        if (!cave) return json({ error: "Join a cave first." }, 409);
        const t = now(), day = sgDay(t);
        return json({ sent: await ringCave(cave, day, ringOf(cave.id, day, t).r) });
      }

      // Test site only: 5,000 coins, to try the shop and the village.
      if (route === "dev/coins" && method === "POST" && dev) { await credit(me.id, 5000, "devgift"); return json({ ok: true }); }

      if (route === "me" && method === "POST") {
        switch (body.action) {
          case "time": {
            if (!isInt(body.h, 0, 23) || !isInt(body.m, 0, 59)) return json({ error: "Pick a valid clock-out time." }, 400);
            const hasStart = body.sh !== undefined || body.sm !== undefined;
            if (hasStart && (!isInt(body.sh, 0, 23) || !isInt(body.sm, 0, 59))) return json({ error: "Pick a valid start time." }, 400);
            if (hasStart && body.sh * 60 + body.sm >= body.h * 60 + body.m) return json({ error: "Your start time needs to be before your clock-out time." }, 400);
            me = { ...me, h: body.h, m: body.m, ...(hasStart ? { sh: body.sh, sm: body.sm } : {}) }; break;
          }
          case "lunch":
            if (body.off === true) { me = { ...me, lunch: null }; break; }
            if (!isInt(body.h, 0, 23) || !isInt(body.m, 0, 59) || !LUNCH_LENGTHS.includes(body.dur)) return json({ error: "Pick a lunch time and how long it is." }, 400);
            me = { ...me, lunch: { h: body.h, m: body.m, dur: body.dur } }; break;
          case "color":
            if (!COLORS.includes(body.color)) return json({ error: "Pick one of the colours." }, 400);
            me = { ...me, color: body.color }; break;
          case "fx":
            me = { ...me, fx: body.fx === true }; break;
          case "city": {
            if (body.clear) { me = { ...me, city: null }; break; }
            const name = cleanText(body.name, 60), lat = Number(body.lat), lon = Number(body.lon);
            if (!name || !(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180)) return json({ error: "Pick a place from the list." }, 400);
            me = { ...me, city: { name, lat, lon } }; break;
          }
          case "reroll": {
            const t = now();
            if (me.monsterChangedAt && monthOf(me.monsterChangedAt) === monthOf(t)) return json({ error: "You've already rerolled this month." }, 409);
            let next = randomInt(MONSTER_COUNT - 1);
            if (next >= me.monster) next += 1; // never the same monster again
            me = { ...me, monster: next, monsterChangedAt: t }; break;
          }
          case "buzz":
            me = { ...me, buzz: body.buzz === true }; break;
          case "region":
            if (!Object.hasOwn(REGIONS, body.region)) return json({ error: "Pick a holiday list." }, 400);
            me = { ...me, region: body.region }; break;
          case "dayoff": { // today only
            const day = sgDay(now());
            if (body.on === true) { await store.setJSON(`dayoff/${day}/${me.id}`, { at: now() }); await store.setJSON(`leave/${me.id}/${day}`, 0); }
            else { await store.delete(`dayoff/${day}/${me.id}`); await store.delete(`leave/${me.id}/${day}`); }
            return fresh(me);
          }
          case "pin": {
            if (!validPin(body.pin)) return json({ error: "Your passcode needs at least 4 characters." }, 400);
            const salt = randomBytes(16).toString("hex");
            me = { ...me, salt, hash: hashPin(body.pin, salt) }; break;
          }
          case "delete":
            cache.sessions.delete(a.token);
            await bump(await leaveCave(me));
            await dropPersonClips(me.id);
            await stats.forget(me.id);
            await store.delete(`lvl/${me.id}`);
            await Promise.all([...(await keys(`led/${me.id}/`)), ...(await keys(`paid/${me.id}/`)), ...(await keys(`work/${me.id}/`)), ...(await keys(`bag/${me.id}/`)), `coinbase/${me.id}`, `wv/${me.id}`, `cast/${me.id}`,
              ...(await keys(`hbroken/${me.id}/`)), ...(await keys(`inv/${me.id}/`)), ...(await keys(`raid/${me.id}/`)), `house/${me.id}`, `wplot/${me.id}`, `wwind/${me.id}`, ...(await keys(`wshot/${me.id}/`))].map((k) => store.delete(k)));
            await Promise.all((await keys(`leave/${me.id}/`)).flatMap((k) => [store.delete(k), store.delete(`dayoff/${k.split("/")[2]}/${me.id}`)]));
            await Promise.all((await keys(`al/${me.id}/`)).map((k) => store.delete(k)));
            const ownsName = (await getJSON(`uname/${nameKey(me.name)}`)) === me.id;
            await Promise.all([`person/${me.id}`, ...(ownsName ? [`uname/${nameKey(me.name)}`] : []), `subs/${me.id}`, `sessions/${a.token}`].map((k) => store.delete(k)));
            return json({ ok: true });
          default:
            return json({ error: "Unknown action." }, 400);
        }
        await putPerson(me);
        return fresh(me);
      }

      if (route === "cave" && method === "POST") {
        const cave = me.cave ? await getJSON(`cave/${me.cave}`) : null;
        const isOwner = cave && cave.owner === me.id;
        switch (body.action) {
          case "create": {
            if (me.cave) return json({ error: "Leave your current cave first." }, 409);
            const name = cleanName(body.name) || `${me.name}'s Cave`;
            const cid = "c-" + randomBytes(5).toString("hex");
            const code = await claimCode(cid);
            await store.setJSON(`cave/${cid}`, { id: cid, name, owner: me.id, code, at: now() });
            const err = await joinCave(me, cid);
            if (err) return json({ error: err.error }, err.status);
            await stats.log("cave", me.id, cid, "create");
            me = { ...me, cave: cid };
            return fresh(me);
          }
          case "peek": {
            const code = String(body.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
            const cid = code && (await getJSON(`code/${code}`));
            const target = cid && (await getJSON(`cave/${cid}`));
            if (!target) return json({ error: "That invite code doesn't match any cave." }, 404);
            return json({ id: target.id, name: target.name, members: (await keys(`member/${cid}/`)).length, same: target.id === me.cave });
          }
          case "join": {
            const code = String(body.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
            const cid = code && (await getJSON(`code/${code}`));
            const target = cid && (await getJSON(`cave/${cid}`));
            if (!target) return json({ error: "That invite code doesn't match any cave." }, 404);
            if (me.cave === cid) return fresh(me);
            if (me.cave && body.switch !== true) return json({ error: "You're already in a cave.", needsSwitch: true, from: cave?.name }, 409);
            let was = null;
            if (me.cave) { await stats.log("cave", me.id, me.cave, "leave"); was = await leaveCave(me); me = await getPerson(me.id); }
            const err = await joinCave(me, cid);
            if (err) { await bump(was); return json({ error: err.error }, err.status); }
            await stats.log("cave", me.id, cid, "join");
            me = { ...me, cave: cid };
            return fresh(me, was);
          }
          case "leave": {
            if (!me.cave) return json(await state(me));
            await stats.log("cave", me.id, me.cave, "leave");
            const left = await leaveCave(me);
            me = { ...me, cave: null };
            return fresh(me, left);
          }
          case "rename": {
            if (!isOwner) return json({ error: "Only the cave owner can rename it." }, 403);
            const name = cleanName(body.name);
            if (!name) return json({ error: "Give the cave a name." }, 400);
            await store.setJSON(`cave/${cave.id}`, { ...cave, name });
            return fresh(me);
          }
          case "newcode": {
            if (!isOwner) return json({ error: "Only the cave owner can change the invite code." }, 403);
            const code = await claimCode(cave.id);
            await store.setJSON(`cave/${cave.id}`, { ...cave, code });
            await store.delete(`code/${cave.code}`);
            return fresh(me);
          }
          case "kick": {
            if (!isOwner) return json({ error: "Only the cave owner can remove people." }, 403);
            const pid = String(body.pid || "");
            if (pid === me.id) return json({ error: "Use Leave cave to leave." }, 400);
            const target = await getPerson(pid);
            if (!target || target.cave !== cave.id) return json({ error: "They're not in this cave." }, 404);
            await stats.log("cave", target.id, cave.id, "kick");
            await leaveCave(target);
            return fresh(me);
          }
          default:
            return json({ error: "Unknown action." }, 400);
        }
      }

      if (route === "ot" && method === "POST") {
        const on = body.on === true;
        const end = body.end == null ? null : body.end;
        if (end !== null && !isInt(end, 0, 86399)) return json({ error: "Bad clock-out time." }, 400);
        const key = `ot/${sgDay(now())}/${me.id}`;
        if (on) await store.setJSON(key, { on: true, end }); else await store.delete(key);
        return fresh(me);
      }

      if (route === "subscribe" && method === "POST") {
        const sub = body.subscription;
        if (!sub || typeof sub.endpoint !== "string" || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth)
          return json({ error: "That isn't a valid push subscription." }, 400);
        const clean = { endpoint: sub.endpoint, expirationTime: sub.expirationTime ?? null, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) } };
        const key = `subs/${me.id}`;
        const had = await getJSON(key, []);
        // Already mine and unchanged (the app re-sends it now and then): nothing to do, nobody else's list to check.
        if (had.some((s) => s.endpoint === clean.endpoint && s.keys?.p256dh === clean.keys.p256dh && s.keys?.auth === clean.keys.auth)) return json({ ok: true });
        await dropEndpointEverywhere(clean.endpoint, key); // one phone belongs to one person
        const mine = had.filter((s) => s.endpoint !== clean.endpoint);
        mine.push(clean);
        await store.setJSON(key, mine.slice(-MAX_SUBS_PER_PERSON));
        await bump(me.cave); // the cave sees who can be zapped
        return json({ ok: true });
      }

      if (route === "unsubscribe" && method === "POST") {
        await dropEndpointEverywhere(String(body.endpoint || ""), null);
        await bump(me.cave);
        return json({ ok: true });
      }

      if (route === "zap" && method === "POST") {
        const toId = /^[\w-]{1,40}$/.test(String(body.to || "")) ? body.to : null; // ids from v8 have other shapes; just no slashes
        const t = now();
        const zk = `zap/${me.id}/${toId}`;
        if (!toId) return json({ error: "You can only zap people in your cave." }, 404);
        // v49: everything the zap needs is read in one go (who, cooldown, welcome, safe, coins, phones), saved in one go,
        // and the answer goes back before the buzz is sent, so the coins taken show at once.
        const wk = `paid/${toId}/welcome`;
        const [to, last, welcomed, safe, vw, subs, tlv] = await Promise.all([getPerson(toId), getJSON(zk),
          cache.welcomed?.has(toId) || exists(wk), hasAtHome(me.cave, toId, "safe"), wallet(toId), getJSON(`subs/${toId}`, []), getJSON(`lvl/${toId}`)]);
        if (!to || !me.cave || to.cave !== me.cave) return json({ error: "You can only zap people in your cave." }, 404);
        if (to.id === me.id) return json({ error: "You can't zap yourself." }, 400);
        if (last && t - last.at < ZAP_COOLDOWN_MS) return json({ error: "Cooling down.", retryInMs: ZAP_COOLDOWN_MS - (t - last.at) }, 429);
        const buzz = to.buzz !== false;
        // Someone who hasn't opened the app since coins came gets their 100 welcome coins first (v48).
        // (Already checked in the read above, so it's written with the rest instead of claimed in two more trips.)
        const coins = vw.coins + (welcomed ? 0 : COINS.welcome);
        (cache.welcomed ||= new Set()).add(to.id);
        // Every zap takes 1-10% of their monster coins (v48: no daily limit; a safe at home keeps half out of reach).
        const loot = Math.floor(Math.max(0, coins) * (safe ? COINS.safeKeeps : 1));
        let took = Math.floor(loot * (COINS.zapMinPct + randomInt(COINS.zapMaxPct - COINS.zapMinPct + 1)) / 100);
        // Fluff's Cloud Shield (v50): Lv1 keeps 20% of the grab back, Lv2 40%, Lv3 also blocks the first grab of each day.
        let shield = 0;
        const flv = to.monster === M.fluff ? levelInfo(tlv).level : 0;
        if (flv >= 1 && took > 0) {
          if (flv >= 3 && (await payOnce(to.id, sgDay(t), "shield"))) { shield = took; took = 0; }
          else { const keep = Math.ceil(took * COINS.shield[Math.min(flv, 2)]); shield = keep; took -= keep; }
        }
        await Promise.all([store.setJSON(zk, { at: t }),
          ...(welcomed ? [] : [store.setJSON(wk, 0), credit(to.id, COINS.welcome, "welcome")]),
          ...(took > 0 ? [credit(to.id, -took, `zapby.${me.id}`), credit(me.id, took, `zap.${to.id}`)] : [])]);
        const buzzOut = sendPush(to.id, {
          title: `⚡ Zap from ${me.name}!`,
          body: (cleanText(body.message, 140) || `${me.name} zapped you.`) + (took ? ` They took ${took} of your monster coins!` : "")
            + (shield ? (took ? ` Your cloud shield saved ${shield}.` : " Your cloud shield blocked the grab!") : ""),
          tag: `zap-${me.id}`, url: "/", buzz, from: me.name,
        }).then((sent) => stats.log("zap", me.id, to.id, sent < 1 ? "n" : buzz ? "b" : "q"));
        const bg = later(ctx, buzzOut);
        if (bg) await bg; // no background on this server (tests, local): finish first
        return json({ ok: true, sent: subs.length, at: t, buzz, took, ...(shield ? { shield } : {}) });
      }

      /* ---------- monster powers ---------- */
      if ((route === "cheer" || route === "note" || route === "roar") && method === "POST") {
        if (!me.cave) return json({ error: "Join a cave first." }, 409);
        const t = now(), day = sgDay(t);
        const level = levelInfo(await getJSON(`lvl/${me.id}`)).level;
        const power = POWERS[me.monster];
        const need = { cheer: "mush", note: "tako", roar: "dino" }[route];
        const takingNoteDown = route === "note" && body.action === "remove"; // writer or cave owner, any monster
        if (!takingNoteDown) {
          if (power !== need) return json({ error: "Your monster doesn't have that power." }, 403);
          if (level < 1) return json({ error: "Open the app 3 workdays in a row to unlock your power." }, 403);
        }

        if (route === "cheer") {
          const to = await getPerson(String(body.to || ""));
          if (!to || to.cave !== me.cave) return json({ error: "You can only cheer people in your cave." }, 404);
          if (to.id === me.id) return json({ error: "Cheer a friend, not yourself." }, 400);
          const used = (await cheersToday(day)).filter((c) => c.from === me.id).length;
          if (used >= CHEERS_PER_DAY[level]) return json({ error: "No cheers left today. More tomorrow!" }, 429);
          await store.setJSON(`cheer/${day}/${to.id}/${String(t).padStart(13, "0")}_${me.id}_${level}`, { from: me.id, at: t, lv: level });
          return fresh(me);
        }

        if (route === "note") {
          const cave = await getJSON(`cave/${me.cave}`);
          if (body.action === "remove") {
            const id = String(body.id || "");
            const k = `note/${me.cave}/${id}`;
            const n = /^[0-9]{13}-[0-9a-f]{6}$/.test(id) ? await getJSON(k) : null;
            if (!n) return json({ error: "That note is already gone." }, 404);
            if (n.pid !== me.id && cave?.owner !== me.id) return json({ error: "Only the writer or the cave owner can take a note down." }, 403);
            await store.delete(k);
            return fresh(me);
          }
          const text = cleanText(body.text, 80).replace(/\n+/g, " ");
          if (!text) return json({ error: "Write something on the note first." }, 400);
          const mine = (await liveNotes(me.cave, t)).filter((n) => n.pid === me.id);
          if (mine.length >= NOTES_AT_ONCE[level]) return json({ error: `You can have ${NOTES_AT_ONCE[level]} ${NOTES_AT_ONCE[level] === 1 ? "note" : "notes"} up at once. Take one down first.` }, 429);
          const pinned = body.pin === true;
          if (pinned && (level < 3 || mine.some((n) => n.pinned))) return json({ error: "Pinning unlocks at Lv3, one pinned note at a time." }, 403);
          const id = `${String(t).padStart(13, "0")}-${randomBytes(3).toString("hex")}`;
          const expires = pinned ? t + 7 * 864e5 : dayStartMs(addDays(day, 1));
          await store.setJSON(`note/${me.cave}/${id}`, { id, pid: me.id, text, at: t, pinned, expires });
          return fresh(me);
        }

        if (route === "roar") {
          const rk = `roar/${day}/${me.id}`;
          if (await exists(rk)) return json({ error: "You've already roared today." }, 409);
          const o = await getJSON(`ot/${day}/${me.id}`);
          const offSec = me.h * 3600 + me.m * 60;
          if (isWorkday(day, await offFn(me))) {
            if (o && o.on && o.end == null && sgSeconds(t) >= offSec) return json({ error: "Clock out first, then roar." }, 409);
            if (sgSeconds(t) < offSec && !(o && o.on && o.end != null)) return json({ error: `You can roar once you're off at ${fmt12(me.h, me.m)}.` }, 409);
          }
          const text = (level >= 2 && cleanText(body.text, 60).replace(/\n+/g, " ")) || "I'm out!";
          await store.setJSON(rk, { pid: me.id, text, at: t, sound: level >= 3 });
          const mates = (await caveMembers(me.cave)).filter((p) => p.id !== me.id && p.fx !== false);
          await Promise.all(mates.map((p) => sendPush(p.id, {
            title: `${me.name} roars!`, body: text, tag: `roar-${me.id}`, url: "/", buzz: p.buzz !== false, kind: "roar",
          })));
          return fresh(me);
        }
      }

      if (route === "chat/read" && method === "POST") {
        if (!me.cave) return json({ ok: true });
        const at = Math.min(Number(body.at) || 0, now());
        const k = `read/${me.cave}/${me.id}`;
        const prev = await getJSON(k);
        if (at > (prev?.at || 0)) await store.setJSON(k, { at });
        return json({ ok: true });
      }

      /* ---------- fishing (v45) ---------- */
      // Cast: decides what's on the line (as many casts as you like; a new cast replaces a line left in the water).
      // The phone then plays the reeling game.
      /* ---------- the village (v50) ---------- */
      // v78: the cave's rank boards. All-time: coins, streak, village giving; this week (from Monday): fish, overtime,
      // zaps, chat, vlogs; legendary fish over the 90 days the log keeps. Worked out at most once a minute per cave.
      if (route === "ranks" && method === "GET") {
        if (!me.cave) return json({ error: "Join a cave first." }, 409);
        const cid = me.cave, t = now(), mine = await activeBonus(me.id);
        cache.ranks ||= new Map();
        const hit = cache.ranks.get(cid);
        if (hit && t - hit.at < 60e3) return json({ ...hit.v, me: mine });
        const today = sgDay(t), back = (weekdayOf(today) + 6) % 7, monday = addDays(today, -back);
        const weekStart = t - back * 864e5 - sgSeconds(t) * 1000;
        const days = []; for (let d = monday; d <= today; d = addDays(d, 1)) days.push(d);
        const ms = await caveMembers(cid);
        const [wallets, lvls, dons, fish, legend, zaps, msgs, clips, ots] = await Promise.all([
          Promise.all(ms.map((p) => wallet(p.id))), Promise.all(ms.map((p) => getJSON(`lvl/${p.id}`))), keys(`don/${cid}/`),
          evSince("fish", weekStart), evSince("fish", t - 90 * 864e5), evSince("zap", weekStart), evSince("msg", weekStart), evSince("clip", weekStart),
          Promise.all(days.flatMap((d) => ms.map((p) => getJSON(`ot/${d}/${p.id}`).then((o) => [d, p, o]))))]);
        const count = (list, pid) => list.filter((e) => e[1] === pid).length;
        const otMin = {};
        for (const [d, p, o] of ots) {
          if (!o || !o.on) continue;
          const off = p.h * 3600 + p.m * 60, end = o.end != null ? o.end : d === today ? sgSeconds(t) : off;
          otMin[p.id] = (otMin[p.id] || 0) + Math.max(0, Math.round((end - off) / 60));
        }
        const given = {};
        for (const k of dons) { const seg = k.split("/"); given[seg[5]] = (given[seg[5]] || 0) + (Number(seg[6]) || 0); }
        const biggest = {};
        for (const e of fish) { const s = Number(e[4]) || 0; if (!biggest[e[1]] || s > biggest[e[1]].v) biggest[e[1]] = { v: s, note: (FISH[e[3]] && FISH[e[3]].name) || e[3] }; }
        const board = (id, title, unit, period, val) => ({ id, title, unit, period,
          rows: ms.map((p, i) => { const x = val(p, i), o = typeof x === "object" ? x : { v: x };
            return { pid: p.id, name: p.name, color: p.color, monster: p.monster, v: o.v || 0, ...(o.note ? { note: o.note } : {}) }; })
            .filter((r) => r.v > 0).sort((a, b) => b.v - a.v) });
        const v = { at: t, boards: [
          board("coins", "Richest", "coins", "all", (p, i) => wallets[i].coins),
          board("streak", "Longest streak", "workdays in a row", "all", (p, i) => (lvls[i] && lvls[i].streak) || 0),
          board("give", "Village builder", "coins given", "all", (p) => given[p.id] || 0),
          board("fish", "Most fish", "fish", "week", (p) => count(fish, p.id)),
          board("bigfish", "Biggest catch", "cm", "week", (p) => biggest[p.id] || 0),
          board("legend", "Legendary fish", "legendary", "90d", (p) => legend.filter((e) => e[1] === p.id && FISHING.legend.includes(e[3])).length),
          board("ot", "Most overtime", "minutes", "week", (p) => otMin[p.id] || 0),
          board("zaps", "Most zaps", "zaps sent", "week", (p) => count(zaps, p.id)),
          board("chat", "Chattiest", "messages", "week", (p) => count(msgs, p.id)),
          board("vlog", "Most vlogs", "clips", "week", (p) => count(clips, p.id)),
        ] };
        cache.ranks.set(cid, { at: t, v });
        return json({ ...v, me: mine });
      }
      if (route === "village" && method === "GET") {
        if (!me.cave) return json({ error: "Join a cave first." }, 409);
        return json({ village: await villageOf(me.cave), now: now() });
      }
      if (route === "village/donate" && method === "POST") {
        if (!me.cave) return json({ error: "Join a cave first." }, 409);
        const cid = me.cave, kind = String(body.kind || ""), t = now();
        if (!BUILDINGS[kind]) return json({ error: "There's no such building." }, 400);
        const amount = Math.floor(Number(body.amount));
        if (!(amount >= 1)) return json({ error: "Give at least 1 coin." }, 400);
        const [v, w] = await Promise.all([villageOf(cid), wallet(me.id)]);
        const b = v[kind], left = b.price - b.raised;
        if (b.openAt || left <= 0) return json({ error: "That's already paid for.", village: v, now: t }, 409);
        const give = Math.min(amount, left);
        if (w.coins < give) return json({ error: `You have ${Math.max(0, w.coins)} coins.`, village: v, now: t }, 402);
        const id = `${String(t).padStart(13, "0")}-${randomBytes(3).toString("hex")}`;
        await Promise.all([store.setJSON(`don/${cid}/${kind}/${id}/${me.id}/${give}`, 0), credit(me.id, -give, `build.${kind}`)]);
        b.raised += give;
        const d = b.donors.find((x) => x.pid === me.id);
        if (d) d.amt += give; else b.donors.push({ pid: me.id, amt: give });
        b.donors.sort((x, y) => y.amt - x.amt);
        if (b.raised >= b.price && (await claimKey(`builtlock/${cid}/${kind}`, 0))) {
          b.openAt = t + BUILD_MS; // open right away (v85)
          await Promise.all([store.setJSON(`built/${cid}/${kind}/${b.openAt}`, 0), bump(cid)]);
        }
        return json({ village: v, gave: give, now: t });
      }

      /* ---------- Cave World (v1.5): everyone's plot in the 3D world ---------- */
      if (route === "world" || route.startsWith("world/")) {
        if (!me.cave) return json({ error: "Join a cave first." }, 409);
        const cid = me.cave;
        if (route === "world" && method === "GET") { // v1.9: the reads run together (they ran one after another, ~0.55 s)
          const seen = url.searchParams.get("rv"), t = now(), mp = caveMembers(cid);
          const [wrec, members, onl, wind0, shotKeys, healed] = await Promise.all([getJSON(`wrev/${cid}`), mp, getJSON(`wonline/${cid}`, {}),
            getJSON(`wwind/${me.id}`), keys(`wshot/${me.id}/${sgDay(t)}/`), mp.then((m) => healDue(cid, m, t))]);
          if (!onl[me.id] || t - onl[me.id] > 10000) await later(ctx, store.setJSON(`wonline/${cid}`, { ...onl, [me.id]: t })); // shortcut: two people writing at once can drop one; it heals on the next ask
          let wind = wind0;
          if (!wind) { wind = newWind(); await store.setJSON(`wwind/${me.id}`, wind); }
          const extra = { wind, online: members.filter((p) => p.id === me.id || t - (onl[p.id] || 0) < WORLD.onlineMs).map((p) => p.id),
            shotsLeft: Math.max(0, WORLD.shotsPerDay - shotKeys.length) };
          const wr2 = (healed ? (await getJSON(`wrev/${cid}`))?.rv : wrec?.rv) || "0"; // healing bumps wrev, so read it again then
          if (seen && seen === wr2) return json({ same: true, rv: wr2, ...extra });
          const plots = await Promise.all(members.map(async (p) => {
            const w = await getJSON(`wplot/${p.id}`);
            return w ? { pid: p.id, cells: w.cells, at: w.at } : null;
          }));
          return json({ rv: wr2, plots: plots.filter(Boolean), ...extra });
        }
        if (route === "world/shoot" && method === "POST") { // v1.6: the server flies the shell and decides what breaks
          const yaw = Number(body.yaw), elev = Number(body.elev), power = Number(body.power), weapon = body.weapon === undefined ? "shell" : body.weapon; // v1.14: a game opened before then sends no weapon
          if (!Number.isFinite(yaw) || !(elev >= 5 && elev <= 80) || !(power >= 0 && power <= 1) || typeof weapon !== "string" || !Object.hasOwn(WORLD.weapons, weapon)) return json({ error: "That shot doesn't make sense." }, 400);
          const caps = (Array.isArray(body.steps) ? body.steps : [body.step]).slice(0, WORLD.spread.length);
          const t = now(), day = sgDay(t), members = (await caveMembers(cid)).slice(0, WORLD.slots.length), from = members.findIndex((p) => p.id === me.id);
          if (from < 0) return json({ error: "You don't have a plot yet." }, 409);
          await healDue(cid, members, t);
          const [wind, shots, recs] = await Promise.all([getJSON(`wwind/${me.id}`, { x: 0, z: 0 }), keys(`wshot/${me.id}/${day}/`), Promise.all(members.map((p) => getJSON(`wplot/${p.id}`)))]);
          const plots = recs.map((w, i) => w ? { origin: plotOrigin(i), list: w.cells, cells: new Set(w.cells.map(([x, y, z]) => `${x},${y},${z}`)) } : null);
          const next = newWind();
          await store.setJSON(`wwind/${me.id}`, next);
          const limited = shots.length >= WORLD.shotsPerDay, broke = plots.map(() => []);
          const bursts = flyShell(plots, from, { yaw, elev, power, weapon }, wind, caps, (at, r) => {
            if (!limited) plots.forEach((pl, i) => { if (pl && i !== from) broke[i].push(...blastPlot(pl, at, weapon, r)); }); // your own shells don't break your own house
          });
          const hits = broke.map((removed, i) => ({ i, removed })).filter((h) => h.removed.length);
          if (hits.length) {
            const id = `${String(t).padStart(13, "0")}-${randomBytes(3).toString("hex")}`;
            await Promise.all([store.setJSON(`wrev/${cid}`, { rv: rv() }), store.setJSON(`wshot/${me.id}/${day}/${id}`, 0),
              ...hits.flatMap(({ i, removed }) => [store.setJSON(`wplot/${members[i].id}`, { cells: plots[i].list, at: t }),
                store.setJSON(`wheal/${cid}/${members[i].id}/${id}`, { cells: removed })])]);
            const pushes = Promise.all(hits.map(async ({ i, removed }) => {
              const to = members[i], last = await getJSON(`wpush/${to.id}/${me.id}`);
              if (last && t - last.at < 3600 * 1000) return;
              await store.setJSON(`wpush/${to.id}/${me.id}`, { at: t });
              await sendPush(to.id, { title: `💥 ${me.name} hit your house!`, body: `${removed.length} blocks knocked off. They grow back in 2 hours.`, tag: `world-${me.id}`, url: "/" });
            }));
            const bg = later(ctx, pushes);
            if (bg) await bg;
          }
          return json({ step: bursts.length ? bursts[0].step : null, at: bursts.length ? bursts[0].at : null, limited, wind: next,
            shotsLeft: Math.max(0, WORLD.shotsPerDay - shots.length - (hits.length ? 1 : 0)),
            hits: hits.map(({ i, removed }) => ({ pid: members[i].id, name: members[i].name, blocks: removed.length })) });
        }
        if (route === "world/plot" && method === "POST") { // save my whole plot (free while it's a first look)
          const cells = cleanPlot(body.cells);
          if (!cells) return json({ error: `That doesn't fit your plot: ${WORLD.plot}x${WORLD.plot}, ${WORLD.maxH} high, known pieces only.` }, 400);
          const t = now();
          await Promise.all([store.setJSON(`wplot/${me.id}`, { cells, at: t }), store.setJSON(`wrev/${cid}`, { rv: rv() })]);
          return json({ ok: true, at: t });
        }
        return json({ error: "Not found" }, 404);
      }

      /* ---------- Siege (v90): build a house, raid cave-mates' houses ---------- */
      if (route === "siege" || route.startsWith("siege/")) {
        if (!me.cave) return json({ error: "Join a cave first." }, 409);
        const cid = me.cave, t = now(), day = sgDay(t);
        if (route === "siege" && method === "GET") {
          await siegeStart(me.id);
          const mates = (await caveMembers(cid)).filter((p) => p.id !== me.id);
          const [house, inv, raidKs, w, targets] = await Promise.all([houseOf(me.id), invOf(me.id), keys(`raid/${me.id}/`), wallet(me.id),
            Promise.all(mates.map(async (p) => {
              const [h, done, today] = await Promise.all([houseOf(p.id), exists(`siegeday/${p.id}/${day}/${me.id}`), keys(`siegeday/${p.id}/${day}/`)]);
              return { ...publicPerson(p), house: !!h, pieces: h ? h.pieces.filter((b) => b.s !== "r").length : 0, raidedByMe: done, raidsToday: today.length };
            }))]);
          const raids = (await Promise.all(raidKs.sort().slice(-10).reverse().map(async (k) => {
            const r = await getJSON(k); if (!r) return null;
            const { scene, shots, ...rest } = r; return { ...rest, id: k.split("/")[2], replay: !!(scene && scene.to && scene.to.pieces) }; // the list is light; a replay is fetched on its own
          }))).filter(Boolean);
          return json({ cfg: SIEGE, house, inv, raids, coins: w.coins, targets });
        }
        if (route === "siege/house" && method === "GET") { // a cave-mate's house, to raid
          const pid = String(url.searchParams.get("pid") || ""), p = /^[\w-]{1,40}$/.test(pid) && (await getPerson(pid));
          if (!p || p.cave !== cid) return json({ error: "They're not in your cave." }, 404);
          return json({ house: await houseOf(p.id), owner: publicPerson(p) });
        }
        if (route === "siege/replay" && method === "GET") { // one raid on my house, with everything needed to play it again
          const id = String(url.searchParams.get("id") || "");
          const r = /^[0-9]{13}-[0-9a-f]{6}$/.test(id) && (await getJSON(`raid/${me.id}/${id}`));
          if (!r || !r.scene || !r.scene.to.pieces) return json({ error: "That raid can't be replayed." }, 404);
          return json({ raid: { ...r, id } });
        }
        if (method !== "POST") return json({ error: "Not found" }, 404);
        if (route === "siege/house") { // save (build, change or repair) my house
          const h = cleanHouse(body);
          if (!h) return json({ error: `That house doesn't fit: keep every piece and the monster on your plot, at most ${SIEGE.maxBlocks} pieces.` }, 400);
          const [old, inv] = await Promise.all([houseOf(me.id), invOf(me.id)]);
          const notOwned = h.pieces.find((b) => b.m === "weapon" && !inv[b.s]);
          if (notOwned) return json({ error: `You don't have a ${notOwned.s} yet.` }, 400);
          const oldRubble = new Set(old ? old.pieces.filter((b) => b.s === "r").map((b) => b.id) : []);
          if (h.pieces.some((b) => b.s === "r" && !oldRubble.has(b.id))) return json({ error: "Rubble can only be cleared away." }, 400);
          const had = old ? old.pieces.reduce((n, b) => n + buildCost(b), 0) : 0;
          const cost = Math.max(0, h.pieces.reduce((n, b) => n + buildCost(b), 0) - had), w = await wallet(me.id);
          if (w.coins < cost) return json({ error: `That costs ${cost} coins. You have ${Math.max(0, w.coins)}.` }, 402);
          await store.setJSON(`house/${me.id}`, { ...h, at: t });
          if (cost) await credit(me.id, -cost, "siege.build");
          return json({ house: { ...h, at: t, broken: [] }, cost, coins: w.coins - cost });
        }
        if (route === "siege/buy") {
          const item = String(body.item || ""), isWeapon = item in SIEGE.weapons, n = isWeapon ? 1 : Math.floor(Number(body.n) || 0);
          if (!isWeapon && !(item in SIEGE.ammo)) return json({ error: "There's no such thing in the shop." }, 400);
          if (!isWeapon && !(n >= 1 && n <= 50)) return json({ error: "Buy 1 to 50 at a time." }, 400);
          const [inv, w] = await Promise.all([invOf(me.id), wallet(me.id)]);
          if (isWeapon && inv[item]) return json({ error: "You already have that." }, 409);
          const cost = isWeapon ? SIEGE.weapons[item].price : SIEGE.ammo[item] * n;
          if (w.coins < cost) return json({ error: `That costs ${cost} coins. You have ${Math.max(0, w.coins)}.` }, 402);
          await Promise.all([addInv(me.id, item, n), credit(me.id, -cost, `siege.${item}`)]);
          inv[item] = (inv[item] || 0) + n;
          return json({ inv, coins: w.coins - cost });
        }
        if (route === "siege/raid") {
          const to = String(body.to || ""), owner = /^[\w-]{1,40}$/.test(to) && to !== me.id && (await getPerson(to));
          if (!owner || owner.cave !== cid) return json({ error: "You can only raid cave-mates' houses." }, 404);
          const shots = Array.isArray(body.shots) ? body.shots.slice(0, SIEGE.shots + 1) : [];
          if (!shots.length || shots.length > SIEGE.shots) return json({ error: `Fire 1 to ${SIEGE.shots} shots.` }, 400);
          const [house, inv, today, mine] = await Promise.all([houseOf(to), invOf(me.id), keys(`siegeday/${to}/${day}/`), houseOf(me.id)]);
          if (!house) return json({ error: `${owner.name} hasn't built a house yet.` }, 409);
          // every shot: a weapon you own (the fan and the magnet once a raid, no ammo); the rest fire one ammo each (ZUPPER ZAP needs no weapon)
          const need = {}, once = new Set(), clip = [];
          for (const sh of shots) {
            const w = String(sh && sh.w || "sling"), ammo = sh && sh.ammo != null ? String(sh.ammo) : null;
            if (!(w in SIEGE.weapons) || !inv[w]) return json({ error: "You don't have that weapon." }, 400);
            if (SIEGE.weapons[w].once) { if (once.has(w)) return json({ error: `The ${w} works once a raid.` }, 400); once.add(w); }
            else { if (!(ammo in SIEGE.ammo)) return json({ error: "Unknown ammo." }, 400); need[ammo] = (need[ammo] || 0) + 1; }
            const n = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 0));
            clip.push({ w, ...(SIEGE.weapons[w].once ? {} : { ammo }), a: n(sh.a, -7, 7), p: n(sh.p, 0, 1), s: Math.floor(n(sh.s, 0, 1e6)),
              ...(sh.k != null ? { k: Math.floor(n(sh.k, 0, 1e6)) } : {}), ...(sh.x != null ? { x: n(sh.x, 0, 1600) } : {}) });
          }
          for (const [a, n] of Object.entries(need)) if ((inv[a] || 0) < n) return json({ error: `Not enough ${a}. Buy more in the shop.` }, 402);
          if (today.length >= SIEGE.raidsPerDay) return json({ error: `${owner.name}'s house has been raided ${SIEGE.raidsPerDay} times today. Try tomorrow.` }, 409);
          if (!(await claimKey(`siegeday/${to}/${day}/${me.id}`, t))) return json({ error: `You've already raided ${owner.name} today.` }, 409);
          // shortcut: the phone reports what fell and where everything ended up (the physics runs there); the server keeps it
          // to pieces that exist, on the plot, and caps the loot. Fine among friends; a server-side re-run would be the upgrade.
          const before = new Map(house.pieces.map((b) => [b.id, b])), worthOf = (ids) => ids.reduce((n, id) => n + blockCost(before.get(id)), 0);
          const ids = (v) => [...new Set((Array.isArray(v) ? v : []).map(String))].filter((id) => before.has(id) && before.get(id).s !== "r");
          const broken = ids(body.broken), down = [...new Set([...ids(body.down), ...broken])];
          const hit = body.hit === true, ow = await wallet(to);
          const loot = Math.max(0, Math.min(worthOf(down) * SIEGE.lootPerCoin + (hit ? SIEGE.lootHit : 0), Math.floor(Math.max(0, ow.coins) * SIEGE.lootPct / 100)));
          // the house as it fell: pieces where they ended up, broken ones as two chunks of rubble on the ground below them
          const P = SIEGE.plot, end = new Map((Array.isArray(body.end) ? body.end : []).map((e) => [String(e && e.id), e]));
          const gone = new Set(broken), pieces = [];
          for (const b of house.pieces) {
            if (gone.has(b.id)) {
              if (b.m === "weapon") continue; // a broken weapon just drops off; its owner can put it back
              for (let i = 0; i < 2; i++) pieces.push({ id: "r" + randomBytes(3).toString("hex"), m: b.m, s: "r", x: Math.min(P.w, Math.max(0, b.x + (i ? 14 : -14))), y: 8, a: i ? 0.4 : -0.3 });
              continue;
            }
            const e = end.get(b.id), x = Number(e && e.x), y = Number(e && e.y), a = Number(e && e.a);
            if (e && Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(a)) {
              if (x < -40 || x > P.w + 40 || y < -20 || y > P.h) continue; // knocked off the plot
              pieces.push({ ...b, x: Math.round(x * 10) / 10, y: Math.round(Math.max(0, y) * 10) / 10, a: Math.round(a * 1e4) / 1e4 });
            } else pieces.push(b);
          }
          const rubble = pieces.filter((b) => b.s === "r"); if (rubble.length > SIEGE.maxRubble) pieces.splice(0, pieces.length, ...pieces.filter((b) => b.s !== "r" || rubble.indexOf(b) >= rubble.length - SIEGE.maxRubble));
          const em = body.endMon, mon = em && Number.isFinite(Number(em.x)) && Number.isFinite(Number(em.y)) ? { x: Math.min(P.w, Math.max(0, Number(em.x))), y: Math.min(P.h, Math.max(0, Number(em.y))) } : house.mon;
          const standingOf = (h) => h && { pieces: h.pieces, mon: h.mon }; // what the raider saw
          await Promise.all([
            store.setJSON(`house/${to}`, { pieces, mon, at: t }),
            ...Object.entries(need).map(([a, n]) => addInv(me.id, a, -n)),
            loot ? credit(to, -loot, `raided.${me.id}`) : null, loot ? credit(me.id, loot, `raid.${to}`) : null,
            store.setJSON(`raid/${to}/${String(t).padStart(13, "0")}-${randomBytes(3).toString("hex")}`, { by: me.id, name: me.name, color: me.color, monster: me.monster, at: t, broken: down.length, hit, loot, shots: clip,
              scene: { to: standingOf(house), from: standingOf(mine) || { pieces: [], mon: { x: 300, y: 22 } } } }),
          ]);
          await sysChat(cid, `💥 ${me.name} raided ${owner.name}'s house: ${down.length} ${down.length === 1 ? "piece" : "pieces"} down${hit ? ", a direct hit on the monster" : ""}${loot ? `, ${loot} coins looted` : ""}!`);
          later(ctx, (async () => { const ks = (await keys(`raid/${to}/`)).sort(); await Promise.all(ks.slice(0, Math.max(0, ks.length - 20)).map((k) => store.delete(k))); })());
          return json({ loot, broken: down, hit });
        }
        return json({ error: "Not found" }, 404);
      }

      /* ---------- a kopi for a cave-mate (v89) ---------- */
      if (route === "kopi" && method === "POST") {
        if (!me.cave) return json({ error: "Join a cave first." }, 409);
        const toId = /^[\w-]{1,40}$/.test(String(body.to || "")) ? body.to : null;
        if (!toId || toId === me.id) return json({ error: "Buy a kopi for someone else in your cave." }, 400);
        const to = await getPerson(toId);
        if (!to || to.cave !== me.cave) return json({ error: "They're not in your cave." }, 404);
        const t = now(), w = await wallet(me.id);
        if (w.coins < COINS.kopi) return json({ error: `A kopi costs ${COINS.kopi} coins. You have ${Math.max(0, w.coins)}.` }, 402);
        if (!(await claimKey(`kopi/${me.cave}/${sgDay(t)}/${toId}/${me.id}`, t))) return json({ error: `You've already bought ${to.name} a kopi today.` }, 409);
        await credit(me.id, -COINS.kopi, `kopi.${toId}`);
        await sysChat(me.cave, `☕ ${me.name} bought ${to.name} a kopi!`);
        return json({ ok: true, coins: w.coins - COINS.kopi });
      }

      /* ---------- the cave pays for the next cartoon (v89) ---------- */
      if (route === "cartoon/fund" || route === "cartoon/fund/topic") {
        if (!me.cave) return json({ error: "Join a cave first." }, 409);
        const cid = me.cave, f = await cartoonFund(cid);
        if (method === "GET") return json({ fund: f });
        if (method !== "POST") return json({ error: "Not found" }, 404);
        if (route === "cartoon/fund/topic") {
          if (!f.funded || f.funded.top !== me.id) return json({ error: "Only whoever gave the most picks the topic." }, 403);
          const topic = cleanText(body.text, 80).replace(/\n+/g, " ");
          if (!topic) return json({ error: "Type a topic first." }, 400);
          f.funded = { ...f.funded, topic };
          await store.setJSON(`cfunded/${cid}/${f.ep}`, f.funded);
          await sysChat(cid, `🎬 ${me.name} picked what Episode ${f.ep} is about: "${topic}"`);
          return json({ fund: f });
        }
        if (f.funded) return json({ error: `Episode ${f.ep} is already paid for.`, fund: f }, 409);
        const amount = Math.floor(Number(body.amount));
        if (!(amount >= 1)) return json({ error: "Give at least 1 coin." }, 400);
        const give = Math.min(amount, f.price - f.raised), w = await wallet(me.id);
        if (w.coins < give) return json({ error: `You have ${Math.max(0, w.coins)} coins.`, fund: f }, 402);
        const t = now(), id = `${String(t).padStart(13, "0")}-${randomBytes(3).toString("hex")}`;
        await Promise.all([store.setJSON(`cfund/${cid}/${f.ep}/${id}/${me.id}/${give}`, 0), credit(me.id, -give, `cartoon.${f.ep}`)]);
        const after = await cartoonFund(cid);
        if (after.raised >= after.price && (await claimKey(`cfunded/${cid}/${after.ep}`, { at: t, top: after.donors[0].pid, topic: "" }))) {
          const top = after.donors[0].pid === me.id ? me : await getPerson(after.donors[0].pid);
          await sysChat(cid, `🎬 Episode ${after.ep} is paid for! ${top ? top.name : "The biggest giver"} gave the most, so they star in it and pick what it's about.`);
          return json({ fund: await cartoonFund(cid), gave: give });
        }
        return json({ fund: after, gave: give });
      }

      /* ---------- the holiday planner (v51) ---------- */
      if (route === "planner" || route === "planner/take") {
        if (!me.cave) return json({ error: "Join a cave first." }, 409);
        const cid = me.cave, t = now(), today = sgDay(t);
        if (!isOpen(await builtOf(cid), "planner", t)) return json({ error: "The cave hasn't built the holiday planner yet." }, 409);
        const region = regionOf(me), ideas = longBreaks(region, addDays(today, 1));
        if (route === "planner/take" && method === "POST") { // book (or un-book) the leave days of one idea
          const idea = ideas.find((i) => i.id === String(body.id || ""));
          if (!idea || !idea.leave.length) return json({ error: "That break isn't on the list any more." }, 404);
          if (body.on === true) await Promise.all(idea.leave.flatMap((d) => [store.setJSON(`leave/${me.id}/${d}`, 0), store.setJSON(`dayoff/${d}/${me.id}`, { at: t, planned: true })]));
          else await Promise.all(idea.leave.flatMap((d) => [store.delete(`leave/${me.id}/${d}`), store.delete(`dayoff/${d}/${me.id}`)]));
        }
        // who in the cave has booked which days, so friends can line up their leave
        const members = await caveMembers(cid);
        const leaves = await Promise.all(members.map(async (p) => [p.id, new Set((await keys(`leave/${p.id}/`)).map((k) => k.split("/")[2]).filter((d) => d > today))]));
        const out = ideas.map((i) => ({ ...i, takers: i.leave.length ? leaves.filter(([, set]) => i.leave.every((d) => set.has(d))).map(([pid]) => pid) : [] }));
        const mine = [...(leaves.find(([pid]) => pid === me.id)?.[1] || [])].sort();
        return json({ region, regionName: REGIONS[region], ideas: out, planned: mine, today });
      }

      /* ---------- the farm (v50) ---------- */
      if (route === "farm" || route.startsWith("farm/")) {
        if (!me.cave) return json({ error: "Join a cave first." }, 409);
        const cid = me.cave, t = now();
        if (route === "farm/sell" && method === "POST") { // crops from the bag to Mr. Veggie
          const v = veggieman(t, dev);
          if (!v || t < v.from) return json({ error: "Mr. Veggie isn't here right now." }, 409);
          const want = Array.isArray(body.ids) ? new Set(body.ids.map(String).slice(0, 60)) : null;
          const sold = (await bagOf(me.id)).filter((f) => CROPS[f.kind] && (!want || want.has(f.id)));
          if (!sold.length) return json({ error: "No crops to sell." }, 400);
          const total = sold.reduce((n, f) => n + cropPrice(f.kind, f.size, v.wants), 0);
          await Promise.all(sold.map((f) => store.delete(`bag/${me.id}/${f.id}/${f.kind}/${f.size}`)));
          await credit(me.id, total, `cropsale.${sold.length}`);
          return json({ sold: sold.length, won: total });
        }
        if (!isOpen(await builtOf(cid), "farm", t)) return json({ error: "The cave hasn't built the farm yet." }, 409);
        if (method === "GET") return json({ plots: farmOut(await farmOf(cid, t)), now: t, thirstMs: FARM.thirstHours * 3600e3 / SPEED });
        const n = Number(body.plot);
        if (!(Number.isInteger(n) && n >= 0 && n < FARM.plots)) return json({ error: "There's no such plot." }, 400);
        const plots = await farmOf(cid, t), c = plots[n].crop;
        const reply = async (extra = {}) => json({ plots: farmOut(await farmOf(cid, now())), now: now(), thirstMs: FARM.thirstHours * 3600e3 / SPEED, ...extra });
        if (route === "farm/plant") {
          const kind = String(body.kind || "");
          if (!CROPS[kind]) return json({ error: "There's no such seed." }, 400);
          if (c) return json({ error: c.status === "dead" ? "Clear the dead plant first." : "Something's already growing there." }, 409);
          const w = await wallet(me.id), price = CROPS[kind].seed;
          if (w.coins < price) return json({ error: `Seeds cost ${price} coins. You have ${Math.max(0, w.coins)}.` }, 402);
          const id = t.toString(36) + randomBytes(3).toString("hex"), key = `plot/${cid}/${n}/${id}/${kind}/${me.id}/${t}`;
          await Promise.all([store.setJSON(key, 0), credit(me.id, -price, `seed.${kind}`)]);
          // someone else planted here at the same moment: the first one keeps the plot, the other gets their coins back
          const others = (await keys(`plot/${cid}/${n}/`)).filter((k) => k !== key && Number(k.split("/")[6]) <= t);
          if (others.length) { await Promise.all([store.delete(key), credit(me.id, price, `seedback.${kind}`)]); return json({ error: "Someone just planted there." }, 409); }
          return reply();
        }
        if (!c) return json({ error: "Nothing's growing there." }, 409);
        if (route === "farm/water") {
          if (c.status !== "growing") return json({ error: c.status === "ripe" ? "It's ready to pick, no more water needed." : "It's too late for this one." }, 409);
          if (c.lastBy === me.id && t - c.lastWater < 60e3) return reply({ tip: 0, again: true }); // you just watered it
          await store.setJSON(`pw/${cid}/${c.id}/${t}/${me.id}`, 0);
          let tip = 0;
          if (c.by !== me.id && (await payOnce(me.id, sgDay(t), `tend.${c.id}`))) { tip = FARM.tip; await credit(me.id, tip, `tend.${c.by}`); }
          return reply({ tip });
        }
        if (route === "farm/harvest") {
          if (c.by !== me.id) return json({ error: "Only whoever planted it can pick it." }, 403);
          if (c.status !== "ripe") return json({ error: c.status === "dead" ? "It died, nothing to pick." : "It isn't ripe yet." }, 409);
          if ((await bagOf(me.id)).length >= FISHING.bag) return json({ error: "Your bag is full. Sell something first." }, 409);
          let roll = randomInt(100), stars = 1;
          for (const [w, st] of FARM.stars) { if (roll < w) { stars = st; break; } roll -= w; }
          const id = t.toString(36) + randomBytes(3).toString("hex");
          await store.setJSON(`bag/${me.id}/${id}/${c.kind}/${stars}`, 0);
          await Promise.all([store.delete(c.k), ...c.wk.map((k) => store.delete(k)), touchWallet(me.id)]);
          return reply({ crop: { id, kind: c.kind, size: stars, crop: true, worth: cropPrice(c.kind, stars, veggieman(t, dev).wants) } });
        }
        if (route === "farm/clear") {
          if (c.status !== "dead" && c.by !== me.id) return json({ error: "Only whoever planted it can dig it up." }, 403);
          await Promise.all([store.delete(c.k), ...c.wk.map((k) => store.delete(k))]);
          return reply();
        }
        return json({ error: "Not found" }, 404);
      }

      if (route === "fish/cast" && method === "POST") {
        if (!me.cave) return json({ error: "Join a cave first." }, 409);
        const t = now();
        const bag = await bagOf(me.id);
        if (bag.length >= FISHING.bag) return json({ error: "Your bag is full. Sell some fish or put them in an aquarium first." }, 409);
        const sea = body.spot === "sea";
        const [lucky, built] = await Promise.all([hasAtHome(me.cave, me.id, "luckycat"), sea ? builtOf(me.cave) : {}]);
        if (sea && !isOpen(built, "harbor", t)) return json({ error: "The cave hasn't built the harbor yet." }, 409);
        const table = sea ? SEA : Object.fromEntries(Object.entries(FISH).map(([k, f]) => [k, f.w])); // v50: the harbor has its own fish
        const pool = Object.entries(table).map(([kind, w]) => [kind, lucky ? (kind === "boot" ? 0 : FISHING.rare.includes(kind) ? w * 2 : w) : w]);
        let roll = randomInt(pool.reduce((x, [, w]) => x + w, 0)), kind = pool[0][0];
        for (const [k, w] of pool) { if (roll < w) { kind = k; break; } roll -= w; }
        const [lo, hi] = FISH[kind].cm, size = lo + randomInt(hi - lo + 1);
        await store.setJSON(`cast/${me.id}`, { kind, size, at: t });
        return json({ kind, size, hard: FISH[kind].hard });
      }
      // Land (or lose) the fish on the line. Landed fish go in the bag.
      if (route === "fish/land" && method === "POST") {
        const c = await getJSON(`cast/${me.id}`);
        if (!c || now() - c.at > 10 * 60e3) return json({ error: "There's nothing on your line." }, 409);
        await store.delete(`cast/${me.id}`);
        if (body.ok !== true) return json({ kept: false });
        const id = now().toString(36) + randomBytes(3).toString("hex");
        await Promise.all([store.setJSON(`bag/${me.id}/${id}/${c.kind}/${c.size}`, 0), touchWallet(me.id), stats.log("fish", me.id, me.cave || "-", c.kind, c.size)]);
        const harbor = isOpen(await builtOf(me.cave), "harbor", now());
        return json({ kept: true, fish: { id, kind: c.kind, size: c.size, worth: fishPrice(c.kind, c.size, (fishmonger(now(), harbor || dev) || {}).wants) } });
      }
      // Sell fish from the bag to Mr. Fishfish, when he's in the yard.
      if (route === "fish/sell" && method === "POST") {
        const t = now(), v = fishmonger(t, dev || isOpen(await builtOf(me.cave), "harbor", t)); // v50: all day once there's a harbor
        if (!v || t < v.from) return json({ error: "Mr. Fishfish isn't here right now." }, 409);
        const want = Array.isArray(body.ids) ? new Set(body.ids.map(String).slice(0, 60)) : null;
        const sold = (await bagOf(me.id)).filter((f) => FISH[f.kind] && (!want || want.has(f.id)));
        if (!sold.length) return json({ error: "No fish to sell." }, 400);
        const total = sold.reduce((n, f) => n + fishPrice(f.kind, f.size, v.wants), 0);
        await Promise.all(sold.map((f) => store.delete(`bag/${me.id}/${f.id}/${f.kind}/${f.size}`)));
        await credit(me.id, total, `fishsale.${sold.length}`);
        return json({ sold: sold.length, won: total });
      }
      // Move one of my fish between my bag and the cave's aquariums.
      if (route === "fish/tank" && method === "POST") {
        if (!me.cave) return json({ error: "Join a cave first." }, 409);
        const cid = me.cave, id = String(body.id || "");
        const bumpHome = () => store.setJSON(`homerev/${cid}`, { rv: rv() });
        if (body.on === true) {
          const [bag, tank, items] = await Promise.all([bagOf(me.id), tankOf(cid), homeItems(cid)]);
          const f = bag.find((x) => x.id === id);
          if (!f || !FISH[f.kind]) return json({ error: "That fish isn't in your bag." }, 404);
          if (f.kind === "boot") return json({ error: "A boot can't live in an aquarium." }, 400);
          const room = tankRoom(items);
          if (!room) return json({ error: "The home has no aquarium yet. Buy one in the shop." }, 409);
          if (tank.length >= room) return json({ error: `The aquariums are full (${room} fish). A big tank holds ${FISHING.tank.bigtank}.` }, 409);
          await store.setJSON(`tank/${cid}/${f.id}/${f.kind}/${f.size}/${me.id}`, 0);
          await Promise.all([store.delete(`bag/${me.id}/${f.id}/${f.kind}/${f.size}`), bumpHome(), touchWallet(me.id)]);
          return json({ ok: true });
        }
        const [bag, tank] = await Promise.all([bagOf(me.id), tankOf(cid)]);
        const f = tank.find((x) => x.id === id);
        if (!f) return json({ error: "That fish isn't in the aquarium." }, 404);
        if (f.by !== me.id) return json({ error: "That's someone else's fish." }, 403);
        if (bag.length >= FISHING.bag) return json({ error: "Your bag is full." }, 409);
        await store.setJSON(`bag/${me.id}/${f.id}/${f.kind}/${f.size}`, 0);
        await Promise.all([store.delete(`tank/${cid}/${f.id}/${f.kind}/${f.size}/${me.id}`), bumpHome(), touchWallet(me.id)]);
        return json({ ok: true });
      }
      // Little things to do at home, once a day each: water a plant, pet the cat, use the vending machine.
      if (route === "coins/act" && method === "POST") {
        if (!me.cave) return json({ error: "Join a cave first." }, 409);
        const what = String(body.what || ""), needs = { water: "plant", pet: "cat", vend: "vending" }[what];
        if (!needs) return json({ error: "Unknown action." }, 400);
        if (!(await homeItems(me.cave)).some((i) => i.kind === needs)) return json({ error: "That isn't in the home." }, 404);
        if (!(await payOnce(me.id, sgDay(now()), what))) return json({ error: "Already done today." }, 409);
        await credit(me.id, COINS[what], what);
        return json({ won: COINS[what] });
      }

      // The cave's home (v42): everyone in the cave decorates the same place.
      if (route === "home") {
        if (!me.cave) return json({ error: "Join a cave first." }, 409);
        const cid = me.cave;
        if (method === "GET") {
          const seen = url.searchParams.get("rv"), rv = await homeRv(cid);
          if (seen && seen === rv) return json({ same: true, rv });
          const [items, tank] = await Promise.all([homeItems(cid), tankOf(cid)]);
          return json({ items, tank, rv, prices: SHOP });
        }
        if (method !== "POST") return json({ error: "Not found." }, 404);
        const pos = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1000, Math.round(v))) : null);
        const keyOf = (id, kind, x, y, flip, pid, paid) => `hi/${cid}/${id}/${kind}/${x}/${y}/${flip ? 1 : 0}/${pid}${paid ? "/" + paid : ""}`;
        // One listing, then every write at once (v43): two trips to the store per change, not four.
        const items = await homeItems(cid);
        const done = async (next, writes) => {
          const hv = rv();
          await Promise.all([...writes, store.setJSON(`homerev/${cid}`, { rv: hv })]);
          return json({ items: next, rv: hv });
        };
        if (body.action === "add") {
          const kind = String(body.kind || ""), x = pos(body.x), y = pos(body.y);
          if (!HOME_KINDS.includes(kind)) return json({ error: "That isn't something you can put in the home." }, 400);
          if (x === null || y === null) return json({ error: "Pick a spot." }, 400);
          if (items.length >= HOME_MAX) return json({ error: `The home is full (${HOME_MAX} things). Take something out first.` }, 409);
          // The phone picks the id, so it can move the new thing before this reply comes back.
          const want = String(body.id || "");
          const id = /^[a-z0-9]{8,24}$/.test(want) && !items.some((i) => i.id === want) ? want : now().toString(36) + randomBytes(3).toString("hex");
          const price = SHOP[kind], have = (await wallet(me.id)).coins;
          if (have < price) return json({ error: `You need ${price - have} more monster coins for that.` }, 402);
          const it = { id, kind, x, y, flip: false, by: me.id, paid: price };
          return done([...items, it], [store.setJSON(keyOf(id, kind, x, y, false, me.id, price), 0), credit(me.id, -price, `buy.${kind}`)]);
        }
        const it = items.find((i) => i.id === String(body.id || ""));
        if (!it) return json({ error: "That's not in the home any more." }, 404);
        const oldKey = keyOf(it.id, it.kind, it.x, it.y, it.flip, it.by, it.paid);
        if (body.action === "remove") {
          // Only whoever bought it can sell it (half the price back). Things left by someone who moved out can be cleared by anyone.
          if (it.by !== me.id && (await exists(`member/${cid}/${it.by}`))) return json({ error: "Only whoever bought that can sell it." }, 403);
          if (FISHING.tank[it.kind] && (await tankOf(cid)).length > tankRoom(items) - FISHING.tank[it.kind]) return json({ error: "There are fish living in it. Take some out first." }, 409);
          const back = it.by === me.id ? Math.floor(it.paid * COINS.refund) : 0;
          return done(items.filter((i) => i !== it), [store.delete(oldKey), credit(me.id, back, `sell.${it.kind}`)]);
        }
        if (body.action === "move" || body.action === "flip") {
          const x = body.action === "move" ? pos(body.x) : it.x, y = body.action === "move" ? pos(body.y) : it.y;
          if (x === null || y === null) return json({ error: "Pick a spot." }, 400);
          const flip = body.action === "flip" ? !it.flip : it.flip;
          const nk = keyOf(it.id, it.kind, x, y, flip, it.by, it.paid), moved = { ...it, x, y, flip };
          // write the new key before taking the old one away, so the thing never disappears for anyone
          const writes = nk === oldKey ? [] : [store.setJSON(nk, 0).then(() => store.delete(oldKey))];
          return done(items.map((i) => (i === it ? moved : i)), writes);
        }
        return json({ error: "Unknown action." }, 400);
      }

      // React to a message (WhatsApp style): one reaction per person per message; the same emoji again, or none, removes it.
      if (route === "chat/react" && method === "POST") {
        if (!me.cave) return json({ error: "Join a cave to chat." }, 409);
        const id = String(body.id || "");
        const emoji = body.emoji == null ? null : String(body.emoji);
        if (!/^[0-9]{13}-[0-9a-f]{6}$/.test(id)) return json({ error: "That message is gone." }, 404);
        if (emoji !== null && !REACTIONS.includes(emoji)) return json({ error: "Pick one of the reactions." }, 400);
        const [msg, mine] = await Promise.all([exists(`chat/${me.cave}/${id}`), keys(`react/${me.cave}/${id}/${me.id}/`)]);
        if (!msg) return json({ error: "That message is gone." }, 404);
        const want = emoji && `react/${me.cave}/${id}/${me.id}/${emojiHex(emoji)}`;
        const same = want && mine.length === 1 && mine[0] === want;
        if (!same) {
          await Promise.all(mine.map((k) => store.delete(k)));
          if (want) await store.setJSON(want, 0);
        }
        const rv = now().toString(36) + randomBytes(2).toString("hex");
        await store.setJSON(`chatre/${me.cave}`, { rv });
        const all = await reactionsOf(me.cave);
        return json({ id, reactions: all, rv }); // the whole cave's, so the phone can take this rv as its own
      }

      // v84: comments on the week's cartoon. One wall per cave and week (the week's Monday, Singapore days).
      if (route === "cartoon/comments") {
        if (!me.cave) return json({ error: "Join a cave to comment." }, 409);
        const day = sgDay(now()), week = addDays(day, -((weekdayOf(day) + 6) % 7)), prefix = `ctc/${me.cave}/${week}/`;
        if (method === "GET") {
          const ks = (await keys(prefix)).sort().slice(-100);
          return json({ week, comments: (await Promise.all(ks.map((k) => getJSON(k)))).filter(Boolean) });
        }
        if (method === "POST") {
          const text = cleanText(body.text, 200);
          if (!text) return json({ error: "Type a comment first." }, 400);
          const at = now(), id = `${String(at).padStart(13, "0")}-${randomBytes(3).toString("hex")}`;
          const c = { id, pid: me.id, name: me.name, color: me.color, monster: me.monster, text, at, ep: cleanText(body.ep, 40) };
          await store.setJSON(prefix + id, c);
          return json({ comment: c });
        }
      }
      if (route === "chat") {
        if (!me.cave) return json({ error: "Join a cave to chat." }, 409);
        const prefix = `chat/${me.cave}/`;
        if (method === "GET") {
          const after = Number(url.searchParams.get("after") || 0), lastSeen = url.searchParams.get("last"), rvSeen = url.searchParams.get("rv");
          // "Anything new?" is two small reads when the phone already has the newest message and reactions.
          // phones from before v33 don't send rv and don't show reactions: they only get them with a first load
          const wantRv = rvSeen !== null || !after;
          const [last, rv] = await Promise.all([after && lastSeen ? chatLast(me.cave) : null, wantRv ? chatRv(me.cave) : null]);
          const newMsgs = !(after && lastSeen && last.id === lastSeen);
          const newReacts = wantRv && rvSeen !== rv;
          if (!newMsgs && !newReacts) return json({ messages: [] });
          const [msgs, reactions] = await Promise.all([
            newMsgs ? (async () => {
              let ks = (await keys(prefix)).sort((x, y) => chatKeyTs(x) - chatKeyTs(y));
              ks = after ? ks.filter((k) => chatKeyTs(k) > after) : ks.slice(-60);
              return (await Promise.all(ks.map((k) => getJSON(k)))).filter(Boolean);
            })() : [],
            newReacts ? reactionsOf(me.cave) : null,
          ]);
          return json({ messages: msgs, ...(reactions ? { reactions, rv } : {}) });
        }
        if (method === "POST") {
          const text = cleanText(body.text, 500);
          if (!text) return json({ error: "Type a message first." }, 400);
          // A reply (v40) carries a short copy of the message it answers, so it shows even after that one is gone.
          let re;
          if (body.re != null) {
            const rid = String(body.re);
            const orig = /^[0-9]{13}-[0-9a-f]{6}$/.test(rid) ? await getJSON(prefix + rid) : null;
            if (!orig) return json({ error: "The message you're replying to is gone." }, 404);
            re = { id: orig.id, pid: orig.pid, name: orig.name, color: orig.color, text: orig.text.slice(0, 120) };
          }
          const at = now();
          const id = `${String(at).padStart(13, "0")}-${randomBytes(3).toString("hex")}`;
          const msg = { id, pid: me.id, name: me.name, color: me.color, monster: me.monster, text, at, ...(re ? { re } : {}) };
          await Promise.all([store.setJSON(prefix + id, msg), store.setJSON(`chatlast/${me.cave}`, { at, pid: me.id, id })]);
          await bump(me.cave); // boards show the unread dot
          await later(ctx, Promise.all([stats.log("msg", me.id, me.cave), (async () => {
            const all = (await keys(prefix)).sort((x, y) => chatKeyTs(x) - chatKeyTs(y));
            if (all.length <= CHAT_KEEP) return;
            const gone = all.slice(0, all.length - CHAT_KEEP);
            const goneIds = new Set(gone.map((k) => k.split("/").pop()));
            const reacts = (await keys(`react/${me.cave}/`)).filter((k) => goneIds.has(k.split("/")[2]));
            await Promise.all([...gone, ...reacts].map((k) => store.delete(k)));
          })()]));
          return json({ message: msg });
        }
      }

      return json({ error: "Not found." }, 404);
    } catch (e) {
      console.error(e);
      return json({ error: "Something went wrong on the server. Try again in a moment." }, 500);
    }
  }

  // v51: once a day around 10 am, the holiday planner tells people about a long break whose leave starts in 3 weeks.
  async function holidayTips() {
    const t = now(), today = sgDay(t), nowSec = sgSeconds(t);
    if (nowSec < 10 * 3600 || nowSec >= 10 * 3600 + 15 * 60) return { sent: 0 };
    const people = (await Promise.all((await keys("person/")).map((k) => getJSON(k)))).filter((p) => p && p.cave && regionOf(p) !== "none");
    const open = new Map();
    let sent = 0;
    for (const p of people) {
      if (!open.has(p.cave)) open.set(p.cave, isOpen(await builtOf(p.cave), "planner", t));
      if (!open.get(p.cave)) continue;
      const target = addDays(today, 21);
      const idea = longBreaks(regionOf(p), addDays(today, 1), 60).filter((i) => i.leave.length && i.leave[0] === target).sort((a, b) => b.days / b.leave.length - a.days / a.leave.length)[0];
      if (!idea || !(await claimKey(`hpush/${today}/${p.id}`, 0))) continue;
      const fmt = (d) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
      sent += await sendPush(p.id, {
        title: `🗓 ${idea.days} days off for ${idea.leave.length} day${idea.leave.length > 1 ? "s" : ""} of leave`,
        body: `Take ${idea.leave.map(fmt).join(", ")} off: ${fmt(idea.from)} – ${fmt(idea.to)} (${idea.holidays.map((h) => h.name).filter((n, i, a) => a.indexOf(n) === i).join(", ")}). Book it now!`,
        tag: "holiday", url: "/", buzz: false,
      });
    }
    return { sent };
  }

  return { handle, rainAlerts, ringTick, holidayTips, payday, cexJobs: async () => (exchange ? exchange.jobs() : null) };
}
