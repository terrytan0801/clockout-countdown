/* Siege (v90-94): build a house from wood, stone and glass; raid cave-mates' houses from your own house.
   v92: building is free-form under gravity (Matter.js). v93: textured pieces and a painted backdrop.
   v94: big weapons you place in your house (slingshot, cannon, mortar, ballista, rocket launcher, giant fan, magnet),
   shared ammo that's all bought (stone, iron ball, bomb, fire pot, cluster shot, ZUPPER ZAP from the sky), and a raid
   leaves the house as it fell: rubble stays until the owner taps it away.
   Loaded on first open, with Matter.js (public/vendor). Uses the app's api, S, toast, renderCoins, monImage.
   Landscape only: on a phone held upright the whole game is turned sideways, and taps are turned back. */
(function () {
  "use strict";
  const M = window.Matter;
  const W = 1600, H = 900, GROUND = 800, STEP = 1000 / 60, FUSE = 156, GRAV = 0.001; // fixed physics steps; a bomb goes off 156 steps after it's thrown
  const MAT = {
    wood: { fill: "#c8894a", dark: "#8a5a2b", line: "#4a2f17", hp: 60, density: 0.002, friction: 0.7, rest: 0.05, name: "Wood" },
    stone: { fill: "#9aa3ad", dark: "#6c7680", line: "#3b4148", hp: 220, density: 0.006, friction: 0.8, rest: 0.02, name: "Stone" },
    glass: { fill: "rgba(170,220,255,.62)", dark: "rgba(120,180,230,.8)", line: "#4d7fae", hp: 18, density: 0.0015, friction: 0.3, rest: 0.1, name: "Glass" },
    weapon: { fill: "#5b5f66", line: "#22252b", hp: 320, density: 0.004, friction: 0.8, rest: 0.05, name: "Weapon" },
  };
  const SHAPE_NAME = { b: "Block", p: "Plank", l: "Beam", t: "Triangle", c: "Log" };
  // how each weapon fires: speed at full pull, damage multiplier, how much of gravity it cancels (lift: 1 = flies straight for `liftFor` steps)
  const WEAPON = {
    sling: { name: "Slingshot", speed: 24, dmg: 1, desc: "Free. Pull back and let go." },
    cannon: { name: "Cannon", speed: 37, dmg: 1.5, lift: 0.15, desc: "Fast, nearly flat shots that punch through walls." },
    mortar: { name: "Mortar", speed: 29, dmg: 1.3, steep: true, desc: "Lobs shells high so they drop onto roofs from above." },
    ballista: { name: "Ballista", speed: 34, dmg: 2, lift: 0.55, desc: "A giant crossbow. Its shots fly flat and hit very hard." },
    rocket: { name: "Rocket launcher", speed: 30, dmg: 1.2, lift: 1, liftFor: 110, boom: 0.7, desc: "Shots fly straight, then explode on impact." },
    fan: { name: "Giant fan", once: true, desc: "Once a raid: a storm blows across their house. Glass and wood slide and tip." },
    magnet: { name: "Magnet", once: true, desc: "Once a raid: yanks their stone pieces toward you." },
  };
  const AMMO = {
    stone: { r: 13, density: 0.006, color: "#8a8178", name: "Stone", desc: "Cheap and light." },
    iron: { r: 17, density: 0.025, color: "#3c4148", name: "Iron ball", desc: "Very heavy. Smashes stone." },
    bomb: { r: 17, density: 0.008, color: "#22252b", name: "Bomb", desc: "Explodes on impact." },
    fire: { r: 15, density: 0.005, color: "#b5532e", name: "Fire pot", desc: "Sets nearby wood on fire; it burns away." },
    cluster: { r: 16, density: 0.007, color: "#6f6a62", name: "Cluster", desc: "Tap while it flies: it splits into three." },
    zap: { name: "ZUPPER ZAP", desc: "Tap their house: lightning strikes from the sky." },
  };
  const MON_R = 19;
  let cfg = null, data = null, view = "build", root = null, cv = null, g = null, raf = 0, monImgs = {};
  const $q = (sel) => root.querySelector(sel);
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const rid = () => Math.random().toString(36).slice(2, 8);
  const isWeapon = (pc) => pc.m === "weapon", isRubble = (pc) => pc.s === "r";
  const dims = (pc) => (isWeapon(pc) ? cfg.weapons[pc.s] : cfg.shapes[pc.s]);
  const costOf = (pc) => (isWeapon(pc) || isRubble(pc) ? 0 : cfg.mats[pc.m] * cfg.shapes[pc.s].u); // what placing it costs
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

  /* ---------- pieces: one physics body and one drawing for each kind ---------- */
  const triVerts = (sh) => [{ x: -sh.w / 2, y: sh.h / 3 }, { x: sh.w / 2, y: sh.h / 3 }, { x: 0, y: -2 * sh.h / 3 }]; // around the centroid
  // a piece's body at plot position (pc.x, pc.y) of a plot whose left edge is at x0
  function makeBody(pc, x0) {
    const sh = dims(pc), m = MAT[pc.m], x = x0 + pc.x, y = GROUND - pc.y;
    const o = { density: m.density, friction: m.friction, restitution: m.rest, label: isRubble(pc) ? "rubble" : "block" };
    const b = pc.s === "c" ? M.Bodies.circle(x, y, sh.w / 2, o) : pc.s === "t" ? M.Bodies.fromVertices(x, y, [triVerts(sh)], o) : M.Bodies.rectangle(x, y, sh.w, sh.h, o);
    if (pc.s === "t") M.Body.setPosition(b, { x, y }); // fromVertices recentres on the centroid; put it back where it was saved
    if (pc.a) M.Body.setAngle(b, pc.a);
    const u = isWeapon(pc) ? 1 : (cfg.shapes[pc.s].u || 1);
    b.plugin = { pc, hp: m.hp * u, max: m.hp * u, x0: x, y0: y, a0: pc.a || 0 };
    return b;
  }
  const PAD = 4, SPR = {};
  const seeded = (n) => () => { n = (n * 16807) % 2147483647; return n / 2147483647; };
  function shapePath(c, s, sh) {
    c.beginPath();
    if (s === "c") c.arc(0, 0, sh.w / 2, 0, Math.PI * 2);
    else if (s === "t") { const v = triVerts(sh); c.moveTo(v[0].x, v[0].y); c.lineTo(v[1].x, v[1].y); c.lineTo(v[2].x, v[2].y); c.closePath(); }
    else c.rect(-sh.w / 2, -sh.h / 2, sh.w, sh.h);
  }
  // v94: the weapons, drawn big, centred in their w x h box (facing right, toward the enemy)
  function weaponArt(c, s, w, h) {
    const O = "#1d2b25", wood = "#a8692f", woodD = "#7a4a1f", iron = "#3b4148", ironL = "#6c7680";
    const line = (fill, path) => { c.fillStyle = fill; c.beginPath(); path(); c.fill(); c.strokeStyle = O; c.lineWidth = 2.6; c.lineJoin = "round"; c.stroke(); };
    const wheel = (x, y, r) => { line(woodD, () => c.arc(x, y, r, 0, 7)); c.strokeStyle = "#e0b070"; c.lineWidth = 2; for (let i = 0; i < 6; i++) { const t = i * Math.PI / 3; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(t) * r * 0.8, y + Math.sin(t) * r * 0.8); c.stroke(); } line(iron, () => c.arc(x, y, r * 0.25, 0, 7)); };
    if (s === "sling") {
      line(woodD, () => c.rect(-w / 2, h / 2 - 12, w, 12));
      c.strokeStyle = O; c.lineWidth = 11; c.lineCap = "round"; c.beginPath(); c.moveTo(0, h / 2 - 12); c.lineTo(0, -4); c.lineTo(-15, -h / 2 + 6); c.moveTo(0, -4); c.lineTo(15, -h / 2 + 6); c.stroke();
      c.strokeStyle = wood; c.lineWidth = 7; c.stroke();
      c.strokeStyle = "#5a2d1a"; c.lineWidth = 3; c.beginPath(); c.moveTo(-15, -h / 2 + 6); c.quadraticCurveTo(0, -h / 2 + 18, 15, -h / 2 + 6); c.stroke();
    } else if (s === "cannon") {
      line(woodD, () => { c.moveTo(-w / 2 + 6, h / 2 - 8); c.lineTo(w / 2 - 30, h / 2 - 8); c.lineTo(w / 2 - 40, 0); c.lineTo(-w / 2 + 18, -4); c.closePath(); });
      c.save(); c.rotate(-0.22); const bg = c.createLinearGradient(0, -14, 0, 14); bg.addColorStop(0, ironL); bg.addColorStop(0.5, iron); bg.addColorStop(1, "#1d2025");
      c.fillStyle = bg; c.beginPath(); c.moveTo(-w / 2 + 4, -16); c.lineTo(w / 2 - 4, -11); c.lineTo(w / 2 - 4, 11); c.lineTo(-w / 2 + 4, 16); c.closePath(); c.fill(); c.strokeStyle = O; c.lineWidth = 2.6; c.stroke();
      line(iron, () => c.rect(w / 2 - 10, -14, 8, 28)); line(iron, () => c.arc(-w / 2 + 4, 0, 9, 0, 7)); c.restore();
      wheel(-w / 2 + 26, h / 2 - 10, 14); wheel(w / 2 - 36, h / 2 - 10, 12);
    } else if (s === "mortar") {
      line(iron, () => c.rect(-w / 2 + 4, h / 2 - 12, w - 8, 12));
      c.save(); c.translate(0, h / 2 - 14); c.rotate(-1.05); const bg = c.createLinearGradient(0, -18, 0, 18); bg.addColorStop(0, ironL); bg.addColorStop(1, "#22252b");
      c.fillStyle = bg; c.beginPath(); c.moveTo(-6, -17); c.lineTo(40, -20); c.lineTo(40, 20); c.lineTo(-6, 17); c.closePath(); c.fill(); c.strokeStyle = O; c.lineWidth = 2.6; c.stroke();
      line("#1d2025", () => c.ellipse(40, 0, 5, 20, 0, 0, 7)); c.restore();
      line(woodD, () => { c.moveTo(-w / 2 + 10, h / 2 - 12); c.lineTo(-8, -4); c.lineTo(0, -4); c.lineTo(-w / 2 + 22, h / 2 - 12); c.closePath(); });
    } else if (s === "ballista") {
      line(woodD, () => c.rect(-w / 2 + 10, h / 2 - 10, w - 20, 10));
      line(wood, () => { c.moveTo(-w / 2 + 4, -6); c.lineTo(w / 2 - 8, -10); c.lineTo(w / 2 - 8, -2); c.lineTo(-w / 2 + 4, 4); c.closePath(); });
      line(woodD, () => { c.moveTo(-10, 0); c.lineTo(0, h / 2 - 10); c.lineTo(10, h / 2 - 10); c.lineTo(0, 0); c.closePath(); });
      c.strokeStyle = O; c.lineWidth = 7; c.beginPath(); c.moveTo(w / 2 - 30, -6); c.quadraticCurveTo(w / 2 - 12, -h / 2 - 2, w / 2 - 44, -h / 2 + 2); c.moveTo(w / 2 - 30, -6); c.quadraticCurveTo(w / 2 - 12, h / 2 - 6, w / 2 - 44, h / 2 - 10); c.stroke();
      c.strokeStyle = wood; c.lineWidth = 4; c.stroke();
      c.strokeStyle = "#e9e2d2"; c.lineWidth = 1.6; c.beginPath(); c.moveTo(w / 2 - 44, -h / 2 + 2); c.lineTo(-w / 2 + 14, -4); c.lineTo(w / 2 - 44, h / 2 - 10); c.stroke();
      line("#d9d2c0", () => c.rect(-w / 2 + 14, -7, w - 30, 4)); line(ironL, () => { c.moveTo(w / 2 - 16, -10); c.lineTo(w / 2 - 2, -5); c.lineTo(w / 2 - 16, 0); c.closePath(); });
    } else if (s === "rocket") {
      line(iron, () => { c.moveTo(-14, h / 2); c.lineTo(0, 4); c.lineTo(14, h / 2); c.lineTo(8, h / 2); c.lineTo(0, 12); c.lineTo(-8, h / 2); c.closePath(); });
      c.save(); c.rotate(-0.15);
      line("#4f6b3a", () => c.rect(-w / 2 + 2, -15, w - 22, 26));
      line("#3b5229", () => c.rect(-w / 2 + 2, -15, 10, 26)); line("#3b5229", () => c.rect(w / 2 - 34, -15, 8, 26));
      line("#e5383b", () => { c.moveTo(w / 2 - 20, -10); c.lineTo(w / 2 - 2, -2); c.lineTo(w / 2 - 20, 6); c.closePath(); });
      c.fillStyle = "#ffd34d"; c.font = "900 10px sans-serif"; c.fillText("☢", -w / 2 + 30, 2); c.restore();
    } else if (s === "fan") {
      line(iron, () => c.rect(-10, h / 2 - 14, 20, 14)); line(ironL, () => c.rect(-w / 2 + 6, h / 2 - 6, w - 12, 6));
      const r = Math.min(w, h) / 2 - 8; line("#cfd8e6", () => c.arc(0, -6, r, 0, 7));
      for (let i = 0; i < 4; i++) { c.save(); c.translate(0, -6); c.rotate(i * Math.PI / 2 + 0.3); line("#3f78c9", () => c.ellipse(r * 0.45, 0, r * 0.45, r * 0.2, 0.3, 0, 7)); c.restore(); }
      line(iron, () => c.arc(0, -6, 6, 0, 7));
      c.strokeStyle = "rgba(29,43,37,.6)"; c.lineWidth = 1.5; for (let i = -r + 6; i < r; i += 8) { c.beginPath(); c.moveTo(i, -6 - Math.sqrt(Math.max(0, r * r - i * i))); c.lineTo(i, -6 + Math.sqrt(Math.max(0, r * r - i * i))); c.stroke(); }
    } else if (s === "magnet") {
      line(iron, () => c.rect(-w / 2 + 8, h / 2 - 10, w - 16, 10)); line(woodD, () => c.rect(-5, 6, 10, h / 2 - 16));
      c.save(); c.translate(0, -8);
      c.strokeStyle = O; c.lineWidth = 26; c.lineCap = "butt"; c.beginPath(); c.arc(0, 0, 22, Math.PI * 0.15, Math.PI * 1.85, true); c.stroke();
      c.strokeStyle = "#d62828"; c.lineWidth = 20; c.stroke();
      line("#dfe5ea", () => c.rect(14, -32, 18, 14)); line("#dfe5ea", () => c.rect(14, 18, 18, 14)); c.restore();
    }
  }
  function sprite(m, s) {
    const key = m + s; if (SPR[key]) return SPR[key];
    const sh = m === "weapon" ? cfg.weapons[s] : cfg.shapes[s], w = sh.w, h = sh.h, k = 2, can = document.createElement("canvas");
    can.width = (w + PAD * 2) * k; can.height = (h + PAD * 2) * k;
    const c = can.getContext("2d"), r = seeded(m.length * 977 + s.charCodeAt(0) * 131 + 7);
    c.scale(k, k); c.translate(w / 2 + PAD, h / 2 + PAD);
    if (m === "weapon") { weaponArt(c, s, w, h); return (SPR[key] = can); }
    if (s === "r") { // rubble: a broken chunk of the material
      c.beginPath(); c.moveTo(-w / 2, h / 2); c.lineTo(-w / 2 + 4, -h / 2 + 3); c.lineTo(-2, -h / 2); c.lineTo(w / 2 - 3, -h / 2 + 5); c.lineTo(w / 2, h / 2); c.closePath();
      c.fillStyle = m === "glass" ? "rgba(170,220,255,.7)" : m === "stone" ? "#a2aab2" : "#b77a40"; c.fill();
      c.strokeStyle = MAT[m].line; c.lineWidth = 2.2; c.lineJoin = "round"; c.stroke();
      c.strokeStyle = "rgba(0,0,0,.25)"; c.lineWidth = 1.2; c.beginPath(); c.moveTo(-w / 4, -h / 2 + 3); c.lineTo(-w / 8, h / 2); c.moveTo(w / 6, -h / 2 + 3); c.lineTo(w / 4, 2); c.stroke();
      return (SPR[key] = can);
    }
    shapePath(c, s, sh); c.save(); c.clip();
    if (m === "wood" && s === "c") { // a log seen end-on: bark, then the cut with its rings
      c.fillStyle = "#6b4423"; c.fillRect(-w, -h, w * 2, h * 2);
      for (let a = 0; a < 18; a++) { const t = (a / 18) * Math.PI * 2; c.strokeStyle = "rgba(40,22,10,.55)"; c.lineWidth = 1.5; c.beginPath(); c.moveTo(Math.cos(t) * w * 0.38, Math.sin(t) * w * 0.38); c.lineTo(Math.cos(t) * w * 0.5, Math.sin(t) * w * 0.5); c.stroke(); }
      const cut = c.createRadialGradient(-3, -3, 1, 0, 0, w * 0.38); cut.addColorStop(0, "#f1cf95"); cut.addColorStop(1, "#d39b5c");
      c.fillStyle = cut; c.beginPath(); c.arc(0, 0, w * 0.38, 0, 7); c.fill();
      c.strokeStyle = "rgba(140,88,40,.55)"; c.lineWidth = 1.2; [0.3, 0.22, 0.14, 0.07].forEach((f) => { c.beginPath(); c.arc(0.5, 0.5, w * f, 0, 7); c.stroke(); });
      c.strokeStyle = "rgba(90,50,20,.6)"; c.beginPath(); c.moveTo(0, 0); c.lineTo(w * 0.3, -w * 0.08); c.stroke();
    } else if (m === "wood") { // boards with grain, a knot or two, and nails at the ends
      const g1 = c.createLinearGradient(0, -h / 2, 0, h / 2); g1.addColorStop(0, "#e2ab6c"); g1.addColorStop(1, "#b9793f");
      c.fillStyle = g1; c.fillRect(-w / 2 - 2, -h / 2 - 2, w + 4, h + 4);
      const boards = h >= 40 ? 2 : 1, bh = h / boards;
      for (let bi = 0; bi < boards; bi++) {
        const y0 = -h / 2 + bi * bh;
        for (let l = 0; l < 4; l++) { const yy = y0 + bh * (0.2 + 0.2 * l) + (r() - 0.5) * 2; c.strokeStyle = `rgba(110,62,25,${0.22 + r() * 0.2})`; c.lineWidth = 1.1;
          c.beginPath(); c.moveTo(-w / 2, yy); for (let x = -w / 2; x <= w / 2; x += 11) c.lineTo(x, yy + Math.sin(x / 9 + l + bi) * 1.4); c.stroke(); }
        if (w > 60 || r() > 0.4) { const kx = (r() - 0.5) * (w - 24), ky = y0 + bh / 2; c.fillStyle = "rgba(120,70,30,.6)"; c.beginPath(); c.ellipse(kx, ky, 4.5, 2.6, 0, 0, 7); c.fill(); c.strokeStyle = "rgba(90,50,20,.5)"; c.beginPath(); c.ellipse(kx, ky, 7, 4, 0, 0, 7); c.stroke(); }
        if (bi) { c.strokeStyle = "rgba(70,40,15,.7)"; c.lineWidth = 1.5; c.beginPath(); c.moveTo(-w / 2, y0); c.lineTo(w / 2, y0); c.stroke(); }
      }
      if (s !== "t") [-w / 2 + 6, w / 2 - 6].forEach((x) => { for (let bi = 0; bi < boards; bi++) { c.fillStyle = "#4a3a2c"; c.beginPath(); c.arc(x, -h / 2 + bh * (bi + 0.5), 1.7, 0, 7); c.fill(); } });
    } else if (m === "stone") { // bricks in courses, each a slightly different grey, with mortar
      c.fillStyle = "#c9ced3"; c.fillRect(-w / 2 - 2, -h / 2 - 2, w + 4, h + 4);
      const ch = s === "c" ? w / 3 : Math.min(22, h), bw = 44;
      for (let row = 0, y = -h / 2 - (s === "c" ? 2 : 0); y < h / 2 + 2; row++, y += ch) {
        for (let x = -w / 2 - (row % 2 ? bw / 2 : 0); x < w / 2; x += bw) {
          const v = 150 + Math.floor(r() * 30), gr = c.createLinearGradient(0, y, 0, y + ch);
          gr.addColorStop(0, `rgb(${v + 14},${v + 18},${v + 22})`); gr.addColorStop(1, `rgb(${v - 18},${v - 14},${v - 10})`);
          c.fillStyle = gr; c.fillRect(x + 1.5, y + 1.5, bw - 3, ch - 3);
          c.fillStyle = "rgba(255,255,255,.35)"; c.fillRect(x + 1.5, y + 1.5, bw - 3, 1.5);
          for (let d = 0; d < 5; d++) { c.fillStyle = `rgba(60,66,72,${0.15 + r() * 0.25})`; c.fillRect(x + 3 + r() * (bw - 8), y + 3 + r() * (ch - 7), 1.6, 1.6); }
        }
      }
    } else { // glass: a cool, see-through pane with two streaks of shine
      const g1 = c.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2); g1.addColorStop(0, "rgba(205,238,255,.55)"); g1.addColorStop(1, "rgba(120,185,235,.62)");
      c.fillStyle = g1; c.fillRect(-w / 2 - 2, -h / 2 - 2, w + 4, h + 4);
      c.strokeStyle = "rgba(255,255,255,.75)"; c.lineWidth = 3;
      c.beginPath(); c.moveTo(-w / 2 + w * 0.15, h / 2); c.lineTo(-w / 2 + w * 0.15 + h * 0.6, -h / 2); c.stroke();
      c.lineWidth = 1.6; c.beginPath(); c.moveTo(-w / 2 + w * 0.15 + 8, h / 2); c.lineTo(-w / 2 + w * 0.15 + 8 + h * 0.6, -h / 2); c.stroke();
      c.fillStyle = "rgba(255,255,255,.55)"; c.beginPath(); c.arc(w / 2 - 7, -h / 2 + 6, 2.2, 0, 7); c.fill();
    }
    const bev = c.createLinearGradient(0, -h / 2, 0, h / 2); bev.addColorStop(0, "rgba(255,255,255,.28)"); bev.addColorStop(0.18, "rgba(255,255,255,0)"); bev.addColorStop(0.8, "rgba(0,0,0,0)"); bev.addColorStop(1, "rgba(0,0,0,.22)");
    c.fillStyle = bev; c.fillRect(-w / 2 - 2, -h / 2 - 2, w + 4, h + 4);
    c.restore();
    shapePath(c, s, sh); c.strokeStyle = MAT[m].line; c.lineWidth = 2.6; c.lineJoin = "round"; c.stroke();
    if (m === "glass") { shapePath(c, s, sh); c.strokeStyle = "rgba(255,255,255,.5)"; c.lineWidth = 1; c.stroke(); }
    return (SPR[key] = can);
  }
  // cracks that grow as a piece is hurt, the same for the same piece every time
  function cracks(sh, hp, id) {
    const r = seeded([...String(id)].reduce((n, ch) => n * 31 + ch.charCodeAt(0), 7) % 2147483646 + 1), n = hp < 0.33 ? 3 : 1;
    g.strokeStyle = "rgba(25,20,15,.75)"; g.lineWidth = 1.8; g.lineJoin = "round";
    for (let i = 0; i < n; i++) {
      let x = (r() - 0.5) * sh.w * 0.6, y = -sh.h / 2, a = Math.PI / 2 + (r() - 0.5) * 0.8;
      g.beginPath(); g.moveTo(x, y);
      for (let st = 0; st < 5; st++) { x += Math.cos(a) * sh.h / 5 * 1.1; y += Math.sin(a) * sh.h / 5 * 1.1; a += (r() - 0.5) * 1.1; g.lineTo(x, y); if (st === 2) { const bx = x, by = y; g.moveTo(bx, by); g.lineTo(bx + (r() - 0.5) * 14, by + 6 + r() * 6); g.moveTo(bx, by); } }
      g.stroke();
    }
    g.fillStyle = `rgba(30,20,10,${(1 - hp) * 0.18})`; g.fillRect(-sh.w, -sh.h, sh.w * 2, sh.h * 2); // hurt pieces darken (clipped to the piece)
  }
  // a piece drawn at its centre (x, y), angle a; hp 0..1 shows cracks; mark: "sel" yellow ring, "out" red (off the plot); burn: flames
  function pieceArt(pc, x, y, a, hp = 1, mark = "", burn = 0) {
    const sh = dims(pc), s = isWeapon(pc) ? "b" : pc.s;
    g.save(); g.translate(x, y); g.rotate(a);
    g.drawImage(sprite(pc.m, pc.s), -sh.w / 2 - PAD, -sh.h / 2 - PAD, sh.w + PAD * 2, sh.h + PAD * 2);
    if (hp < 0.66 && !isRubble(pc)) { g.save(); shapePath(g, s, sh); g.clip(); cracks(sh, hp, pc.id); g.restore(); }
    if (burn) { for (let i = 0; i < 4; i++) { const fx = (i / 3 - 0.5) * sh.w * 0.8, t = performance.now() / 90 + i * 2, fh = 14 + 8 * Math.sin(t);
      g.fillStyle = i % 2 ? "rgba(255,183,3,.9)" : "rgba(230,80,30,.85)"; g.beginPath(); g.moveTo(fx - 7, -sh.h / 2 + 4); g.quadraticCurveTo(fx - 4, -sh.h / 2 - fh * 0.6, fx, -sh.h / 2 - fh); g.quadraticCurveTo(fx + 4, -sh.h / 2 - fh * 0.6, fx + 7, -sh.h / 2 + 4); g.fill(); } }
    if (mark) { shapePath(g, s, sh); g.lineWidth = mark === "out" ? 5 : 6; g.strokeStyle = mark === "out" ? "#e5383b" : "#ffd34d"; if (mark === "sel") g.setLineDash([10, 6]); g.stroke(); }
    g.restore();
  }
  // a soft shadow on the grass under anything near the ground
  function shadowOf(x, y, w) { const d = GROUND - y; if (d > 90 || d < -10) return; g.fillStyle = `rgba(30,45,20,${0.22 * (1 - Math.max(0, d) / 90)})`; g.beginPath(); g.ellipse(x, GROUND + 3, w * 0.55, 6, 0, 0, 7); g.fill(); }
  function monArt(p, x, y, ouch = false, mark = "") {
    const im = monImgs[p.monster + "|" + p.color], r = MON_R;
    if (mark === "sel") { g.strokeStyle = "#ffd34d"; g.lineWidth = 5; g.setLineDash([8, 6]); g.beginPath(); g.arc(x, y, r + 8, 0, 7); g.stroke(); g.setLineDash([]); }
    if (im) { g.save(); g.translate(x, y); if (ouch) g.rotate(Math.sin(performance.now() / 60) * 0.2); g.drawImage(im, -r * 1.3, -r * 1.45, r * 2.6, r * 2.6); g.restore(); }
    else { g.fillStyle = colorHex(p.color); g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    if (ouch) { g.font = "900 26px sans-serif"; g.fillStyle = "#c62828"; g.textAlign = "center"; g.fillText("OUCH!", x, y - r - 16); }
  }
  const colorHex = (c) => getComputedStyle(document.documentElement).getPropertyValue(`--c-${c}`).trim() || "#ff6b3d";
  // the backdrop (sky, sun, clouds, two rows of hills, grass, soil) is painted once and stamped each frame
  let BG = null;
  function backdrop() {
    if (BG) return BG;
    const can = document.createElement("canvas"); can.width = W; can.height = H; const c = can.getContext("2d"), r = seeded(4242);
    const skyG = c.createLinearGradient(0, 0, 0, GROUND); skyG.addColorStop(0, "#7cc4f5"); skyG.addColorStop(0.7, "#c9ebff"); skyG.addColorStop(1, "#eef9ff");
    c.fillStyle = skyG; c.fillRect(0, 0, W, GROUND);
    const sun = c.createRadialGradient(1460, 120, 10, 1460, 120, 140); sun.addColorStop(0, "rgba(255,246,176,1)"); sun.addColorStop(0.35, "rgba(255,240,150,.9)"); sun.addColorStop(1, "rgba(255,240,150,0)");
    c.fillStyle = sun; c.fillRect(1300, 0, 300, 280);
    [[240, 150, 1], [700, 90, 0.8], [1080, 200, 0.9], [420, 260, 0.6]].forEach(([x, y, k]) => { c.fillStyle = "rgba(255,255,255,.88)"; c.beginPath();
      c.ellipse(x, y, 95 * k, 30 * k, 0, 0, 7); c.ellipse(x + 55 * k, y - 20 * k, 62 * k, 32 * k, 0, 0, 7); c.ellipse(x - 50 * k, y - 8 * k, 45 * k, 24 * k, 0, 0, 7); c.fill();
      c.fillStyle = "rgba(160,200,230,.35)"; c.beginPath(); c.ellipse(x, y + 12 * k, 90 * k, 12 * k, 0, 0, 7); c.fill(); });
    const hills = (base, amp, col, seed) => { const rr = seeded(seed); c.fillStyle = col; c.beginPath(); c.moveTo(0, GROUND);
      for (let x = 0; x <= W; x += 40) c.lineTo(x, base - amp * (0.5 + 0.5 * Math.sin(x / 210 + seed)) - rr() * 12); c.lineTo(W, GROUND); c.closePath(); c.fill(); };
    hills(GROUND - 120, 90, "#a8d48a", 3); hills(GROUND - 50, 60, "#8cc56a", 7);
    for (let i = 0; i < 26; i++) { const x = r() * W, y = GROUND - 60 - r() * 90; c.fillStyle = "rgba(60,110,45,.55)"; c.beginPath(); c.arc(x, y, 9 + r() * 10, 0, 7); c.arc(x + 9, y + 3, 7 + r() * 6, 0, 7); c.fill(); }
    const soil = c.createLinearGradient(0, GROUND, 0, H); soil.addColorStop(0, "#7fb85a"); soil.addColorStop(0.18, "#6a9e48"); soil.addColorStop(0.2, "#8b6a45"); soil.addColorStop(1, "#6b4f33");
    c.fillStyle = soil; c.fillRect(0, GROUND, W, H - GROUND);
    for (let i = 0; i < 70; i++) { c.fillStyle = `rgba(60,40,25,${0.2 + r() * 0.3})`; c.beginPath(); c.ellipse(r() * W, GROUND + 26 + r() * 70, 2 + r() * 5, 1.5 + r() * 3, 0, 0, 7); c.fill(); }
    c.strokeStyle = "#4f8a35"; c.lineWidth = 2;
    for (let x = 0; x < W; x += 7) { const hgt = 5 + r() * 9; c.beginPath(); c.moveTo(x, GROUND + 2); c.lineTo(x + (r() - 0.5) * 6, GROUND - hgt); c.stroke(); }
    c.strokeStyle = "#2f4d24"; c.lineWidth = 3; c.beginPath(); c.moveTo(0, GROUND); c.lineTo(W, GROUND); c.stroke();
    return (BG = can);
  }
  function sky() { g.fillStyle = "#7cc4f5"; g.fillRect(-W, -H, W * 3, H * 3); g.drawImage(backdrop(), 0, 0); }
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
    const bodies = h.pieces.map((pc) => { const b = makeBody(pc, x0); M.Sleeping.set(b, true); return b; });
    const mon = M.Bodies.circle(x0 + h.mon.x, GROUND - h.mon.y, MON_R, { density: 0.002, friction: 0.8, restitution: 0.1, label: "mon" });
    M.Sleeping.set(mon, true);
    M.Composite.add(engine.world, [ground(), ...bodies, mon]);
    B = { engine, x0, bodies, mon, sel: null, drag: null };
    monImg(S.me);
    buildBar();
    runLoop(() => B && B.engine === engine, () => M.Engine.update(engine, STEP), drawBuild);
  }
  function stopBuild() { if (B) { M.Engine.clear(B.engine); B = null; } }
  const outOfPlot = (b) => { const x = b.position.x - B.x0, y = GROUND - b.position.y; return x < -40 || x > cfg.plot.w + 40 || y > cfg.plot.h || y < -30; };
  const blocksIn = () => B.bodies.filter((b) => !isWeapon(b.plugin.pc) && !isRubble(b.plugin.pc));
  function planCost() {
    const had = data.house.pieces.reduce((n, pc) => n + costOf(pc), 0);
    return Math.max(0, B.bodies.filter((b) => !outOfPlot(b)).reduce((n, b) => n + costOf(b.plugin.pc), 0) - had);
  }
  function buildBar() {
    const bar = $q(".sg-bar"); bar.replaceChildren();
    const group = (items, cls) => { const d = mk("div", "sg-group " + cls); items.forEach(([label, sub, on, pressed, off]) => { const b = mk("button", "", label); b.type = "button"; if (sub) b.appendChild(mk("small", "", sub)); b.setAttribute("aria-pressed", String(!!pressed)); b.disabled = !!off; b.addEventListener("click", () => { on(); buildBar(); }); d.appendChild(b); }); return d; };
    const placed = new Set(B.bodies.filter((b) => isWeapon(b.plugin.pc)).map((b) => b.plugin.pc.s));
    const guns = Object.keys(cfg.weapons).filter((w) => data.inv[w]);
    bar.append(
      group(["wood", "stone", "glass"].map((m) => [MAT[m].name, `${cfg.mats[m]} 🪙`, () => { tool.m = m; tool.w = null; }, !tool.w && tool.m === m]), "mats"),
      group(Object.keys(SHAPE_NAME).map((s) => [SHAPE_NAME[s], `×${cfg.shapes[s].u}`, () => { tool.s = s; tool.w = null; }, !tool.w && tool.s === s]), "shapes"),
      group(guns.map((w) => [WEAPON[w].name, placed.has(w) ? "placed" : "place it", () => { tool.w = w; }, tool.w === w, placed.has(w)]), "guns"),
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
      if (hit && hit.label === "rubble") { M.Composite.remove(B.engine.world, hit); B.bodies.splice(B.bodies.indexOf(hit), 1); buildBar(); return; } // tap rubble to throw it away (free)
      if (hit) { B.drag = { body: hit, off: [hit.position.x - x, hit.position.y - y], from: [x, y], moved: false }; M.Body.setStatic(hit, true); return; }
      if (y > GROUND - 4 || x < B.x0 - 60 || x > B.x0 + cfg.plot.w + 60 || y < GROUND - cfg.plot.h - 40) { B.sel = null; buildBar(); return; }
      let pc;
      if (tool.w) { // place a weapon you own (one of each)
        if (B.bodies.some((b) => isWeapon(b.plugin.pc) && b.plugin.pc.s === tool.w)) return toast(`Your ${WEAPON[tool.w].name.toLowerCase()} is already in your house.`);
        pc = { id: rid(), m: "weapon", s: tool.w, x: x - B.x0, y: GROUND - y, a: 0 }; tool.w = null;
      } else {
        if (blocksIn().length >= cfg.maxBlocks) return toast(`A house has at most ${cfg.maxBlocks} pieces.`);
        pc = { id: rid(), m: tool.m, s: tool.s, x: x - B.x0, y: GROUND - y, a: tool.a }; // drop it where you tapped; gravity does the rest
      }
      const b = makeBody(pc, B.x0); M.Composite.add(B.engine.world, b); B.bodies.push(b); B.sel = b; buildBar();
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
    const x0 = B.x0, x1 = B.x0 + cfg.plot.w, top = GROUND - cfg.plot.h;
    g.save(); g.strokeStyle = "rgba(29,43,37,.35)"; g.lineWidth = 3; g.setLineDash([10, 10]);
    g.beginPath(); g.moveTo(x0, GROUND); g.lineTo(x0, top); g.lineTo(x1, top); g.lineTo(x1, GROUND); g.stroke(); g.restore();
    [x0, x1].forEach((x) => { g.fillStyle = "#8a5a2b"; g.fillRect(x - 5, GROUND - 40, 10, 40); g.fillStyle = "#e5383b"; g.fillRect(x - 5, GROUND - 52, 10, 12); });
    B.bodies.forEach((b) => shadowOf(b.position.x, b.position.y + dims(b.plugin.pc).h / 2, dims(b.plugin.pc).w)); shadowOf(B.mon.position.x, B.mon.position.y + MON_R, MON_R * 2);
    B.bodies.forEach((b) => pieceArt(b.plugin.pc, b.position.x, b.position.y, b.angle, 1, outOfPlot(b) ? "out" : B.sel === b ? "sel" : ""));
    monArt(S.me, B.mon.position.x, B.mon.position.y, false, B.sel === B.mon ? "sel" : "");
    g.restore();
    g.font = "700 26px 'Barlow Semi Condensed',sans-serif"; g.fillStyle = "#1d2b25"; g.textAlign = "left";
    g.fillText(`${blocksIn().length}/${cfg.maxBlocks} pieces · tap to drop a piece · drag to move · tap a piece to turn or remove it`, 40, 52);
    let y = 88; const rub = B.bodies.filter((b) => isRubble(b.plugin.pc)).length;
    if (rub) { g.fillStyle = "#8a4a1f"; g.fillText(`${rub} chunks of rubble from a raid: tap one to throw it away (free).`, 40, y); y += 36; }
    if (B.bodies.some(outOfPlot)) { g.fillStyle = "#c62828"; g.fillText("Red pieces are off your plot: they won't be saved.", 40, y); }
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
    panel.appendChild(mk("p", "sg-note", `Fire from the weapons in your own house, as long as your ammo lasts. Every piece you knock down loots ${cfg.lootPerCoin}× its price from them, a hit on their monster ${cfg.lootHit} more, never more than ${cfg.lootPct}% of their coins. Once a day each. Their house stays as you leave it.`));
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
  async function startRaid(p) {
    if (!Object.keys(cfg.ammo).some((a) => data.inv[a] > 0) && !Object.keys(WEAPON).some((w) => WEAPON[w].once && data.inv[w])) { toast("No ammo. Buy some in the shop."); return show("shop"); }
    let t; try { t = await api(`siege/house?pid=${encodeURIComponent(p.id)}`); } catch (e) { return toast(e.message); }
    if (!t.house) return toast(`${p.name} hasn't built a house yet.`);
    await scene({ target: t.house, from: data.house, owner: t.owner, raider: S.me });
    Object.assign(R, { p, ammo: Object.keys(cfg.ammo).find((a) => data.inv[a] > 0) || null, left: { ...data.inv } });
    raidBar();
  }
  // v91: play a raid on my house again, shot for shot, on the houses as they stood
  async function playReplay(id) {
    let r; try { r = (await api(`siege/replay?id=${encodeURIComponent(id)}`)).raid; } catch (e) { return toast(e.message); }
    await scene({ target: r.scene.to, from: r.scene.from, owner: S.me, raider: { name: r.name, monster: r.monster ?? 0, color: r.color } });
    Object.assign(R, { rec: r, replay: r.shots.slice().sort((a, b) => a.s - b.s), splits: r.shots.filter((x) => x.k != null).map((x) => x.k).sort((a, b) => a - b) });
    $q(".sg-bar").replaceChildren(mk("span", "sg-info", `Replay: ${r.name}'s raid on your house`), backBtn("log"));
  }
  const backBtn = (to) => { const b = mk("button", "sg-go", "Back"); b.type = "button"; b.addEventListener("click", () => show(to)); return b; };
  // the raider's weapons: where each one fires from (its muzzle), at its place in the raider's house
  const MUZZLE = { sling: [0, -0.5], cannon: [0.48, -0.3], mortar: [0.35, -0.55], ballista: [0.45, -0.2], rocket: [0.48, -0.32], fan: [0, -0.1], magnet: [0.3, -0.1] };
  function gunsOf(from, AX) {
    const out = {};
    from.pieces.filter(isWeapon).forEach((pc) => { const sh = cfg.weapons[pc.s], [mx, my] = MUZZLE[pc.s], a = pc.a || 0, lx = mx * sh.w, ly = my * sh.h;
      out[pc.s] = [AX + pc.x + lx * Math.cos(a) - ly * Math.sin(a), GROUND - pc.y + lx * Math.sin(a) + ly * Math.cos(a)]; });
    if (!Object.keys(out).some((w) => !WEAPON[w].once)) { // no weapon that fires: a slingshot on the roof
      const blocks = from.pieces.filter((pc) => !isRubble(pc)), topOf = (pc) => pc.y + dims(pc).h / 2;
      const roof = blocks.reduce((best, pc) => (!best || topOf(pc) > topOf(best) ? pc : best), null);
      out.sling = roof ? [AX + Math.max(40, Math.min(cfg.plot.w - 40, roof.x)), GROUND - topOf(roof) - 40] : [AX + cfg.plot.w / 2, GROUND - 40];
      out.roofSling = true;
    }
    return out;
  }
  // the field: the target house (physics) on the right, the raider's house (scenery) on the left
  async function scene({ target, from, owner, raider }) {
    stopAll();
    $q(".sg-panel").hidden = true; cv.hidden = false;
    await Promise.all([monImg(raider), monImg(owner)]);
    const engine = M.Engine.create({ enableSleeping: true }), world = engine.world;
    const TX = W - cfg.plot.w - 50, AX = 50;
    const blocks = target.pieces.map((pc) => { const b = makeBody(pc, TX); M.Sleeping.set(b, true); return b; });
    const mon = M.Bodies.circle(TX + target.mon.x, GROUND - target.mon.y, MON_R, { density: 0.002, friction: 0.8, restitution: 0.2, label: "mon" });
    M.Sleeping.set(mon, true);
    M.Composite.add(world, [ground(), ...blocks, mon]);
    const guns = gunsOf(from, AX), firing = Object.keys(guns).filter((w) => WEAPON[w] && !WEAPON[w].once);
    R = { owner, raider, from, engine, world, blocks, mon, TX, AX, guns, weapon: firing.includes("cannon") ? "cannon" : firing[0], used: new Set(),
      monHit: false, broken: new Set(), shots: [], ball: null, extra: [], aim: null, done: false, debris: [], left: {}, step: 0, wind: 0, pull: 0, bolts: [] };
    M.Events.on(engine, "collisionStart", (ev) => ev.pairs.forEach(({ bodyA, bodyB }) => { hurt(bodyA, bodyB); hurt(bodyB, bodyA); }));
    runLoop(() => R && R.engine === engine, tick, (now) => { R.debris = R.debris.filter((d) => (d.t -= 1000 / 30) > 0); drawRaid(now); });
  }
  const launchAt = () => R.guns[R.weapon] || R.guns.sling;
  // one physics step; everything that changes the outcome happens here, counted in steps, so a replay comes out the same
  function tick() {
    if (R.replay) {
      while (R.replay.length && R.replay[0].s <= R.step) { const sh = R.replay.shift(); act(sh); if (sh.a != null && sh.ammo && sh.ammo !== "zap") R.aimShow = { at: R.guns[sh.w] || R.guns.sling, a: sh.a, p: sh.p, until: R.step + 30 }; }
      while (R.splits.length && R.splits[0] <= R.step) { R.splits.shift(); split(); }
    }
    // forces that last: shots that fly flatter (or straight), the fan's storm, the magnet's pull
    const balls = [R.ball, ...R.extra].filter(Boolean);
    balls.forEach((b) => { const L = b.plugin.lift || 0; if (L && (!b.plugin.liftFor || R.step - b.plugin.at < b.plugin.liftFor)) M.Body.applyForce(b, b.position, { x: 0, y: -b.mass * GRAV * L }); });
    if (R.wind > 0) { R.wind--; [...R.blocks, R.mon].forEach((o) => { if (o.label === "block" && R.broken.has(o.plugin.pc.id)) return; M.Sleeping.set(o, false); M.Body.applyForce(o, o.position, { x: o.area * 1.4e-6, y: -o.area * 2e-7 }); }); }
    if (R.pull > 0) { R.pull--; const at = R.guns.magnet || [R.AX + 300, GROUND - 100];
      R.blocks.forEach((o) => { if (R.broken.has(o.plugin.pc.id) || o.plugin.pc.m !== "stone") return; const dx = at[0] - o.position.x, dy = at[1] - o.position.y, d = Math.hypot(dx, dy) || 1;
        M.Sleeping.set(o, false); M.Body.applyForce(o, o.position, { x: (dx / d) * o.mass * GRAV * 1.4, y: (dy / d) * o.mass * GRAV * 0.6 }); }); }
    M.Engine.update(R.engine, STEP); R.step++;
    R.blocks.forEach((o) => { if (o.plugin.burn > 0 && !R.broken.has(o.plugin.pc.id)) { o.plugin.burn--; o.plugin.hp -= 0.5; if (o.plugin.hp <= 0) breakBlock(o); } }); // fire eats wood
    R.extra = R.extra.filter((b) => { if (b.position.x > W + 200 || b.position.x < -200 || b.position.y > H + 200 || R.step - b.plugin.at > 600) { M.Composite.remove(R.world, b); return false; } return true; });
    const b = R.ball;
    if (b) {
      if (b.plugin.touched && b.plugin.ammo === "fire") ignite(b);
      else if ((b.plugin.ammo === "bomb" || b.plugin.boom) && !b.plugin.boomed && (b.plugin.touched || (b.plugin.ammo === "bomb" && R.step - b.plugin.at > FUSE))) boom(b, b.plugin.ammo === "bomb" ? 1 : b.plugin.boom);
      else if (b.position.x > W + 200 || b.position.x < -200 || b.position.y > H + 200) { M.Composite.remove(R.world, b); R.ball = null; }
      else if (b.plugin.ammo !== "bomb") { // a shot that has come to rest (or been rolling for 10 s) is done: it stays where it lies, and the next one can go
        b.plugin.still = b.isSleeping || b.speed < 0.3 ? (b.plugin.still || 0) + 1 : 0; // a sleeping body keeps its last speed, so check both
        if (b.plugin.still > 45 || R.step - b.plugin.at > 600) R.ball = null;
      }
    }
    if (R.replay && !R.replay.length && !R.ball && !R.endAt && R.wind <= 0 && R.pull <= 0) R.endAt = R.step + 240; // 4 s for things to settle
    if (R.endAt && R.step >= R.endAt && !R.done) replayEnd();
  }
  // carry out one shot (live or replayed)
  function act(sh) {
    if (sh.w === "fan") { R.wind = 150; R.used.add("fan"); return; }
    if (sh.w === "magnet") { R.pull = 120; R.used.add("magnet"); return; }
    if (sh.ammo === "zap") return strike(sh.x);
    R.weapon = sh.w; launch(sh.ammo, sh.a, sh.p);
  }
  function replayEnd() {
    R.done = true;
    const r = R.rec, again = mk("button", "sg-go", "Watch again"); again.type = "button"; again.addEventListener("click", () => playReplay(r.id));
    $q(".sg-bar").replaceChildren(mk("span", "sg-info", `${r.name}: ${r.broken} ${r.broken === 1 ? "piece" : "pieces"} down${r.hit ? ", hit your monster" : ""}, took ${r.loot} 🪙.`), again, backBtn("log"));
  }
  // damage from a hit: how fast they met, times the other body's weight (shots from bigger weapons hit harder)
  function hurt(a, other) {
    if (!R) return;
    const rel = Math.hypot(a.velocity.x - other.velocity.x, a.velocity.y - other.velocity.y);
    if (a.label === "ball" && other.label !== "ground") a.plugin.touched = true;
    if (a.label === "ball" && other.label === "ground" && a.plugin.ammo === "fire") a.plugin.touched = true;
    if (a.label === "mon" && rel > 3 && other.label !== "ground") R.monHit = true;
    if (a.label !== "block" || rel < 1.8) return;
    a.plugin.hp -= rel * Math.min(other.isStatic ? a.mass : other.mass, 40) * 2.2 * (other.label === "ball" ? other.plugin.dmg || 1 : 1);
    if (a.plugin.hp <= 0) breakBlock(a);
  }
  function breakBlock(body) {
    if (!R || R.broken.has(body.plugin.pc.id)) return;
    R.broken.add(body.plugin.pc.id);
    for (let i = 0; i < 8; i++) R.debris.push({ x: body.position.x, y: body.position.y, vx: (Math.random() - 0.5) * 9, vy: -Math.random() * 8, t: 700, m: body.plugin.pc.m });
    M.Composite.remove(R.world, body);
  }
  function boom(b, k = 1) {
    b.plugin.boomed = true;
    const { x, y } = b.position, rad = 170 * k;
    [...R.blocks, R.mon].forEach((o) => {
      if (o.label === "block" && R.broken.has(o.plugin.pc.id)) return;
      const dx = o.position.x - x, dy = o.position.y - y, d = Math.hypot(dx, dy);
      if (d > rad) return;
      const f = (1 - d / rad) * 0.09 * k * o.mass; M.Sleeping.set(o, false);
      M.Body.applyForce(o, o.position, { x: (dx / (d || 1)) * f, y: (dy / (d || 1)) * f - f * 0.3 });
      if (o.label === "block") { o.plugin.hp -= (1 - d / rad) * 160 * k; if (o.plugin.hp <= 0) breakBlock(o); } else if (d < rad * 0.7) R.monHit = true;
    });
    R.flash = { x, y, t: performance.now(), r: rad };
    M.Composite.remove(R.world, b); R.ball = null;
  }
  // a fire pot breaks and sets the wood near it burning (about 4 s, enough to burn away a block)
  function ignite(b) {
    const { x, y } = b.position;
    R.blocks.forEach((o) => { if (o.plugin.pc.m === "wood" && !R.broken.has(o.plugin.pc.id) && Math.hypot(o.position.x - x, o.position.y - y) < 95) o.plugin.burn = 240; });
    R.flash = { x, y, t: performance.now(), r: 80, fire: true };
    M.Composite.remove(R.world, b); R.ball = null;
  }
  // a cluster shot splits into three stones, fanned out
  function split() {
    const b = R.ball; if (!b || b.plugin.ammo !== "cluster" || b.plugin.split) return false;
    b.plugin.split = true; M.Composite.remove(R.world, b); R.ball = null;
    const v = b.velocity, sp = Math.hypot(v.x, v.y), a0 = Math.atan2(v.y, v.x);
    [-0.22, 0, 0.22].forEach((da, i) => {
      const s = M.Bodies.circle(b.position.x, b.position.y, 11, { density: 0.007, restitution: 0.25, friction: 0.5, label: "ball" });
      s.plugin = { ammo: "stone", at: R.step, dmg: b.plugin.dmg, lift: 0 }; M.Composite.add(R.world, s); M.Body.setVelocity(s, { x: Math.cos(a0 + da) * sp, y: Math.sin(a0 + da) * sp });
      if (i === 1) R.ball = s; else R.extra.push(s);
    });
    R.flash = { x: b.position.x, y: b.position.y, t: performance.now(), r: 30 };
    return true;
  }
  // ZUPPER ZAP: lightning straight down at x; it burns through the first pieces it meets, top down
  function strike(x) {
    const hitList = [...R.blocks.filter((o) => !R.broken.has(o.plugin.pc.id)), R.mon].filter((o) => o.bounds.min.x <= x && o.bounds.max.x >= x).sort((p, q) => p.bounds.min.y - q.bounds.min.y);
    [260, 160, 90].forEach((dmg, i) => { const o = hitList[i]; if (!o) return; M.Sleeping.set(o, false);
      if (o.label === "mon") R.monHit = true; else { o.plugin.hp -= dmg; M.Body.applyForce(o, o.position, { x: 0, y: o.mass * 0.01 }); if (o.plugin.hp <= 0) breakBlock(o); } });
    const yEnd = hitList[Math.min(2, hitList.length - 1)] ? hitList[Math.min(2, hitList.length - 1)].position.y : GROUND;
    R.bolts.push({ x, y: yEnd, t: performance.now(), seed: R.step });
  }
  function launch(ammo, ang, p) {
    const a = AMMO[ammo], wp = WEAPON[R.weapon] || WEAPON.sling, at = launchAt(), sp = wp.speed * p;
    const ball = M.Bodies.circle(at[0], at[1], a.r, { density: a.density, restitution: 0.25, friction: 0.5, label: "ball" });
    ball.plugin = { ammo, at: R.step, dmg: wp.dmg || 1, lift: wp.lift || 0, liftFor: wp.liftFor || 0, boom: wp.boom || 0 };
    M.Composite.add(R.world, ball); M.Body.setVelocity(ball, { x: Math.cos(ang) * sp, y: Math.sin(ang) * sp });
    R.ball = ball;
  }
  function raidBar() {
    const bar = $q(".sg-bar"); bar.replaceChildren();
    const btn = (label, sub, on, pressed, off) => { const b = mk("button", "", label); b.type = "button"; if (sub) b.appendChild(mk("small", "", sub)); b.setAttribute("aria-pressed", String(!!pressed)); b.disabled = !!off; b.addEventListener("click", on); return b; };
    const guns = mk("div", "sg-group guns"), ammo = mk("div", "sg-group mats"), once = mk("div", "sg-group tools");
    Object.keys(R.guns).filter((w) => WEAPON[w] && !WEAPON[w].once).forEach((w) => guns.appendChild(btn(WEAPON[w].name, "", () => { R.weapon = w; raidBar(); }, R.weapon === w)));
    Object.keys(cfg.ammo).forEach((a) => ammo.appendChild(btn(AMMO[a].name, `×${R.left[a] || 0}`, () => { R.ammo = a; raidBar(); }, R.ammo === a, !(R.left[a] > 0))));
    ["fan", "magnet"].filter((w) => R.guns[w]).forEach((w) => once.appendChild(btn(w === "fan" ? "🌀 Fan" : "🧲 Magnet", R.used.has(w) ? "used" : "once", () => useOnce(w), false, R.used.has(w) || R.ball)));
    const hint = R.ammo === "zap" ? "tap their house: lightning strikes there" : R.ball && R.ball.plugin.ammo === "cluster" && !R.ball.plugin.split ? "tap anywhere to split it!" : `drag back from the ${(WEAPON[R.weapon] || WEAPON.sling).name.toLowerCase()} and let go`;
    const info = mk("span", "sg-info", `${R.shots.length} shots · ${hint}`);
    const fin = mk("button", "sg-go", R.shots.length ? "Finish raid" : "Give up"); fin.type = "button"; fin.addEventListener("click", () => (R.shots.length ? finish() : show("raid")));
    bar.append(guns, ammo); if (once.childElementCount) bar.appendChild(once); bar.append(info, fin);
  }
  function record(shot) { R.shots.push(shot); act(shot); if (shot.ammo) { R.left[shot.ammo]--; if (!(R.left[shot.ammo] > 0)) R.ammo = Object.keys(cfg.ammo).find((x) => R.left[x] > 0) || null; } raidBar(); }
  function useOnce(w) { if (R.used.has(w) || R.ball || R.shots.length >= cfg.shots) return; record({ w, s: R.step }); }
  function fire(vx, vy, power) {
    if (!R.ammo || R.ammo === "zap" || !(R.left[R.ammo] > 0) || R.ball || R.shots.length >= cfg.shots) return;
    record({ w: R.weapon, ammo: R.ammo, a: +Math.atan2(vy, vx).toFixed(5), p: +power.toFixed(3), s: R.step });
  }
  function drawRaid(now) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    sky();
    R.from.pieces.forEach((pc) => shadowOf(R.AX + pc.x, GROUND - pc.y + dims(pc).h / 2, dims(pc).w));
    R.from.pieces.forEach((pc) => pieceArt(pc, R.AX + pc.x, GROUND - pc.y, pc.a || 0));
    if (R.guns.roofSling) pieceArt({ m: "weapon", s: "sling", id: "roof" }, R.guns.sling[0], R.guns.sling[1] + 38, 0);
    monArt(R.raider, R.AX + R.from.mon.x, GROUND - R.from.mon.y);
    // the chosen weapon glows
    if (!R.rec && R.guns[R.weapon]) { const [gx, gy] = R.guns[R.weapon]; g.strokeStyle = "rgba(255,211,77,.9)"; g.lineWidth = 4; g.setLineDash([6, 6]); g.beginPath(); g.arc(gx, gy, 26, 0, 7); g.stroke(); g.setLineDash([]); }
    if (R.aimShow && R.step < R.aimShow.until) { // a replay: show the pull for a moment
      const [lx, ly] = R.aimShow.at, d = R.aimShow.p * 150, px = lx - Math.cos(R.aimShow.a) * d, py = ly - Math.sin(R.aimShow.a) * d;
      g.strokeStyle = "#6b3e1f"; g.lineWidth = 5; g.beginPath(); g.moveTo(lx, ly); g.lineTo(px, py); g.stroke();
    }
    R.blocks.forEach((b) => { if (!R.broken.has(b.plugin.pc.id)) shadowOf(b.position.x, b.position.y + dims(b.plugin.pc).h / 2, dims(b.plugin.pc).w); });
    R.blocks.forEach((b) => { if (!R.broken.has(b.plugin.pc.id)) pieceArt(b.plugin.pc, b.position.x, b.position.y, b.angle, b.plugin.hp / b.plugin.max, "", b.plugin.burn > 0); });
    monArt(R.owner, R.mon.position.x, R.mon.position.y, R.monHit);
    R.debris.forEach((d) => { d.x += d.vx; d.y += d.vy; d.vy += 0.5; d.r = (d.r || 0) + d.vx * 0.05; g.save(); g.translate(d.x, d.y); g.rotate(d.r); g.fillStyle = MAT[d.m].fill; g.strokeStyle = MAT[d.m].line; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-6, -4); g.lineTo(5, -6); g.lineTo(6, 4); g.lineTo(-4, 6); g.closePath(); g.fill(); g.stroke(); g.restore(); });
    [R.ball, ...R.extra].filter(Boolean).forEach((b) => ammoArt(b.plugin.ammo, b.position.x, b.position.y, b.circleRadius, b.angle, b.plugin.lift >= 1 && R.step - b.plugin.at < (b.plugin.liftFor || 1e9)));
    if (R.wind > 0) { g.strokeStyle = "rgba(255,255,255,.75)"; g.lineWidth = 3; for (let i = 0; i < 14; i++) { const y = 260 + ((i * 97) % 520), x = ((now / 3 + i * 230) % (W + 300)) - 150; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 60, y - 10, x + 120, y); g.stroke(); } }
    if (R.pull > 0 && R.guns.magnet) { const [mx, my] = R.guns.magnet; g.strokeStyle = "rgba(214,40,40,.35)"; g.lineWidth = 3; for (let i = 0; i < 5; i++) { const k = ((now / 400 + i / 5) % 1); g.beginPath(); g.arc(mx, my, 40 + k * 900, -0.5, 0.5); g.stroke(); } }
    R.bolts = R.bolts.filter((bo) => now - bo.t < 450);
    R.bolts.forEach((bo) => { const r = seeded(bo.seed + 11), k = 1 - (now - bo.t) / 450; g.strokeStyle = `rgba(255,250,170,${k})`; g.lineWidth = 7; g.shadowColor = "#fff6b0"; g.shadowBlur = 20; g.beginPath(); g.moveTo(bo.x + (r() - 0.5) * 40, 0);
      for (let y = 0; y < bo.y; y += 60) g.lineTo(bo.x + (r() - 0.5) * 50, y); g.lineTo(bo.x, bo.y); g.stroke(); g.shadowBlur = 0; g.fillStyle = `rgba(255,255,220,${k * 0.25})`; g.fillRect(0, 0, W, H); });
    if (R.flash && now - R.flash.t < 350) { const k = (now - R.flash.t) / 350; g.fillStyle = R.flash.fire ? `rgba(255,120,30,${1 - k})` : `rgba(255,190,60,${1 - k})`; g.beginPath(); g.arc(R.flash.x, R.flash.y, R.flash.r * (0.35 + 0.7 * k), 0, 7); g.fill(); }
    if (R.aim) { // the pull, and dots showing where it goes
      const [vx, vy] = R.aim.v, [lx, ly] = launchAt(), lift = (WEAPON[R.weapon] || {}).lift || 0; g.fillStyle = "rgba(29,43,37,.55)";
      let x = lx, y = ly, ux = vx, uy = vy;
      for (let i = 0; i < 26; i++) { for (let s = 0; s < 3; s++) { x += ux; y += uy; uy += 0.27 * (1 - lift); } g.beginPath(); g.arc(x, y, 5 - i * 0.12, 0, 7); g.fill(); }
      g.strokeStyle = "#6b3e1f"; g.lineWidth = 5; g.beginPath(); g.moveTo(lx, ly); g.lineTo(R.aim.p[0], R.aim.p[1]); g.stroke();
      if (R.ammo) ammoArt(R.ammo, R.aim.p[0], R.aim.p[1], AMMO[R.ammo].r, 0);
    }
    g.font = "700 26px 'Barlow Semi Condensed',sans-serif"; g.fillStyle = "#1d2b25"; g.textAlign = "right";
    g.fillText(`${R.rec ? `Replay · ${R.raider.name} → your house` : `${R.owner.name}'s house`} · ${R.broken.size} pieces down${R.monHit ? " · monster hit!" : ""}`, W - 40, 52);
  }
  function ammoArt(ammo, x, y, r, a, rocket = false) {
    const k = AMMO[ammo] || AMMO.stone;
    g.save(); g.translate(x, y); g.rotate(a);
    if (rocket) { g.fillStyle = "rgba(255,170,40,.8)"; g.beginPath(); g.moveTo(-r, -5); g.lineTo(-r - 22 - Math.random() * 10, 0); g.lineTo(-r, 5); g.fill(); }
    const gr = g.createRadialGradient(-r * 0.35, -r * 0.35, 1, 0, 0, r); gr.addColorStop(0, ammo === "iron" ? "#9aa3ad" : ammo === "fire" ? "#e07a4a" : "#b5ada3"); gr.addColorStop(1, k.color);
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); g.strokeStyle = "#1d2b25"; g.lineWidth = 2.5; g.stroke();
    if (ammo === "bomb") { g.strokeStyle = "#ffb703"; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -r); g.lineTo(5, -r - 9); g.stroke(); g.fillStyle = "#ff5a1f"; g.beginPath(); g.arc(5, -r - 10, 3 + Math.random() * 2, 0, 7); g.fill(); }
    if (ammo === "fire") { g.fillStyle = "rgba(255,183,3,.9)"; g.beginPath(); g.moveTo(-6, -r + 2); g.quadraticCurveTo(0, -r - 16, 6, -r + 2); g.fill(); }
    if (ammo === "cluster") { g.strokeStyle = "rgba(29,43,37,.7)"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-r, 0); g.lineTo(r, 0); g.moveTo(0, -r); g.lineTo(0, r); g.stroke(); }
    g.restore();
  }
  function onPointer(kind, e) {
    if (!root || root.hidden) return;
    const pt = toWorld(e);
    if (view === "build") { if (B) buildPointer(kind, pt); return; }
    if (!R || R.done || R.replay) return;
    if (kind === "down" && R.ball && R.ball.plugin.ammo === "cluster" && !R.ball.plugin.split) { if (split()) { R.shots[R.shots.length - 1].k = R.step; raidBar(); } return; }
    if (kind === "down" && R.ammo === "zap" && R.left.zap > 0 && pt[0] > R.TX - 40 && !R.ball) { record({ w: "sling", ammo: "zap", x: Math.round(pt[0]), s: R.step }); return; }
    const [lx, ly] = launchAt(), max = 150, wp = WEAPON[R.weapon] || WEAPON.sling;
    if (kind === "down" && Math.hypot(pt[0] - lx, pt[1] - ly) < 170 && !R.ball && R.ammo && R.ammo !== "zap") { R.aim = { p: [lx, ly], v: [0, 0], power: 0 }; e.preventDefault(); }
    else if (kind === "move" && R.aim) {
      let dx = pt[0] - lx, dy = pt[1] - ly; const d = Math.hypot(dx, dy); if (d > max) { dx *= max / d; dy *= max / d; }
      let ang = Math.atan2(-dy, -dx); // where the shot goes: opposite the pull
      if (wp.steep) ang = Math.max(-85 * Math.PI / 180, Math.min(-55 * Math.PI / 180, ang)); // the mortar only fires steeply upward
      const power = Math.min(1, d / max), sp = wp.speed * power;
      R.aim = { p: [lx + dx, ly + dy], v: [Math.cos(ang) * sp, Math.sin(ang) * sp], power };
    } else if (kind === "up" && R.aim) { const a = R.aim; R.aim = null; if (a.power > 0.12) fire(a.v[0], a.v[1], +a.power.toFixed(2)); }
  }
  async function finish() {
    if (!R || R.done) return; R.done = true;
    // anything knocked well out of place (moved over 1.5 blocks or turned more than ~50°) counts as down, like the pieces that broke
    const down = new Set(R.broken);
    R.blocks.forEach((b) => { const p = b.plugin, da = Math.abs(((b.angle - p.a0) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
      if (b.label === "block" && !R.broken.has(p.pc.id) && (Math.hypot(b.position.x - p.x0, b.position.y - p.y0) > 66 || da > 0.9)) down.add(p.pc.id); });
    // where everything ended up: their house stays like this
    const end = R.blocks.filter((b) => !R.broken.has(b.plugin.pc.id)).map((b) => ({ id: b.plugin.pc.id, x: +(b.position.x - R.TX).toFixed(1), y: +(GROUND - b.position.y).toFixed(1), a: +b.angle.toFixed(4) }));
    const raid = R, bar = $q(".sg-bar"); bar.replaceChildren(mk("span", "sg-info", "Counting the damage…"));
    try {
      const d = await api("siege/raid", { to: raid.p.id, shots: raid.shots, broken: [...raid.broken], down: [...down], hit: raid.monHit, end,
        endMon: { x: raid.mon.position.x - raid.TX, y: GROUND - raid.mon.position.y } });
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
    panel.appendChild(mk("p", "sg-note", "Weapons are bought once; then place them in your house (My house) to fire from them. Ammo works in every weapon that fires."));
    const grid = mk("div", "sg-shop");
    const item = (key, name, desc, price, owned, buyN, pic) => {
      const d = mk("div", "sg-item");
      if (pic) { const c = mk("canvas"); c.width = 120; c.height = 90; const x = c.getContext("2d"), sp = sprite(pic[0], pic[1]); const k = Math.min(110 / sp.width, 80 / sp.height); x.drawImage(sp, (120 - sp.width * k) / 2, (90 - sp.height * k) / 2, sp.width * k, sp.height * k); d.appendChild(c); }
      d.append(mk("b", "", name), mk("span", "", desc), mk("em", "", owned));
      buyN.forEach((n) => { const b = mk("button", "", price * n ? `${n > 1 ? n + " for " : ""}${price * n} 🪙` : "Free"); b.type = "button";
        if (key in cfg.weapons && data.inv[key]) { b.disabled = true; b.textContent = "Yours"; }
        b.addEventListener("click", () => buy(b, key, n, price * n)); d.appendChild(b); });
      grid.appendChild(d);
    };
    Object.keys(cfg.weapons).filter((w) => w !== "sling").forEach((w) => item(w, WEAPON[w].name, WEAPON[w].desc, cfg.weapons[w].price, data.inv[w] ? "Owned" : "", [1], ["weapon", w]));
    Object.keys(cfg.ammo).forEach((a) => item(a, AMMO[a].name, AMMO[a].desc, cfg.ammo[a], `You have ${data.inv[a] || 0}`, cfg.ammo[a] >= 20 ? [1, 3] : [1, 10]));
    panel.appendChild(grid);
  }
  async function buy(btn, item, n, price) {
    if (!btn.classList.contains("ask")) { btn.classList.add("ask"); btn._txt = btn.textContent; btn.textContent = `Buy for ${price}?`; clearTimeout(btn._t); btn._t = setTimeout(() => { btn.classList.remove("ask"); btn.textContent = btn._txt; }, 3500); return; }
    clearTimeout(btn._t); btn.disabled = true;
    try { const d = await api("siege/buy", { item, n }); data.inv = d.inv; S.me.coins = d.coins; renderCoins(); coins(); toast(item in cfg.weapons ? `Bought! Place your ${WEAPON[item].name.toLowerCase()} in your house to use it.` : "Bought!"); show("shop"); }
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
    const rub = data.house.pieces.filter(isRubble).length;
    if (rub) { const b = mk("button", "sg-go", `Clear ${rub} chunks of rubble`); b.type = "button"; b.addEventListener("click", () => show("build")); panel.appendChild(b); }
  }

  window.SIEGE_GAME = { open };
})();
