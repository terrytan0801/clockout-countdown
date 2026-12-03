/* Siege (v90-92): build a house from wood, stone and glass; raid cave-mates' houses from your own roof.
   v92: building is free-form under gravity (Matter.js): drop pieces anywhere on your plot, drag them, turn them,
   stack them; the house is saved where everything came to rest.
   Loaded on first open, with Matter.js (public/vendor). Uses the app's api, S, toast, renderCoins, monImage.
   Landscape only: on a phone held upright the whole game is turned sideways, and taps are turned back. */
(function () {
  "use strict";
  const M = window.Matter;
  const W = 1600, H = 900, GROUND = 800, STEP = 1000 / 60, FUSE = 156; // physics steps are fixed; a bomb goes off 156 steps after it's thrown
  const MAT = {
    wood: { fill: "#c8894a", dark: "#8a5a2b", line: "#4a2f17", hp: 60, density: 0.002, friction: 0.7, rest: 0.05, name: "Wood" },
    stone: { fill: "#9aa3ad", dark: "#6c7680", line: "#3b4148", hp: 220, density: 0.006, friction: 0.8, rest: 0.02, name: "Stone" },
    glass: { fill: "rgba(170,220,255,.62)", dark: "rgba(120,180,230,.8)", line: "#4d7fae", hp: 18, density: 0.0015, friction: 0.3, rest: 0.1, name: "Glass" },
  };
  const SHAPE_NAME = { b: "Block", p: "Plank", l: "Beam", t: "Triangle", c: "Log" };
  const AMMO = {
    pebble: { r: 13, density: 0.006, color: "#7d7468", name: "Pebble" },
    boulder: { r: 22, density: 0.012, color: "#5d564d", name: "Boulder" },
    bomb: { r: 17, density: 0.008, color: "#22252b", name: "Bomb" },
  };
  const WEAPON = { sling: { speed: 24, name: "Slingshot" }, catapult: { speed: 29, name: "Catapult" }, cannon: { speed: 35, name: "Cannon" } };
  const MON_R = 19;
  let cfg = null, data = null, view = "build", root = null, cv = null, g = null, raf = 0, monImgs = {};
  const $q = (sel) => root.querySelector(sel);
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const rid = () => Math.random().toString(36).slice(2, 8);
  const costOf = (pc) => cfg.mats[pc.m] * cfg.shapes[pc.s].u;
  async function monImg(p) { const k = p.monster + "|" + p.color; if (!monImgs[k]) monImgs[k] = await monImage(p.monster, p.color).catch(() => null); return monImgs[k]; }

  /* ---------- the screen ---------- */
  function build() {
    root = mk("div", "sg"); root.id = "siegeView";
    root.innerHTML = `<div class="sg-wrap"><div class="sg-top"><button type="button" class="sg-x" aria-label="Leave Siege">✕</button><b>Siege</b>
      <div class="sg-tabs" role="tablist"><button type="button" data-v="build">My house</button><button type="button" data-v="raid">Raid</button><button type="button" data-v="shop">Shop</button><button type="button" data-v="log">Who raided me</button></div>
      <span class="sg-coins"></span></div>
      <div class="sg-body"><canvas width="${W}" height="${H}" aria-label="Siege field"></canvas><div class="sg-panel" hidden></div></div>
      <div class="sg-bar"></div></div>`;
    document.body.appendChild(root);
    cv = root.querySelector("canvas"); g = cv.getContext("2d");
    root.querySelector(".sg-x").addEventListener("click", close);
    root.querySelectorAll(".sg-tabs button").forEach((b) => b.addEventListener("click", () => show(b.dataset.v)));
    cv.addEventListener("pointerdown", (e) => onPointer("down", e));
    cv.addEventListener("pointermove", (e) => onPointer("move", e));
    window.addEventListener("pointerup", (e) => onPointer("up", e));
    addEventListener("resize", fit);
  }
  // Landscape: when the phone is upright, turn the whole game a quarter turn
  function fit() {
    if (!root || root.hidden) return;
    const wrap = $q(".sg-wrap"), up = innerHeight > innerWidth;
    wrap.classList.toggle("turned", up);
    wrap.style.width = (up ? innerHeight : innerWidth) + "px"; wrap.style.height = (up ? innerWidth : innerHeight) + "px";
  }
  function toWorld(e) {
    const r = cv.getBoundingClientRect(), turned = $q(".sg-wrap").classList.contains("turned");
    return turned ? [(e.clientY - r.top) * (W / r.height), (r.right - e.clientX) * (H / r.width)] : [(e.clientX - r.left) * (W / r.width), (e.clientY - r.top) * (H / r.height)];
  }
  async function open() {
    if (!root) build();
    root.hidden = false; document.body.classList.add("fishing"); fit();
    await load(); show(view);
  }
  function close() { stopAll(); root.hidden = true; document.body.classList.remove("fishing"); }
  async function load() {
    try { data = await api("siege"); cfg = data.cfg; S.me.coins = data.coins; renderCoins(); coins(); }
    catch (e) { toast(e.message); }
  }
  const coins = () => { $q(".sg-coins").textContent = `🪙 ${Number(S.me.coins || 0).toLocaleString()}`; };
  function show(v) {
    stopAll();
    view = v;
    root.querySelectorAll(".sg-tabs button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === v)));
    const panel = $q(".sg-panel"); panel.hidden = v === "build"; panel.replaceChildren(); $q(".sg-bar").replaceChildren();
    cv.hidden = v !== "build";
    if (!data) return;
    if (v === "build") startBuild(); else if (v === "raid") raidList(); else if (v === "shop") shop(); else raidLog();
  }
  function stopAll() { stopRaid(); stopBuild(); cancelAnimationFrame(raf); }

  /* ---------- pieces: one physics body and one drawing for each shape ---------- */
  const triVerts = (sh) => [{ x: -sh.w / 2, y: sh.h / 3 }, { x: sh.w / 2, y: sh.h / 3 }, { x: 0, y: -2 * sh.h / 3 }]; // around the centroid
  // a piece's body at plot position (pc.x, pc.y) of a plot whose left edge is at x0
  function makeBody(pc, x0) {
    const sh = cfg.shapes[pc.s], m = MAT[pc.m], x = x0 + pc.x, y = GROUND - pc.y;
    const o = { density: m.density, friction: m.friction, restitution: m.rest, label: "block" };
    const b = pc.s === "c" ? M.Bodies.circle(x, y, sh.w / 2, o) : pc.s === "t" ? M.Bodies.fromVertices(x, y, [triVerts(sh)], o) : M.Bodies.rectangle(x, y, sh.w, sh.h, o);
    if (pc.s === "t") M.Body.setPosition(b, { x, y }); // fromVertices recentres on the centroid; put it back where it was saved
    if (pc.a) M.Body.setAngle(b, pc.a);
    b.plugin = { pc, hp: m.hp * sh.u, max: m.hp * sh.u, x0: x, y0: y, a0: pc.a || 0 };
    return b;
  }
  // a piece drawn at its centre (x, y), angle a; hp 0..1 shows cracks; mark: "sel" yellow ring, "out" red (off the plot)
  function pieceArt(m, s, x, y, a, hp = 1, mark = "") {
    const k = MAT[m], sh = cfg.shapes[s], w = sh.w, h = sh.h;
    g.save(); g.translate(x, y); g.rotate(a);
    g.beginPath();
    if (s === "c") g.arc(0, 0, w / 2, 0, Math.PI * 2);
    else if (s === "t") { const v = triVerts(sh); g.moveTo(v[0].x, v[0].y); g.lineTo(v[1].x, v[1].y); g.lineTo(v[2].x, v[2].y); g.closePath(); }
    else g.rect(-w / 2, -h / 2, w, h);
    g.fillStyle = k.fill; g.fill();
    g.save(); g.clip(); g.strokeStyle = k.dark; g.lineWidth = 2;
    if (s === "c") { g.beginPath(); g.arc(0, 0, w / 4, 0, 7); g.moveTo(w / 2.6, 0); g.arc(0, 0, w / 2.6, 0, 7); g.stroke(); }
    else if (m === "wood") { const n = Math.max(1, Math.round(h / 12)); for (let i = 1; i <= n; i++) { const yy = -h / 2 + (h * i) / (n + 1); g.beginPath(); g.moveTo(-w / 2 + 4, yy); g.quadraticCurveTo(0, yy + (i % 2 ? 3 : -3), w / 2 - 4, yy); g.stroke(); } }
    else if (m === "stone") { g.beginPath(); g.moveTo(-w / 2, 0); g.lineTo(w / 2, 0); for (let i = -w / 2 + 22; i < w / 2; i += 44) { g.moveTo(i, -h / 2); g.lineTo(i, 0); g.moveTo(i + 22, 0); g.lineTo(i + 22, h / 2); } g.stroke(); }
    else { g.strokeStyle = "rgba(255,255,255,.85)"; g.lineWidth = 3; g.beginPath(); g.moveTo(-w / 2 + 6, h / 2 - 6); g.lineTo(-w / 2 + Math.min(w, 26), -h / 2 + 4); g.stroke(); }
    if (hp < 0.66) { g.strokeStyle = "rgba(29,43,37,.7)"; g.lineWidth = 2; g.beginPath(); g.moveTo(-w / 4, -h / 2); g.lineTo(0, -2); g.lineTo(-w / 6, h / 3); if (hp < 0.33) { g.moveTo(w / 3, -h / 2); g.lineTo(w / 8, 4); g.lineTo(w / 3, h / 2); } g.stroke(); }
    g.restore();
    g.strokeStyle = mark === "out" ? "#e5383b" : k.line; g.lineWidth = mark === "out" ? 5 : 3; g.stroke();
    if (mark === "sel") { g.strokeStyle = "#ffd34d"; g.lineWidth = 6; g.setLineDash([10, 6]); g.stroke(); }
    g.restore();
  }
  function monArt(p, x, y, ouch = false, mark = "") {
    const im = monImgs[p.monster + "|" + p.color], r = MON_R;
    if (mark === "sel") { g.strokeStyle = "#ffd34d"; g.lineWidth = 5; g.setLineDash([8, 6]); g.beginPath(); g.arc(x, y, r + 8, 0, 7); g.stroke(); g.setLineDash([]); }
    if (im) { g.save(); g.translate(x, y); if (ouch) g.rotate(Math.sin(performance.now() / 60) * 0.2); g.drawImage(im, -r * 1.3, -r * 1.45, r * 2.6, r * 2.6); g.restore(); }
    else { g.fillStyle = colorHex(p.color); g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    if (ouch) { g.font = "900 26px sans-serif"; g.fillStyle = "#c62828"; g.textAlign = "center"; g.fillText("OUCH!", x, y - r - 16); }
  }
  const colorHex = (c) => getComputedStyle(document.documentElement).getPropertyValue(`--c-${c}`).trim() || "#ff6b3d";
  function sky() {
    const gr = g.createLinearGradient(0, 0, 0, GROUND); gr.addColorStop(0, "#9fd5ff"); gr.addColorStop(1, "#e8f6ff");
    g.fillStyle = gr; g.fillRect(-W, -H, W * 3, H + GROUND);
    g.fillStyle = "#fff6b0"; g.beginPath(); g.arc(1460, 120, 52, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(255,255,255,.8)"; [[240, 150, 1], [760, 90, .8], [1120, 190, .9]].forEach(([x, y, k]) => { g.beginPath(); g.ellipse(x, y, 90 * k, 30 * k, 0, 0, 7); g.ellipse(x + 50 * k, y - 18 * k, 60 * k, 28 * k, 0, 0, 7); g.fill(); });
    g.fillStyle = "#8cc56a"; g.fillRect(-W, GROUND, W * 3, H); g.fillStyle = "#6da64e"; g.fillRect(-W, GROUND, W * 3, 10);
    g.strokeStyle = "#1d2b25"; g.lineWidth = 3; g.beginPath(); g.moveTo(-W, GROUND); g.lineTo(W * 2, GROUND); g.stroke();
  }
  const ground = () => M.Bodies.rectangle(W / 2, GROUND + 60, W * 4, 120, { isStatic: true, friction: 0.9, label: "ground" });
  // a loop of fixed physics steps, caught up in real time even when frames come slowly
  function runLoop(isLive, step, draw) {
    let last = performance.now(), acc = 0;
    const loop = (now) => {
      if (!isLive()) return;
      acc += Math.min(250, now - last); last = now;
      for (let i = 0; acc >= STEP && i < 15; i++) { step(); acc -= STEP; }
      draw(now);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
  }

  /* ---------- build mode: a sandbox with gravity ---------- */
  let B = null, tool = { m: "wood", s: "b", a: 0 };
  const BZ = 1.3, BCX = W / 2, BCY = GROUND - 290; // the build view is zoomed in on the plot
  const toBuild = ([x, y]) => [(x - W / 2) / BZ + BCX, (y - H / 2) / BZ + BCY];
  function startBuild() {
    const h = data.house, x0 = (W - cfg.plot.w) / 2;
    const engine = M.Engine.create({ enableSleeping: true });
    // every piece of the house, including any knocked out in a raid: saving puts those back (and pays for them)
    const bodies = h.pieces.map((pc) => { const b = makeBody(pc, x0); M.Sleeping.set(b, true); return b; });
    const mon = M.Bodies.circle(x0 + h.mon.x, GROUND - h.mon.y, MON_R, { density: 0.002, friction: 0.8, restitution: 0.1, label: "mon" });
    M.Sleeping.set(mon, true);
    M.Composite.add(engine.world, [ground(), ...bodies, mon]);
    B = { engine, x0, bodies, mon, sel: null, drag: null, rebuilt: h.broken.length };
    monImg(S.me);
    buildBar();
    runLoop(() => B && B.engine === engine, () => M.Engine.update(engine, STEP), drawBuild);
  }
  function stopBuild() { if (B) { M.Engine.clear(B.engine); B = null; } }
  const outOfPlot = (b) => { const x = b.position.x - B.x0, y = GROUND - b.position.y; return x < -40 || x > cfg.plot.w + 40 || y > cfg.plot.h || y < -30; };
  function planCost() {
    const h = data.house, standing = h.pieces.filter((pc) => !h.broken.includes(pc.id)).reduce((n, pc) => n + costOf(pc), 0);
    return Math.max(0, B.bodies.filter((b) => !outOfPlot(b)).reduce((n, b) => n + costOf(b.plugin.pc), 0) - standing);
  }
  function buildBar() {
    const bar = $q(".sg-bar"); bar.replaceChildren();
    const group = (items, cls) => { const d = mk("div", "sg-group " + cls); items.forEach(([label, sub, on, pressed, off]) => { const b = mk("button", "", label); b.type = "button"; if (sub) b.appendChild(mk("small", "", sub)); b.setAttribute("aria-pressed", String(!!pressed)); b.disabled = !!off; b.addEventListener("click", () => { on(); buildBar(); }); d.appendChild(b); }); return d; };
    bar.append(
      group(Object.keys(MAT).map((m) => [MAT[m].name, `${cfg.mats[m]} 🪙`, () => { tool.m = m; }, tool.m === m]), "mats"),
      group(Object.keys(cfg.shapes).map((s) => [SHAPE_NAME[s], `×${cfg.shapes[s].u}`, () => { tool.s = s; }, tool.s === s]), "shapes"),
      group([["⟲", "turn", () => turnSel(-1), false, !B.sel], ["⟳", "turn", () => turnSel(1), false, !B.sel], ["🗑", "remove", delSel, false, !B.sel || B.sel === B.mon]], "tools"),
    );
    const c = planCost(), save = mk("button", "sg-go", c ? `Save · ${c} 🪙` : "Save"); save.type = "button"; save.addEventListener("click", () => saveHouse(save));
    bar.appendChild(save);
  }
  function turnSel(dir) { const b = B.sel; if (!b) return; M.Sleeping.set(b, false); M.Body.setAngle(b, b.angle + dir * Math.PI / 12); M.Body.setAngularVelocity(b, 0); }
  function delSel() { const b = B.sel; if (!b || b === B.mon) return; M.Composite.remove(B.engine.world, b); B.bodies.splice(B.bodies.indexOf(b), 1); B.sel = null; }
  function buildPointer(kind, pt) {
    const [x, y] = toBuild(pt);
    if (kind === "down") {
      const hit = M.Query.point([B.mon, ...B.bodies.slice().reverse()], { x, y })[0];
      if (hit) { B.drag = { body: hit, off: [hit.position.x - x, hit.position.y - y], from: [x, y], moved: false }; M.Body.setStatic(hit, true); return; }
      if (y > GROUND - 4 || x < B.x0 - 60 || x > B.x0 + cfg.plot.w + 60 || y < GROUND - cfg.plot.h - 40) { B.sel = null; buildBar(); return; }
      if (B.bodies.length >= cfg.maxBlocks) { toast(`A house has at most ${cfg.maxBlocks} pieces.`); return; }
      // drop a new piece where you tapped; gravity does the rest
      const pc = { id: rid(), m: tool.m, s: tool.s, x: x - B.x0, y: GROUND - y, a: tool.a }, b = makeBody(pc, B.x0);
      M.Composite.add(B.engine.world, b); B.bodies.push(b); B.sel = b; buildBar();
    } else if (kind === "move" && B.drag) {
      const d = B.drag; if (Math.hypot(x - d.from[0], y - d.from[1]) > 6) d.moved = true;
      M.Body.setPosition(d.body, { x: x + d.off[0], y: Math.min(GROUND - 10, y + d.off[1]) }); M.Body.setVelocity(d.body, { x: 0, y: 0 });
    } else if (kind === "up" && B.drag) {
      const d = B.drag; B.drag = null;
      M.Body.setStatic(d.body, false); M.Sleeping.set(d.body, false);
      if (!d.moved) B.sel = B.sel === d.body ? null : d.body;
      buildBar();
    }
  }
  function drawBuild() {
    if (view !== "build" || !B) return;
    g.setTransform(1, 0, 0, 1, 0, 0); g.save(); g.translate(W / 2, H / 2); g.scale(BZ, BZ); g.translate(-BCX, -BCY);
    sky();
    // the plot: two posts at its edges and a dashed line at the height limit
    const x0 = B.x0, x1 = B.x0 + cfg.plot.w, top = GROUND - cfg.plot.h;
    g.save(); g.strokeStyle = "rgba(29,43,37,.35)"; g.lineWidth = 3; g.setLineDash([10, 10]);
    g.beginPath(); g.moveTo(x0, GROUND); g.lineTo(x0, top); g.lineTo(x1, top); g.lineTo(x1, GROUND); g.stroke(); g.restore();
    [x0, x1].forEach((x) => { g.fillStyle = "#8a5a2b"; g.fillRect(x - 5, GROUND - 40, 10, 40); g.fillStyle = "#e5383b"; g.fillRect(x - 5, GROUND - 52, 10, 12); });
    B.bodies.forEach((b) => pieceArt(b.plugin.pc.m, b.plugin.pc.s, b.position.x, b.position.y, b.angle, 1, outOfPlot(b) ? "out" : B.sel === b ? "sel" : ""));
    monArt(S.me, B.mon.position.x, B.mon.position.y, false, B.sel === B.mon ? "sel" : "");
    g.restore();
    g.font = "700 26px 'Barlow Semi Condensed',sans-serif"; g.fillStyle = "#1d2b25"; g.textAlign = "left";
    g.fillText(`${B.bodies.length}/${cfg.maxBlocks} pieces · tap to drop a piece · drag to move · tap a piece to turn or remove it`, 40, 52);
    if (B.rebuilt) { g.fillStyle = "#c62828"; g.fillText(`${B.rebuilt} pieces were knocked out in a raid. They're back here; saving pays to rebuild them (or remove them).`, 40, 88); }
    if (B.bodies.some(outOfPlot)) { g.fillStyle = "#c62828"; g.fillText("Red pieces are off your plot: they won't be saved.", 40, B.rebuilt ? 124 : 88); }
  }
  async function saveHouse(btn) {
    if (outOfPlot(B.mon)) return toast("Put your monster back on your plot first.");
    const keep = B.bodies.filter((b) => !outOfPlot(b));
    const pieces = keep.map((b) => ({ ...b.plugin.pc, x: b.position.x - B.x0, y: GROUND - b.position.y, a: b.angle }));
    btn.disabled = true;
    try {
      const d = await api("siege/house", { pieces, mon: { x: B.mon.position.x - B.x0, y: GROUND - B.mon.position.y } });
      data.house = d.house; S.me.coins = d.coins; renderCoins(); coins();
      toast((d.cost ? `House saved. ${d.cost} coins of new pieces.` : "House saved.") + (keep.length < B.bodies.length ? ` ${B.bodies.length - keep.length} off the plot left out.` : ""));
      stopBuild(); startBuild();
    } catch (e) { toast(e.message); btn.disabled = false; }
  }

  /* ---------- raid mode ---------- */
  let R = null; // the running raid
  function raidList() {
    const panel = $q(".sg-panel"); panel.appendChild(mk("h3", "", "Raid a cave-mate"));
    panel.appendChild(mk("p", "sg-note", `Fire up to ${cfg.shots} shots from your own roof. Every piece you knock down loots ${cfg.lootPerCoin}× its price from them, a hit on their monster ${cfg.lootHit} more, never more than ${cfg.lootPct}% of their coins. Once a day each.`));
    if (!data.targets.length) panel.appendChild(mk("p", "sg-note", "Nobody else in your cave yet."));
    const ul = mk("ul", "sg-list");
    data.targets.forEach((p) => {
      const li = mk("li"), b = mk("button", "sg-go", p.raidedByMe ? "Raided today" : "Raid");
      li.append(mk("b", "", p.name), mk("span", "", p.house ? `${p.pieces} pieces · raided ${p.raidsToday}/${cfg.raidsPerDay} today` : "No house yet"));
      b.type = "button"; b.disabled = !p.house || p.raidedByMe || p.raidsToday >= cfg.raidsPerDay;
      b.addEventListener("click", () => startRaid(p)); li.appendChild(b); ul.appendChild(li);
    });
    panel.appendChild(ul);
  }
  const standing = (h) => ({ pieces: h.pieces.filter((pc) => !(h.broken || []).includes(pc.id)), mon: h.mon });
  async function startRaid(p) {
    const ammoLeft = Object.keys(cfg.ammo).reduce((n, a) => n + (data.inv[a] || 0), 0);
    if (!ammoLeft) { toast("No ammo. Buy some in the shop."); return show("shop"); }
    let t; try { t = await api(`siege/house?pid=${encodeURIComponent(p.id)}`); } catch (e) { return toast(e.message); }
    if (!t.house) return toast(`${p.name} hasn't built a house yet.`);
    await scene({ target: standing(t.house), from: standing(data.house), owner: t.owner, raider: S.me, weapon: ["cannon", "catapult", "sling"].find((w) => data.inv[w]) || "sling" });
    Object.assign(R, { p, ammo: Object.keys(cfg.ammo).find((a) => data.inv[a] > 0), left: { ...data.inv } });
    raidBar();
  }
  // v91: play a raid on my house again, shot for shot, on the houses as they stood
  async function playReplay(id) {
    let r; try { r = (await api(`siege/replay?id=${encodeURIComponent(id)}`)).raid; } catch (e) { return toast(e.message); }
    await scene({ target: r.scene.to, from: r.scene.from, owner: S.me, raider: { name: r.name, monster: r.monster ?? 0, color: r.color }, weapon: r.weapon });
    Object.assign(R, { rec: r, replay: r.shots.slice().sort((a, b) => a.s - b.s) });
    $q(".sg-bar").replaceChildren(mk("span", "sg-info", `Replay: ${r.name}'s raid on your house`), backBtn("log"));
  }
  const backBtn = (to) => { const b = mk("button", "sg-go", "Back"); b.type = "button"; b.addEventListener("click", () => show(to)); return b; };
  // how high a piece reaches above the ground (its centre plus how far it sticks up at its angle)
  const topOf = (pc) => { const sh = cfg.shapes[pc.s], a = pc.a || 0; return pc.y + (pc.s === "c" ? sh.w / 2 : Math.abs(sh.w / 2 * Math.sin(a)) + Math.abs(sh.h / 2 * Math.cos(a))); };
  // the field: the target house (physics) on the right, the raider's house (scenery) on the left with the launcher on its roof
  async function scene({ target, from, owner, raider, weapon }) {
    stopAll();
    $q(".sg-panel").hidden = true; cv.hidden = false;
    await Promise.all([monImg(raider), monImg(owner)]);
    const engine = M.Engine.create({ enableSleeping: true }), world = engine.world;
    const TX = W - cfg.plot.w - 50, AX = 50;
    const blocks = target.pieces.map((pc) => { const b = makeBody(pc, TX); M.Sleeping.set(b, true); return b; });
    const mon = M.Bodies.circle(TX + target.mon.x, GROUND - target.mon.y, MON_R, { density: 0.002, friction: 0.8, restitution: 0.2, label: "mon" });
    M.Sleeping.set(mon, true);
    M.Composite.add(world, [ground(), ...blocks, mon]);
    const roof = from.pieces.reduce((best, pc) => (!best || topOf(pc) > topOf(best) ? pc : best), null);
    const launch = roof ? [AX + Math.max(40, Math.min(cfg.plot.w - 40, roof.x)), GROUND - topOf(roof) - 34] : [AX + cfg.plot.w / 2, GROUND - 34];
    R = { owner, raider, from, engine, world, blocks, mon, monHit: false, broken: new Set(), shots: [], ball: null, aim: null, done: false, weapon, AX, launch, debris: [], left: {}, step: 0 };
    M.Events.on(engine, "collisionStart", (ev) => ev.pairs.forEach(({ bodyA, bodyB }) => { hurt(bodyA, bodyB); hurt(bodyB, bodyA); }));
    runLoop(() => R && R.engine === engine, tick, (now) => { R.debris = R.debris.filter((d) => (d.t -= 1000 / 30) > 0); drawRaid(now); });
  }
  // one physics step; everything that changes the outcome happens here, counted in steps, so a replay comes out the same
  function tick() {
    if (R.replay && R.replay.length && R.replay[0].s <= R.step) { const sh = R.replay.shift(); launch(sh.ammo, sh.a, sh.p); R.aimShow = { a: sh.a, p: sh.p, until: R.step + 30 }; }
    M.Engine.update(R.engine, STEP); R.step++;
    const b = R.ball;
    if (b) {
      if (b.plugin.bomb && !b.plugin.boom && (b.plugin.touched || R.step - b.plugin.at > FUSE)) boom(b);
      else if (b.position.x > W + 200 || b.position.x < -200 || b.position.y > H + 200) { M.Composite.remove(R.world, b); R.ball = null; }
      else if (!b.plugin.bomb) { // a shot that has come to rest (or been rolling for 10 s) is done: it stays where it lies, and the next one can go
        b.plugin.still = b.isSleeping || b.speed < 0.3 ? (b.plugin.still || 0) + 1 : 0; // a sleeping body keeps its last speed, so check both
        if (b.plugin.still > 45 || R.step - b.plugin.at > 600) R.ball = null;
      }
    }
    if (R.replay && !R.replay.length && !R.ball && !R.endAt) R.endAt = R.step + 240; // 4 s for things to settle
    if (R.endAt && R.step >= R.endAt && !R.done) replayEnd();
  }
  function replayEnd() {
    R.done = true;
    const r = R.rec, again = mk("button", "sg-go", "Watch again"); again.type = "button"; again.addEventListener("click", () => playReplay(r.id));
    $q(".sg-bar").replaceChildren(mk("span", "sg-info", `${r.name}: ${r.broken} ${r.broken === 1 ? "piece" : "pieces"} down${r.hit ? ", hit your monster" : ""}, took ${r.loot} 🪙.`), again, backBtn("log"));
  }
  // damage from a hit: how fast they met, times the other body's weight
  function hurt(a, other) {
    if (!R) return;
    const rel = Math.hypot(a.velocity.x - other.velocity.x, a.velocity.y - other.velocity.y);
    if (a.label === "ball" && other.label !== "ground") a.plugin.touched = true;
    if (a.label === "mon" && rel > 3 && other.label !== "ground") R.monHit = true;
    if (a.label !== "block" || rel < 1.8) return;
    a.plugin.hp -= rel * Math.min(other.isStatic ? a.mass : other.mass, 40) * 2.2;
    if (a.plugin.hp <= 0) breakBlock(a);
  }
  function breakBlock(body) {
    if (!R || R.broken.has(body.plugin.pc.id)) return;
    R.broken.add(body.plugin.pc.id);
    for (let i = 0; i < 8; i++) R.debris.push({ x: body.position.x, y: body.position.y, vx: (Math.random() - 0.5) * 9, vy: -Math.random() * 8, t: 700, m: body.plugin.pc.m });
    M.Composite.remove(R.world, body);
  }
  function boom(b) {
    b.plugin.boom = true;
    const { x, y } = b.position;
    [...R.blocks, R.mon].forEach((o) => {
      if (o.label === "block" && R.broken.has(o.plugin.pc.id)) return;
      const dx = o.position.x - x, dy = o.position.y - y, d = Math.hypot(dx, dy);
      if (d > 170) return;
      const f = (1 - d / 170) * 0.09 * o.mass; M.Sleeping.set(o, false);
      M.Body.applyForce(o, o.position, { x: (dx / (d || 1)) * f, y: (dy / (d || 1)) * f - f * 0.3 });
      if (o.label === "block") { o.plugin.hp -= (1 - d / 170) * 160; if (o.plugin.hp <= 0) breakBlock(o); } else if (d < 120) R.monHit = true;
    });
    R.flash = { x, y, t: performance.now() };
    M.Composite.remove(R.world, b); R.ball = null;
  }
  function raidBar() {
    const bar = $q(".sg-bar"); bar.replaceChildren();
    const ammo = mk("div", "sg-group mats");
    Object.keys(cfg.ammo).forEach((a) => { const b = mk("button", "", AMMO[a].name); b.type = "button"; b.appendChild(mk("small", "", `×${R.left[a] || 0}`)); b.disabled = !(R.left[a] > 0); b.setAttribute("aria-pressed", String(R.ammo === a)); b.addEventListener("click", () => { R.ammo = a; raidBar(); }); ammo.appendChild(b); });
    const info = mk("span", "sg-info", `${WEAPON[R.weapon].name} · shot ${Math.min(R.shots.length + 1, cfg.shots)} of ${cfg.shots} · drag back from the ${R.weapon === "sling" ? "slingshot" : R.weapon} and let go`);
    const fin = mk("button", "sg-go", R.shots.length ? "Finish raid" : "Give up"); fin.type = "button"; fin.addEventListener("click", () => (R.shots.length ? finish() : show("raid")));
    bar.append(ammo, info, fin);
  }
  function launch(ammo, ang, p) {
    const a = AMMO[ammo], sp = WEAPON[R.weapon].speed * p, ball = M.Bodies.circle(R.launch[0], R.launch[1], a.r, { density: a.density, restitution: 0.25, friction: 0.5, label: "ball" });
    ball.plugin = { ammo, bomb: ammo === "bomb", at: R.step };
    M.Composite.add(R.world, ball); M.Body.setVelocity(ball, { x: Math.cos(ang) * sp, y: Math.sin(ang) * sp });
    R.ball = ball;
  }
  function fire(vx, vy, power) {
    if (!R.ammo || !(R.left[R.ammo] > 0) || R.ball || R.shots.length >= cfg.shots) return;
    const shot = { ammo: R.ammo, a: +Math.atan2(vy, vx).toFixed(5), p: +power.toFixed(3), s: R.step };
    launch(shot.ammo, shot.a, shot.p);
    R.left[R.ammo]--; R.shots.push(shot);
    if (!(R.left[R.ammo] > 0)) R.ammo = Object.keys(cfg.ammo).find((x) => R.left[x] > 0) || null;
    raidBar();
    if (R.shots.length >= cfg.shots || !R.ammo) setTimeout(() => R && !R.done && finish(), 4200);
  }
  function drawRaid(now) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    sky();
    R.from.pieces.forEach((pc) => pieceArt(pc.m, pc.s, R.AX + pc.x, GROUND - pc.y, pc.a || 0));
    monArt(R.raider, R.AX + R.from.mon.x, GROUND - R.from.mon.y);
    if (R.aimShow && R.step < R.aimShow.until) { // a replay: show the pull for a moment
      const d = R.aimShow.p * 150, px = R.launch[0] - Math.cos(R.aimShow.a) * d, py = R.launch[1] - Math.sin(R.aimShow.a) * d;
      g.strokeStyle = "#6b3e1f"; g.lineWidth = 5; g.beginPath(); g.moveTo(R.launch[0] - 14, R.launch[1] - 22); g.lineTo(px, py); g.lineTo(R.launch[0] + 14, R.launch[1] - 22); g.stroke();
    }
    launcherArt(R.launch[0], R.launch[1], R.weapon);
    R.blocks.forEach((b) => { if (!R.broken.has(b.plugin.pc.id)) pieceArt(b.plugin.pc.m, b.plugin.pc.s, b.position.x, b.position.y, b.angle, b.plugin.hp / b.plugin.max); });
    monArt(R.owner, R.mon.position.x, R.mon.position.y, R.monHit);
    R.debris.forEach((d) => { d.x += d.vx; d.y += d.vy; d.vy += 0.5; g.fillStyle = MAT[d.m].fill; g.fillRect(d.x - 5, d.y - 5, 10, 10); });
    if (R.ball) { const a = AMMO[R.ball.plugin.ammo]; g.fillStyle = a.color; g.beginPath(); g.arc(R.ball.position.x, R.ball.position.y, a.r, 0, 7); g.fill(); g.strokeStyle = "#1d2b25"; g.lineWidth = 3; g.stroke();
      if (R.ball.plugin.bomb) { g.strokeStyle = "#ffb703"; g.beginPath(); g.moveTo(R.ball.position.x, R.ball.position.y - a.r); g.lineTo(R.ball.position.x + 6, R.ball.position.y - a.r - 10); g.stroke(); } }
    if (R.flash && now - R.flash.t < 350) { const k = (now - R.flash.t) / 350; g.fillStyle = `rgba(255,190,60,${1 - k})`; g.beginPath(); g.arc(R.flash.x, R.flash.y, 60 + 120 * k, 0, 7); g.fill(); }
    if (R.aim) { // the pull, and dots showing where it goes
      const [vx, vy] = R.aim.v; g.fillStyle = "rgba(29,43,37,.55)";
      let x = R.launch[0], y = R.launch[1], ux = vx, uy = vy;
      for (let i = 0; i < 26; i++) { for (let s = 0; s < 3; s++) { x += ux; y += uy; uy += 0.27; } g.beginPath(); g.arc(x, y, 5 - i * 0.12, 0, 7); g.fill(); }
      g.strokeStyle = "#6b3e1f"; g.lineWidth = 5; g.beginPath(); g.moveTo(R.launch[0] - 14, R.launch[1] - 22); g.lineTo(R.aim.p[0], R.aim.p[1]); g.lineTo(R.launch[0] + 14, R.launch[1] - 22); g.stroke();
      if (R.ammo) { g.fillStyle = AMMO[R.ammo].color; g.beginPath(); g.arc(R.aim.p[0], R.aim.p[1], AMMO[R.ammo].r, 0, 7); g.fill(); }
    }
    g.font = "700 26px 'Barlow Semi Condensed',sans-serif"; g.fillStyle = "#1d2b25"; g.textAlign = "right";
    g.fillText(`${R.rec ? `Replay · ${R.raider.name} → your house` : `${R.owner.name}'s house`} · ${R.broken.size} pieces down${R.monHit ? " · monster hit!" : ""}`, W - 40, 52);
  }
  function launcherArt(x, y, w) {
    g.save(); g.translate(x, y); g.strokeStyle = "#1d2b25"; g.lineWidth = 4;
    if (w === "cannon") { g.fillStyle = "#3b4148"; g.save(); g.rotate(-0.5); g.fillRect(-10, -18, 70, 36); g.strokeRect(-10, -18, 70, 36); g.restore(); g.fillStyle = "#8a5a2b"; g.beginPath(); g.arc(0, 16, 20, 0, 7); g.fill(); g.stroke(); }
    else if (w === "catapult") { g.fillStyle = "#a0662f"; g.fillRect(-40, 14, 80, 16); g.strokeRect(-40, 14, 80, 16); g.save(); g.rotate(-0.7); g.fillRect(-6, -60, 12, 76); g.strokeRect(-6, -60, 12, 76); g.restore(); }
    else { g.strokeStyle = "#6b3e1f"; g.lineWidth = 9; g.beginPath(); g.moveTo(0, 34); g.lineTo(0, 4); g.lineTo(-14, -22); g.moveTo(0, 4); g.lineTo(14, -22); g.stroke(); }
    g.restore();
  }
  function onPointer(kind, e) {
    if (!root || root.hidden) return;
    const pt = toWorld(e);
    if (view === "build") { if (B) buildPointer(kind, pt); return; }
    if (!R || R.done || R.replay) return;
    const [lx, ly] = R.launch, max = 150;
    if (kind === "down" && Math.hypot(pt[0] - lx, pt[1] - ly) < 160 && !R.ball && R.ammo) { R.aim = { p: [lx, ly], v: [0, 0] }; e.preventDefault(); }
    else if (kind === "move" && R.aim) {
      let dx = pt[0] - lx, dy = pt[1] - ly; const d = Math.hypot(dx, dy); if (d > max) { dx *= max / d; dy *= max / d; }
      const power = Math.min(1, d / max), sp = WEAPON[R.weapon].speed * power;
      R.aim = { p: [lx + dx, ly + dy], v: [(-dx / (Math.hypot(dx, dy) || 1)) * sp, (-dy / (Math.hypot(dx, dy) || 1)) * sp], power };
    } else if (kind === "up" && R.aim) { const a = R.aim; R.aim = null; if (a.power > 0.12) fire(a.v[0], a.v[1], +a.power.toFixed(2)); }
  }
  async function finish() {
    if (!R || R.done) return; R.done = true;
    // anything knocked well out of place (moved over 1.5 blocks or turned more than ~50°) counts as down, like the pieces that broke
    R.blocks.forEach((b) => { const p = b.plugin, da = Math.abs(((b.angle - p.a0) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
      if (!R.broken.has(p.pc.id) && (Math.hypot(b.position.x - p.x0, b.position.y - p.y0) > 66 || da > 0.9)) R.broken.add(p.pc.id); });
    const raid = R, bar = $q(".sg-bar"); bar.replaceChildren(mk("span", "sg-info", "Counting the damage…"));
    try {
      const d = await api("siege/raid", { to: raid.p.id, weapon: raid.weapon, shots: raid.shots, broken: [...raid.broken], hit: raid.monHit });
      const s = await api("siege"); data = s; S.me.coins = s.coins; renderCoins(); coins();
      bar.replaceChildren(mk("span", "sg-info", `💥 ${d.broken.length} pieces down${d.hit ? ", monster hit" : ""}. You looted ${d.loot} coins from ${raid.owner.name}!`));
    } catch (e) { bar.replaceChildren(mk("span", "sg-info", e.message)); }
    bar.appendChild(backBtn("raid"));
  }
  function stopRaid() { if (R) { M.Events.off(R.engine); M.Engine.clear(R.engine); R = null; } }

  /* ---------- the shop and the raid log ---------- */
  function shop() {
    const panel = $q(".sg-panel");
    panel.appendChild(mk("h3", "", "Shop"));
    const grid = mk("div", "sg-shop");
    const item = (key, name, desc, price, owned, buyN) => {
      const d = mk("div", "sg-item"); d.append(mk("b", "", name), mk("span", "", desc), mk("em", "", owned));
      buyN.forEach((n) => { const b = mk("button", "", price * n ? `${n > 1 ? n + " for " : ""}${price * n} 🪙` : "Free"); b.type = "button";
        if (key in cfg.weapons && data.inv[key]) { b.disabled = true; b.textContent = "Yours"; }
        b.addEventListener("click", () => buy(b, key, n, price * n)); d.appendChild(b); });
      grid.appendChild(d);
    };
    item("catapult", "Catapult", "Throws harder than the slingshot.", cfg.weapons.catapult, data.inv.catapult ? "Owned" : "", [1]);
    item("cannon", "Cannon", "The hardest shots of all.", cfg.weapons.cannon, data.inv.cannon ? "Owned" : "", [1]);
    item("pebble", "Pebble", "Small and cheap. Good for glass.", cfg.ammo.pebble, `You have ${data.inv.pebble || 0}`, [1, 10]);
    item("boulder", "Boulder", "Heavy. Knocks down wood and stone.", cfg.ammo.boulder, `You have ${data.inv.boulder || 0}`, [1, 5]);
    item("bomb", "Bomb", "Blows up everything close by.", cfg.ammo.bomb, `You have ${data.inv.bomb || 0}`, [1, 3]);
    panel.appendChild(grid);
  }
  async function buy(btn, item, n, price) {
    if (!btn.classList.contains("ask")) { btn.classList.add("ask"); btn._txt = btn.textContent; btn.textContent = `Buy for ${price}?`; clearTimeout(btn._t); btn._t = setTimeout(() => { btn.classList.remove("ask"); btn.textContent = btn._txt; }, 3500); return; }
    clearTimeout(btn._t); btn.disabled = true;
    try { const d = await api("siege/buy", { item, n }); data.inv = d.inv; S.me.coins = d.coins; renderCoins(); coins(); toast("Bought!"); show("shop"); }
    catch (e) { toast(e.message); btn.disabled = false; btn.classList.remove("ask"); btn.textContent = btn._txt; }
  }
  function raidLog() {
    const panel = $q(".sg-panel"); panel.appendChild(mk("h3", "", "Who raided my house"));
    if (!data.raids.length) { panel.appendChild(mk("p", "sg-note", "Nobody yet. Build it strong!")); return; }
    const ul = mk("ul", "sg-list");
    data.raids.forEach((r) => { const li = mk("li"), dt = new Date(r.at);
      li.append(mk("b", "", r.name), mk("span", "", `${dt.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} · ${r.broken} pieces down${r.hit ? " · hit your monster" : ""} · took ${r.loot} 🪙`));
      if (r.replay) { const w = mk("button", "sg-go", "▶ Watch"); w.type = "button"; w.addEventListener("click", () => playReplay(r.id)); li.appendChild(w); }
      ul.appendChild(li); });
    panel.appendChild(ul);
    if (data.house.broken.length) { const b = mk("button", "sg-go", `Rebuild ${data.house.broken.length} pieces`); b.type = "button"; b.addEventListener("click", () => show("build")); panel.appendChild(b); }
  }

  window.SIEGE_GAME = { open };
})();
