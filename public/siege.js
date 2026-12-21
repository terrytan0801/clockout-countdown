/* Siege (v90-94): build a house from wood, stone and glass; raid cave-mates' houses from your own house.
   v92: building is free-form under gravity (Matter.js). v93: textured pieces and a painted backdrop.
   v94: big weapons you place in your house (slingshot, cannon, mortar, ballista, rocket launcher, giant fan, magnet),
   shared ammo that's all bought (stone, iron ball, bomb, fire pot, cluster shot, ZUPPER ZAP from the sky), and a raid
   leaves the house as it fell: rubble stays until the owner taps it away.
   v95: plays like an artillery game: drag to set the angle, hold FIRE to charge the power, the camera follows the
   shot, hits shake the screen and throw sparks and damage numbers, sound and a battle tune made with Web Audio,
   and game-style menus over a full-screen field.
   v96: friendlier: first-time tips; in a raid, two big buttons (weapon, ammo) open a chooser instead of a long bar;
   building shows a see-through preview under your finger, zooms and pans with two fingers, and has Undo.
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
  const RAD = Math.PI / 180;
  let cfg = null, data = null, view = "home", root = null, cv = null, g = null, raf = 0, monImgs = {}, VW = W; // VW: the canvas is as wide as the screen's shape needs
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
    root.innerHTML = `<div class="sg-wrap"><div class="sg-body"><canvas width="${W}" height="${H}" aria-label="Siege field"></canvas><div class="sg-hint" aria-live="polite"></div>
      <div class="sg-hud" hidden><div class="sg-pow" aria-hidden="true"><i></i><b hidden></b></div>
        <div class="sg-ang"><button type="button" data-d="1" aria-label="Aim higher">▲</button><output>35°</output><button type="button" data-d="-1" aria-label="Aim lower">▼</button></div>
        <div class="sg-skills"></div><button type="button" class="sg-shoot">FIRE</button></div>
      <div class="sg-panel" hidden></div></div>
      <div class="sg-top"><button type="button" class="sg-x" aria-label="Back">◀</button><b class="sg-title">Siege</b><span class="sg-act"></span><span class="sg-coins"></span><button type="button" class="sg-snd"></button></div>
      <div class="sg-bar"></div></div>`;
    document.body.appendChild(root);
    cv = root.querySelector("canvas"); g = cv.getContext("2d");
    $q(".sg-x").addEventListener("click", back);
    const snd = $q(".sg-snd"), sndShow = () => { snd.textContent = SND.on ? "🔊" : "🔇"; snd.setAttribute("aria-label", SND.on ? "Sound on" : "Sound off"); };
    snd.addEventListener("click", () => { SND.toggle(); sndShow(); if (SND.on && R && !R.done) SND.music(true); }); sndShow();
    cv.addEventListener("pointerdown", (e) => onPointer("down", e));
    cv.addEventListener("pointermove", (e) => onPointer("move", e));
    addEventListener("pointerup", (e) => onPointer("up", e)); addEventListener("pointercancel", (e) => onPointer("up", e));
    cv.addEventListener("wheel", (e) => { const k = e.deltaY > 0 ? 0.9 : 1.1; if (R) { e.preventDefault(); R.zoom = zoomClamp(R.zoom * k); } else if (B) { e.preventDefault(); B.z = Math.max(0.8, Math.min(2.6, B.z * k)); clampBuildCam(); } }, { passive: false });
    const shoot = $q(".sg-shoot");
    shoot.addEventListener("pointerdown", (e) => { e.preventDefault(); try { shoot.setPointerCapture(e.pointerId); } catch (x) {} chargeStart(); });
    ["pointerup", "pointercancel"].forEach((t) => shoot.addEventListener(t, chargeEnd));
    root.querySelectorAll(".sg-ang button").forEach((b) => { let rep = 0; const stop = () => { clearTimeout(rep); clearInterval(rep); };
      b.addEventListener("pointerdown", (e) => { e.preventDefault(); stop(); nudge(+b.dataset.d); rep = setTimeout(() => { rep = setInterval(() => nudge(+b.dataset.d), 50); }, 300); });
      ["pointerup", "pointercancel", "pointerleave"].forEach((t) => b.addEventListener(t, stop)); });
    addEventListener("keydown", (e) => { if (root.hidden || view !== "fight" || !R || R.rec) return;
      if (e.code === "Space") { e.preventDefault(); if (!e.repeat) chargeStart(); } else if (e.key === "ArrowUp") { e.preventDefault(); nudge(1); } else if (e.key === "ArrowDown") { e.preventDefault(); nudge(-1); } });
    addEventListener("keyup", (e) => { if (e.code === "Space" && R) chargeEnd(); });
    addEventListener("resize", fit);
  }
  // Landscape: when the phone is upright, turn the whole game a quarter turn. The canvas is always 900 tall and as wide as the screen's shape.
  function fit() {
    if (!root || root.hidden) return;
    const wrap = $q(".sg-wrap"), up = innerHeight > innerWidth, w = up ? innerHeight : innerWidth, h = up ? innerWidth : innerHeight;
    wrap.classList.toggle("turned", up);
    wrap.style.width = w + "px"; wrap.style.height = h + "px";
    const vw = Math.round(Math.max(1100, Math.min(2200, H * w / h)));
    if (vw !== VW) { VW = cv.width = vw; if (view !== "build" && view !== "fight") menuScene(); }
  }
  function toWorld(e) {
    const r = cv.getBoundingClientRect(), turned = $q(".sg-wrap").classList.contains("turned");
    return turned ? [(e.clientY - r.top) * (VW / r.height), (r.right - e.clientX) * (H / r.width)] : [(e.clientX - r.left) * (VW / r.width), (e.clientY - r.top) * (H / r.height)];
  }
  async function open() {
    if (!root) build();
    root.hidden = false; document.body.classList.add("fishing"); SND.wake(); fit();
    await load(); show(view === "fight" ? "home" : view);
  }
  function close() { stopAll(); root.hidden = true; document.body.classList.remove("fishing"); }
  async function load() {
    try { data = await api("siege"); cfg = data.cfg; S.me.coins = data.coins; renderCoins(); coins(); }
    catch (e) { toast(e.message); }
  }
  const coins = () => { $q(".sg-coins").textContent = `🪙 ${Number(S.me.coins || 0).toLocaleString()}`; };
  const TITLES = { home: "Siege", build: "My house", raid: "Raid", shop: "Shop", log: "Who raided me" };
  function show(v) {
    stopAll();
    view = v; root.dataset.v = v;
    $q(".sg-title").textContent = TITLES[v] || "Siege";
    const panel = $q(".sg-panel"); panel.className = "sg-panel"; panel.hidden = v === "build"; panel.replaceChildren(); panel.scrollTop = 0;
    $q(".sg-bar").replaceChildren(); $q(".sg-act").replaceChildren(); $q(".sg-hud").hidden = true; hint("");
    const coach = $q(".sg-coach"); if (coach) coach.remove(); unfocus(); const pick = $q(".sg-pick"); if (pick) pick.remove();
    if (!data) return;
    if (v === "build") return startBuild();
    menuScene();
    ({ home, raid: raidList, shop, log: raidLog })[v]();
  }
  let backArm = 0;
  function back() {
    SND.play("click");
    if (view === "fight") {
      if (R && !R.done && !R.rec && R.shots.length && Date.now() - backArm > 3000) { backArm = Date.now(); return toast("Tap ◀ again to leave. This raid won't count and you keep your ammo."); }
      return show(R && R.rec ? "log" : "raid");
    }
    if (view === "home") close(); else show("home");
  }
  // behind the menus: your own house standing on the field
  async function menuScene() {
    if (!data) return;
    await monImg(S.me);
    if (!root || root.hidden || view === "build" || view === "fight") return;
    const z = Math.max(1.35, VW / W), x0 = W - cfg.plot.w - 90; // zoomed in on your house, right side
    g.setTransform(z, 0, 0, z, VW - W * z, H - H * z); sky();
    data.house.pieces.forEach((pc) => shadowOf(x0 + pc.x, GROUND - pc.y + dims(pc).h / 2, dims(pc).w));
    data.house.pieces.forEach((pc) => pieceArt(pc, x0 + pc.x, GROUND - pc.y, pc.a || 0));
    monArt(S.me, x0 + data.house.mon.x, GROUND - data.house.mon.y);
    g.setTransform(1, 0, 0, 1, 0, 0);
  }
  function home() {
    const panel = $q(".sg-panel"), left = data.targets.filter((p) => p.house && !p.raidedByMe && p.raidsToday < cfg.raidsPerDay).length;
    const rub = data.house.pieces.filter(isRubble).length, pcs = data.house.pieces.filter((pc) => !isRubble(pc) && !isWeapon(pc)).length;
    const logo = mk("div", "sg-logo"); logo.append(mk("b", "", "SIEGE"), mk("small", "", "Build it. Aim it. Smash it."));
    const menu = mk("div", "sg-menu");
    [["raid", "⚔️", "Raid", left ? `${left} ${left === 1 ? "house" : "houses"} to hit today` : "Nobody left to hit today", "red"],
      ["build", "🏠", "My house", rub ? `${rub} chunks of rubble to clear` : `${pcs} pieces`, "green"],
      ["shop", "🛒", "Shop", "Weapons and ammo", "gold"],
      ["log", "📜", "Who raided me", data.raids.length ? `${data.raids.length} ${data.raids.length === 1 ? "raid" : "raids"}` : "Nobody yet", "blue"],
      ["godot", "🧪", "Godot trial", "A practice raid in the new engine · nothing is saved", "gold"]]
      .forEach(([v, ic, name, sub, col]) => { const b = mk("button", "sg-btn " + col); b.type = "button"; b.append(mk("i", "", ic), mk("b", "", name), mk("small", "", sub));
        b.addEventListener("click", () => { SND.play("click"); v === "godot" ? godotTrial() : show(v); }); menu.appendChild(b); });
    const how = mk("button", "sg-skip", "❓ How to play"); how.type = "button";
    how.addEventListener("click", () => { SND.play("click"); localStorage.removeItem("siege.tips"); toast("Tips will show again in My house and on your next raid."); });
    logo.appendChild(how);
    panel.append(logo, menu);
  }
  // v99: the Godot trial (siege-godot/, exported to public/siege-godot/), full-screen over Siege. It only reads a house:
  // a cave-mate's (the first one with a house) or your own, and saves nothing. It tells us to close with a postMessage.
  function godotTrial() {
    const t = data.targets.find((p) => p.house), pid = t ? t.id : S.me.id;
    SND.music(false);
    const f = mk("iframe", "sg-godot"); f.title = "Siege, Godot trial"; f.allow = "autoplay";
    f.src = `/siege-godot/index.html?pid=${encodeURIComponent(pid)}`;
    const onMsg = (e) => { if (e.origin === location.origin && e.source === f.contentWindow && e.data && e.data.siegeGodot === "close") { removeEventListener("message", onMsg); f.remove(); } };
    addEventListener("message", onMsg);
    $q(".sg-wrap").appendChild(f);
  }
  // the floating tip under the top bar
  function hint(msg, flash = false) { const el = $q(".sg-hint"); el.textContent = msg; el.classList.remove("flash"); if (flash) { void el.offsetWidth; el.classList.add("flash"); } }
  // a square slot button with a picture, like a game's item bar
  function slot({ pic, text, label, badge, on, pressed, off }) {
    const b = mk("button", "sg-slot"); b.type = "button";
    b.appendChild(pic || mk("i", "", text)); b.appendChild(mk("small", "", label)); if (badge) b.appendChild(mk("em", "", badge));
    b.setAttribute("aria-pressed", String(!!pressed)); b.setAttribute("aria-label", label + (badge ? ` ${badge}` : "")); b.disabled = !!off;
    b.addEventListener("click", () => { SND.play("click"); on(); }); return b;
  }
  const IW = 112, IH = 76;
  function icon(draw) { const c = mk("canvas"); c.width = IW; c.height = IH; draw(c.getContext("2d")); return c; }
  const picSprite = (m, s) => icon((x) => { const sp = sprite(m, s), k = Math.min((IW - 8) / sp.width, (IH - 8) / sp.height); x.drawImage(sp, (IW - sp.width * k) / 2, (IH - sp.height * k) / 2, sp.width * k, sp.height * k); });
  const picAmmo = (a) => icon((x) => { const old = g; g = x; if (a === "zap") bolt(IW / 2, IH / 2, 1.5); else ammoArt(a, IW / 2, IH / 2 + 4, 24, 0); g = old; });
  function bolt(x, y, k) { g.save(); g.translate(x, y); g.scale(k, k); g.fillStyle = "#ffd34d"; g.strokeStyle = "#1d2b25"; g.lineWidth = 2.5; g.lineJoin = "round"; g.beginPath();
    [[4, -22], [-10, 3], [0, 3], [-6, 22], [11, -5], [1, -5], [8, -22]].forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.closePath(); g.fill(); g.stroke(); g.restore(); }
  function stopAll() { stopRaid(); stopBuild(); cancelAnimationFrame(raf); }

  /* ---------- v95: sound, made on the spot with Web Audio (no sound files) ---------- */
  const SND = (() => {
    let ac = null, out = null, noiseBuf = null, mus = null, chg = null; const last = {};
    const me = { on: localStorage.getItem("siege.sound") !== "off" };
    function ctx() {
      if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); out = ac.createGain(); out.gain.value = 0.7; out.connect(ac.destination);
        noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; } catch (e) { ac = null; return null; } }
      if (ac.state === "suspended") ac.resume();
      return ac;
    }
    // one note sliding from f0 to f1, with a quick attack and a fall-off
    function tone(f0, f1, dur, type = "sine", vol = 0.3, at = 0, dest = out) {
      const t = ac.currentTime + Math.max(0, at), o = ac.createOscillator(), v = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(vol, t + 0.008); v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(v).connect(dest); o.start(t); o.stop(t + dur + 0.02);
    }
    // a burst of filtered noise: bangs, cracks, shatters, whooshes
    function noise(dur, vol, type, f0, f1 = f0, at = 0, q = 1, dest = out) {
      const t = ac.currentTime + Math.max(0, at), s = ac.createBufferSource(), f = ac.createBiquadFilter(), v = ac.createGain();
      s.buffer = noiseBuf; s.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
      v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(vol, t + 0.01); v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(f).connect(v).connect(dest); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
    }
    const FX = {
      click: () => tone(900, 700, 0.05, "square", 0.05),
      tick: () => tone(1400, 1400, 0.025, "square", 0.03),
      "fire-sling": () => { tone(320, 120, 0.18, "triangle", 0.3); noise(0.12, 0.2, "bandpass", 1200, 400, 0, 2); },
      "fire-cannon": () => { noise(0.5, 0.9, "lowpass", 1500, 120); tone(110, 40, 0.4, "sine", 0.8); },
      "fire-mortar": () => { noise(0.35, 0.6, "lowpass", 900, 150); tone(160, 60, 0.3, "sine", 0.6); },
      "fire-ballista": () => { tone(200, 90, 0.12, "sawtooth", 0.25); noise(0.25, 0.3, "bandpass", 600, 3000, 0, 3); },
      "fire-rocket": () => { noise(0.9, 0.5, "bandpass", 300, 2500, 0, 1.5); tone(90, 300, 0.6, "sawtooth", 0.12); },
      boom: () => { noise(1.2, 1, "lowpass", 2200, 60); tone(80, 28, 0.8, "sine", 0.9); noise(0.15, 0.6, "highpass", 3000); },
      "hit-wood": () => { noise(0.08, 0.35, "bandpass", 700, 500, 0, 4); tone(220, 160, 0.08, "triangle", 0.25); },
      "hit-stone": () => { noise(0.12, 0.45, "lowpass", 500, 150); tone(110, 70, 0.12, "sine", 0.4); },
      "hit-glass": () => { tone(2600, 2400, 0.12, "sine", 0.12); tone(3700, 3500, 0.1, "sine", 0.08, 0.02); },
      "hit-weapon": () => { tone(520, 480, 0.25, "square", 0.08); noise(0.08, 0.3, "bandpass", 2000, 1500, 0, 6); },
      "break-wood": () => { noise(0.3, 0.7, "bandpass", 900, 300, 0, 1.5); tone(140, 70, 0.2, "triangle", 0.35); noise(0.05, 0.5, "highpass", 2500, 2500, 0.05); },
      "break-stone": () => { noise(0.5, 0.8, "lowpass", 900, 80); tone(70, 35, 0.4, "sine", 0.6); },
      "break-glass": () => { noise(0.45, 0.5, "highpass", 4000, 2500); [2900, 3600, 4400, 3100, 5200].forEach((f, i) => tone(f, f * 0.97, 0.18, "sine", 0.09, i * 0.035)); },
      "break-weapon": () => { noise(0.4, 0.6, "bandpass", 1500, 400, 0, 2); tone(300, 90, 0.35, "square", 0.12); },
      fire: () => noise(0.8, 0.5, "bandpass", 400, 1600),
      zap: () => { noise(0.6, 0.8, "highpass", 6000, 800); tone(1500, 60, 0.5, "sawtooth", 0.3); noise(0.9, 0.7, "lowpass", 1200, 60, 0.08); },
      wind: () => noise(2.6, 0.45, "bandpass", 300, 900, 0, 0.8),
      magnet: () => { tone(110, 90, 2, "sawtooth", 0.08); tone(55, 60, 2, "sine", 0.25); },
      pop: () => { tone(500, 900, 0.08, "square", 0.12); noise(0.1, 0.3, "highpass", 2000); },
      ouch: () => { tone(700, 300, 0.22, "square", 0.15); tone(500, 250, 0.25, "square", 0.12, 0.12); },
      win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.25, "square", 0.12, i * 0.11)),
    };
    me.play = (name) => { if (!me.on || !FX[name] || !ctx()) return; const now = performance.now(); if (now - (last[name] || 0) < 60) return; last[name] = now; try { FX[name](); } catch (e) {} };
    me.wake = () => { if (me.on) ctx(); };
    // the charging hum: a note that climbs with the power
    me.charge = (on) => {
      if (chg) { try { chg.stop(); } catch (e) {} chg = null; }
      if (!on || !me.on || !ctx()) return;
      const o = ac.createOscillator(), v = ac.createGain(); o.type = "square"; o.frequency.value = 200; v.gain.value = 0.04; o.connect(v).connect(out); o.start(); chg = o;
    };
    me.chargeTo = (p) => { if (chg) chg.frequency.setTargetAtTime(200 + p * 700, ac.currentTime, 0.02); };
    // the battle tune: four bars in A minor (Am F C G) of bass, drums and a little arpeggio, looped
    const CH = [[45, [69, 72, 76]], [41, [65, 69, 72]], [48, [64, 67, 72]], [43, [62, 67, 71]]], hz = (n) => 440 * Math.pow(2, (n - 69) / 12);
    const ARP = [0, -1, 1, -1, 2, -1, 1, 2, 0, -1, 1, -1, 2, 1, 0, -1], BASS = [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 0];
    me.music = (on) => {
      if (mus) { clearInterval(mus.timer); mus.bus.gain.setTargetAtTime(0, ac.currentTime, 0.1); mus = null; }
      if (!on || !me.on || !ctx()) return;
      const bus = ac.createGain(); bus.gain.value = 0.2; bus.connect(out);
      const st = 0.125; let n = 0, next = ac.currentTime + 0.1;
      const timer = setInterval(() => {
        if (next < ac.currentTime) next = ac.currentTime + 0.05; // after a pause, don't rush to catch up
        while (next < ac.currentTime + 0.25) {
          const step = n % 16, [root, arp] = CH[Math.floor(n / 16) % 4], at = next - ac.currentTime;
          if (BASS[step]) tone(hz(root), hz(root), st * 1.6, "triangle", 0.5, at, bus);
          if (ARP[step] >= 0) tone(hz(arp[ARP[step]]), hz(arp[ARP[step]]), st * 0.9, "square", 0.06, at, bus);
          if (step % 8 === 0) tone(150, 40, 0.18, "sine", 0.7, at, bus);
          if (step % 8 === 4) noise(0.12, 0.22, "highpass", 1800, 1800, at, 1, bus);
          if (step % 2 === 1) noise(0.03, 0.07, "highpass", 7000, 7000, at, 1, bus);
          next += st; n++;
        }
      }, 60);
      mus = { timer, bus };
    };
    me.toggle = () => { me.on = !me.on; localStorage.setItem("siege.sound", me.on ? "on" : "off"); if (!me.on) { me.music(false); me.charge(false); } else ctx(); };
    return me;
  })();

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
      c.strokeStyle = O; c.lineWidth = 26; c.lineCap = "butt"; c.lineJoin = "round"; c.beginPath(); c.moveTo(14, -22); c.arc(0, 0, 22, -Math.PI / 2, Math.PI / 2, true); c.lineTo(14, 22); c.stroke(); // a U opening toward the enemy
      c.strokeStyle = "#d62828"; c.lineWidth = 20; c.stroke();
      line("#dfe5ea", () => c.rect(12, -34, 18, 24)); line("#dfe5ea", () => c.rect(12, 10, 18, 24)); c.restore();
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
  function sky() { g.fillStyle = "#7cc4f5"; g.fillRect(-W, -H * 2, W * 3, H * 4); g.fillStyle = "#6b4f33"; g.fillRect(-W, GROUND, W * 3, H * 2);
    const bg = backdrop(); g.drawImage(bg, 0, 0); g.save(); g.scale(-1, 1); g.drawImage(bg, 0, 0); g.drawImage(bg, -2 * W, 0); g.restore(); } // mirrored copies fill wide screens past the field's edges
  const ground = () => M.Bodies.rectangle(W / 2, GROUND + 60, W * 4, 120, { isStatic: true, friction: 0.9, label: "ground" });
  // a loop of fixed physics steps, caught up in real time even when frames come slowly
  function runLoop(isLive, step, draw, speed = () => 1) { // speed < 1: slow motion (only how fast steps come, never what they do)
    let last = performance.now(), acc = 0;
    const loop = (now) => {
      if (!isLive()) return;
      acc += Math.min(250, now - last) * speed(); last = now;
      for (let i = 0; acc >= STEP && i < 15; i++) { step(); acc -= STEP; }
      draw(now);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
  }

  /* ---------- build mode: a sandbox with gravity ---------- */
  let B = null, tool = { m: "wood", s: "b", a: 0 };
  // v96: the build view starts on the whole plot (ground above the item bar), then zooms (pinch, wheel) and pans (two fingers)
  const BZ0 = 1.1, BCX = W / 2, BCY = GROUND - 180;
  const toBuild = ([x, y]) => [(x - VW / 2) / B.z + B.cx, (y - H / 2) / B.z + B.cy];
  function startBuild(house = data.house, keep = null) {
    const h = house, x0 = (W - cfg.plot.w) / 2;
    const engine = M.Engine.create({ enableSleeping: true });
    const bodies = h.pieces.map((pc) => { const b = makeBody(pc, x0); M.Sleeping.set(b, true); return b; });
    const mon = M.Bodies.circle(x0 + h.mon.x, GROUND - h.mon.y, MON_R, { density: 0.002, friction: 0.8, restitution: 0.1, label: "mon" });
    M.Sleeping.set(mon, true);
    M.Composite.add(engine.world, [ground(), ...bodies, mon]);
    B = { engine, x0, bodies, mon, sel: null, drag: null, ghost: null, pinch: null, pointers: new Map(), undo: keep ? keep.undo : [], z: keep ? keep.z : BZ0, cx: keep ? keep.cx : BCX, cy: keep ? keep.cy : BCY };
    if (!keep) { // start zoomed on the house itself: its top near the top bar, the ground just above the item bar
      const top = Math.max(160, h.mon.y + MON_R, ...h.pieces.map((pc) => { const d = dims(pc) || {}; return (pc.y || 0) + Math.max(d.w || 0, d.h || 0) / 2; })) + 90;
      B.z = Math.max(BZ0, Math.min(2.2, 0.57 * H / top)); B.cx = x0 + cfg.plot.w / 2; B.cy = GROUND - 0.22 * H / B.z; clampBuildCam();
    }
    monImg(S.me);
    buildBar();
    runLoop(() => B && B.engine === engine, () => M.Engine.update(engine, STEP), drawBuild);
    if (!keep) tips("build");
  }
  function stopBuild() { if (B) { M.Engine.clear(B.engine); B = null; } }
  const outOfPlot = (b) => { const x = b.position.x - B.x0, y = GROUND - b.position.y; return x < -40 || x > cfg.plot.w + 40 || y > cfg.plot.h || y < -30; };
  const blocksIn = () => B.bodies.filter((b) => !isWeapon(b.plugin.pc) && !isRubble(b.plugin.pc));
  function planCost() {
    const had = data.house.pieces.reduce((n, pc) => n + costOf(pc), 0);
    return Math.max(0, B.bodies.filter((b) => !outOfPlot(b)).reduce((n, b) => n + costOf(b.plugin.pc), 0) - had);
  }
  // Undo: the house as it stood before each change (up to 30 changes back)
  const stateOf = () => ({ pieces: B.bodies.map((b) => ({ ...b.plugin.pc, x: b.position.x - B.x0, y: GROUND - b.position.y, a: b.angle })), mon: { x: B.mon.position.x - B.x0, y: GROUND - B.mon.position.y } });
  function snap() { B.undo.push(stateOf()); if (B.undo.length > 30) B.undo.shift(); }
  function undo() { const st = B.undo.pop(); if (!st) return; const keep = { undo: B.undo, z: B.z, cx: B.cx, cy: B.cy }; stopBuild(); startBuild(st, keep); }
  function clampBuildCam() { B.cx = Math.max(B.x0 - 100, Math.min(B.x0 + cfg.plot.w + 100, B.cx)); B.cy = Math.max(GROUND - cfg.plot.h, Math.min(GROUND - 60, B.cy)); }
  function buildBar() {
    const bar = $q(".sg-bar"); bar.replaceChildren();
    const placed = new Set(B.bodies.filter((b) => isWeapon(b.plugin.pc)).map((b) => b.plugin.pc.s));
    const grp = (cls, items) => { const d = mk("div", "sg-group " + cls); items.forEach((it) => d.appendChild(slot({ ...it, on: () => { it.on(); buildBar(); } }))); return d; };
    bar.append(
      grp("mats", ["wood", "stone", "glass"].map((m) => ({ pic: picSprite(m, "b"), label: MAT[m].name, badge: `${cfg.mats[m]}🪙`, on: () => { tool.m = m; tool.w = null; }, pressed: !tool.w && tool.m === m }))),
      grp("shapes", Object.keys(SHAPE_NAME).map((s) => ({ pic: picSprite(tool.m, s), label: SHAPE_NAME[s], badge: `×${cfg.shapes[s].u}`, on: () => { tool.s = s; tool.w = null; }, pressed: !tool.w && tool.s === s }))),
      grp("guns", Object.keys(cfg.weapons).filter((w) => data.inv[w]).map((w) => ({ pic: picSprite("weapon", w), label: WEAPON[w].name.split(" ")[0], badge: placed.has(w) ? "✓" : "", on: () => { tool.w = w; }, pressed: tool.w === w, off: placed.has(w) }))),
      grp("tools", [["↶", "Undo", undo, !B.undo.length], ["⟲", "Turn", () => turnSel(-1), !B.sel], ["⟳", "Turn", () => turnSel(1), !B.sel], ["🗑", "Remove", delSel, !B.sel || B.sel === B.mon]].map(([text, label, on, off]) => ({ text, label, on, off }))),
    );
    const c = planCost(), save = mk("button", "sg-go", c ? `Save · ${c} 🪙` : "Save"); save.type = "button"; save.addEventListener("click", () => { SND.play("click"); saveHouse(save); });
    $q(".sg-act").replaceChildren(save);
    $q(".sg-title").textContent = `My house · ${blocksIn().length}/${cfg.maxBlocks}`;
    refocus();
  }
  function turnSel(dir) { const b = B.sel; if (!b) return; snap(); M.Sleeping.set(b, false); M.Body.setAngle(b, b.angle + dir * Math.PI / 12); M.Body.setAngularVelocity(b, 0); }
  function delSel() { const b = B.sel; if (!b || b === B.mon) return; snap(); M.Composite.remove(B.engine.world, b); B.bodies.splice(B.bodies.indexOf(b), 1); B.sel = null; }
  // what's under a finger: the piece itself, or failing that the nearest one within a fingertip
  function pickAt(x, y) {
    const all = [B.mon, ...B.bodies.slice().reverse()], r = 16 / B.z;
    for (const [dx, dy] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) { const hit = M.Query.point(all, { x: x + dx, y: y + dy })[0]; if (hit) return hit; }
    return null;
  }
  function endDrag() {
    const d = B.drag; B.drag = null;
    M.Body.setStatic(d.body, false); M.Sleeping.set(d.body, false);
    if (!d.moved) { B.undo.pop(); B.sel = B.sel === d.body ? null : d.body; } // only a tap: it selects, nothing to undo
    buildBar();
  }
  function place(x, y) {
    let pc;
    if (tool.w) { pc = { id: rid(), m: "weapon", s: tool.w, x: x - B.x0, y: GROUND - y, a: 0 }; tool.w = null; } // a weapon you own (one of each)
    else pc = { id: rid(), m: tool.m, s: tool.s, x: x - B.x0, y: GROUND - y, a: tool.a }; // dropped where you let go; gravity does the rest
    snap();
    const b = makeBody(pc, B.x0); M.Composite.add(B.engine.world, b); B.bodies.push(b); B.sel = b; buildBar();
  }
  function buildPointer(kind, pt, e) {
    const ps = B.pointers;
    if (kind === "down") ps.set(e.pointerId, pt); else if (kind === "move" && ps.has(e.pointerId)) ps.set(e.pointerId, pt); else if (kind === "up") ps.delete(e.pointerId);
    if (ps.size >= 2) { // two fingers: zoom and move the view; whatever one finger was doing stops
      if (B.drag) endDrag(); B.ghost = null;
      const [p1, p2] = [...ps.values()], mid = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2], d = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]) || 1;
      if (!B.pinch) B.pinch = { d, z: B.z, at: toBuild(mid) };
      else { B.z = Math.max(0.8, Math.min(2.6, B.pinch.z * d / B.pinch.d)); B.cx = B.pinch.at[0] - (mid[0] - VW / 2) / B.z; B.cy = B.pinch.at[1] - (mid[1] - H / 2) / B.z; clampBuildCam(); }
      return;
    }
    if (B.pinch) { if (!ps.size) B.pinch = null; return; } // wait for both fingers to lift
    const [x, y] = toBuild(pt);
    if (kind === "down") {
      const hit = pickAt(x, y);
      if (hit && hit.label === "rubble") { snap(); M.Composite.remove(B.engine.world, hit); B.bodies.splice(B.bodies.indexOf(hit), 1); SND.play("break-" + hit.plugin.pc.m); buildBar(); return; } // tap rubble to throw it away (free)
      if (hit) { snap(); B.drag = { body: hit, off: [hit.position.x - x, hit.position.y - y], from: [x, y], moved: false }; M.Body.setStatic(hit, true); return; }
      if (y > GROUND - 4 || x < B.x0 - 60 || x > B.x0 + cfg.plot.w + 60 || y < GROUND - cfg.plot.h - 40) { B.sel = null; buildBar(); return; }
      if (tool.w && B.bodies.some((b) => isWeapon(b.plugin.pc) && b.plugin.pc.s === tool.w)) return toast(`Your ${WEAPON[tool.w].name.toLowerCase()} is already in your house.`);
      if (!tool.w && blocksIn().length >= cfg.maxBlocks) return toast(`A house has at most ${cfg.maxBlocks} pieces.`);
      B.ghost = { x, y: Math.min(GROUND - 10, y) }; // a see-through piece follows your finger; let go to drop it
    } else if (kind === "move") {
      if (B.drag) { const d = B.drag; if (Math.hypot(x - d.from[0], y - d.from[1]) > 6) d.moved = true;
        M.Body.setPosition(d.body, { x: x + d.off[0], y: Math.min(GROUND - 10, y + d.off[1]) }); M.Body.setVelocity(d.body, { x: 0, y: 0 }); }
      else if (B.ghost) { B.ghost.x = x; B.ghost.y = Math.min(GROUND - 10, y); }
    } else if (kind === "up") {
      if (B.drag) endDrag();
      else if (B.ghost) { const gh = B.ghost; B.ghost = null; place(gh.x, gh.y); SND.play("hit-" + (tool.w ? "weapon" : tool.m)); }
    }
  }
  function drawBuild() {
    if (view !== "build" || !B) return;
    g.setTransform(1, 0, 0, 1, 0, 0); g.save(); g.translate(VW / 2, H / 2); g.scale(B.z, B.z); g.translate(-B.cx, -B.cy);
    sky();
    const x0 = B.x0, x1 = B.x0 + cfg.plot.w, top = GROUND - cfg.plot.h;
    g.save(); g.strokeStyle = "rgba(29,43,37,.35)"; g.lineWidth = 3; g.setLineDash([10, 10]);
    g.beginPath(); g.moveTo(x0, GROUND); g.lineTo(x0, top); g.lineTo(x1, top); g.lineTo(x1, GROUND); g.stroke(); g.restore();
    [x0, x1].forEach((x) => { g.fillStyle = "#8a5a2b"; g.fillRect(x - 5, GROUND - 40, 10, 40); g.fillStyle = "#e5383b"; g.fillRect(x - 5, GROUND - 52, 10, 12); });
    B.bodies.forEach((b) => shadowOf(b.position.x, b.position.y + dims(b.plugin.pc).h / 2, dims(b.plugin.pc).w)); shadowOf(B.mon.position.x, B.mon.position.y + MON_R, MON_R * 2);
    B.bodies.forEach((b) => pieceArt(b.plugin.pc, b.position.x, b.position.y, b.angle, 1, outOfPlot(b) ? "out" : B.sel === b ? "sel" : ""));
    monArt(S.me, B.mon.position.x, B.mon.position.y, false, B.sel === B.mon ? "sel" : "");
    if (B.ghost) { // the preview: see-through, with a line down to show where it will fall
      const pc = tool.w ? { id: "ghost", m: "weapon", s: tool.w } : { id: "ghost", m: tool.m, s: tool.s }, h = dims(pc).h;
      g.save(); g.strokeStyle = "rgba(29,43,37,.5)"; g.lineWidth = 2.5; g.setLineDash([6, 8]); g.beginPath(); g.moveTo(B.ghost.x, B.ghost.y + h / 2); g.lineTo(B.ghost.x, GROUND); g.stroke(); g.restore();
      g.globalAlpha = 0.55; pieceArt(pc, B.ghost.x, B.ghost.y, tool.w ? 0 : tool.a, 1, "sel"); g.globalAlpha = 1;
    }
    g.restore();
    const rub = B.bodies.filter((b) => isRubble(b.plugin.pc)).length;
    const msg = B.bodies.some(outOfPlot) ? "Red pieces are off your plot: they won't be saved." : rub ? `${rub} chunks of rubble from a raid: tap one to throw it away (free)` : "Touch and drag to place a piece · drag a piece to move it · two fingers to zoom";
    if (B.msg !== msg) { B.msg = msg; hint(msg); }
  }
  async function saveHouse(btn) {
    if (outOfPlot(B.mon)) return toast("Put your monster back on your plot first.");
    const keep = B.bodies.filter((b) => !outOfPlot(b));
    const pieces = keep.map((b) => ({ ...b.plugin.pc, x: b.position.x - B.x0, y: GROUND - b.position.y, a: b.angle }));
    btn.disabled = true;
    try {
      const d = await api("siege/house", { pieces, mon: { x: B.mon.position.x - B.x0, y: GROUND - B.mon.position.y } });
      data.house = d.house; S.me.coins = d.coins; renderCoins(); coins(); SND.play("win");
      toast((d.cost ? `House saved. ${d.cost} coins of new pieces.` : "House saved.") + (keep.length < B.bodies.length ? ` ${B.bodies.length - keep.length} off the plot left out.` : ""));
      const cam = { undo: [], z: B.z, cx: B.cx, cy: B.cy }; stopBuild(); startBuild(data.house, cam);
    } catch (e) { toast(e.message); btn.disabled = false; }
  }

  /* ---------- v96: first-time tips, one step at a time; the thing to tap pulses ---------- */
  const TIPS = {
    build: [[".sg-bar .mats", "Pick a material. Stone is strongest, glass breaks easily, wood is cheap."],
      [".sg-bar .shapes", "Pick a shape: a block, plank, beam, triangle or log."],
      [null, "Touch the field and drag: a see-through piece shows where it goes. Let go to drop it. Two fingers zoom and move the view."],
      [".sg-bar .tools", "Tap a piece to turn it or remove it. Undo takes back your last change."],
      [".sg-act .sg-go", "Happy with it? Save. You only pay for new pieces."]],
    fight: [[null, "Drag on the field to aim. The yellow arrow shows where your shot goes."],
      [".sg-shoot", "Hold FIRE. The power bar fills up and comes back down: let go at the power you want."],
      [".sg-bar .ammo", "Tap here to load other ammo. The button next to it picks the weapon you fire from."],
      [".sg-act .sg-go", "Out of ammo, or happy with the damage? Tap Finish to collect your loot."]],
  };
  const seenTips = () => { try { return JSON.parse(localStorage.getItem("siege.tips") || "{}"); } catch (e) { return {}; } };
  function unfocus() { root.querySelectorAll(".sg-focus").forEach((el) => el.classList.remove("sg-focus")); }
  function refocus() { const c = $q(".sg-coach"); if (c && c.dataset.sel) { const t = $q(c.dataset.sel); if (t) t.classList.add("sg-focus"); } }
  function tips(kind) {
    if (seenTips()[kind] || $q(".sg-coach")) return;
    let i = 0; const card = mk("div", "sg-coach"); card.setAttribute("role", "dialog"); card.setAttribute("aria-label", "How to play");
    const end = () => { unfocus(); card.remove(); localStorage.setItem("siege.tips", JSON.stringify({ ...seenTips(), [kind]: 1 })); };
    const step = () => {
      const [sel, text] = TIPS[kind][i]; card.dataset.sel = sel || ""; unfocus(); refocus();
      const next = mk("button", "sg-btn small gold", i < TIPS[kind].length - 1 ? "Next" : "Got it"), skip = mk("button", "sg-skip", "Skip tips"), row = mk("div", "sg-crow");
      next.type = skip.type = "button";
      next.addEventListener("click", () => { SND.play("click"); if (++i < TIPS[kind].length) step(); else end(); });
      skip.addEventListener("click", () => { SND.play("click"); end(); });
      row.append(skip, next);
      card.replaceChildren(mk("small", "", `Tip ${i + 1} of ${TIPS[kind].length}`), mk("p", "", text), row);
    };
    $q(".sg-body").appendChild(card); step();
  }

  /* ---------- raid mode ---------- */
  let R = null; // the running raid
  function raidList() {
    const panel = $q(".sg-panel");
    panel.append(mk("h3", "", "Pick a house to raid"), mk("p", "sg-note", `Every piece you knock down loots ${cfg.lootPerCoin}× its price, a hit on their monster ${cfg.lootHit} more, up to ${cfg.lootPct}% of their coins. Once a day each; their house stays as you leave it.`));
    if (!data.targets.length) panel.appendChild(mk("p", "sg-note", "Nobody else in your cave yet."));
    const ul = mk("ul", "sg-list");
    data.targets.forEach((p) => {
      const li = mk("li"), b = mk("button", "sg-btn small red", p.raidedByMe ? "Done today" : "Raid!");
      li.append(face(p), mk("b", "", p.name), mk("span", "", p.house ? `${p.pieces} pieces · ${p.raidsToday}/${cfg.raidsPerDay} raids today` : "No house yet"));
      b.type = "button"; b.disabled = !p.house || p.raidedByMe || p.raidsToday >= cfg.raidsPerDay;
      b.addEventListener("click", () => { SND.play("click"); startRaid(p); }); li.appendChild(b); ul.appendChild(li);
    });
    panel.appendChild(ul);
  }
  // a monster's face for a list row
  function face(p) { const im = mk("img", "sg-face"); im.alt = ""; if (p && p.monster != null) monImg(p).then((m) => { if (m) im.src = m.src; }); return im; }
  async function startRaid(p) {
    if (!Object.keys(cfg.ammo).some((a) => data.inv[a] > 0) && !Object.keys(WEAPON).some((w) => WEAPON[w].once && data.inv[w])) { toast("No ammo. Buy some in the shop."); return show("shop"); }
    let t; try { t = await api(`siege/house?pid=${encodeURIComponent(p.id)}`); } catch (e) { return toast(e.message); }
    if (!t.house) return toast(`${p.name} hasn't built a house yet.`);
    await scene({ target: t.house, from: data.house, owner: t.owner, raider: S.me });
    Object.assign(R, { p, ammo: Object.keys(cfg.ammo).find((a) => data.inv[a] > 0) || null, left: { ...data.inv } });
    fightHud(); raidBar(); tips("fight");
  }
  // v91: play a raid on my house again, shot for shot, on the houses as they stood
  async function playReplay(id) {
    let r; try { r = (await api(`siege/replay?id=${encodeURIComponent(id)}`)).raid; } catch (e) { return toast(e.message); }
    await scene({ target: r.scene.to, from: r.scene.from, owner: S.me, raider: { name: r.name, monster: r.monster ?? 0, color: r.color } });
    Object.assign(R, { rec: r, replay: r.shots.slice().sort((a, b) => a.s - b.s), splits: r.shots.filter((x) => x.k != null).map((x) => x.k).sort((a, b) => a - b) });
    fightHud(); hint(`Replay: ${r.name}'s raid on your house`);
  }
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
    const pn = $q(".sg-panel"); pn.hidden = true; pn.className = "sg-panel";
    await Promise.all([monImg(raider), monImg(owner)]);
    const engine = M.Engine.create({ enableSleeping: true }), world = engine.world;
    const TX = W - cfg.plot.w - 50, AX = 50;
    const blocks = target.pieces.map((pc) => { const b = makeBody(pc, TX); M.Sleeping.set(b, true); return b; });
    const mon = M.Bodies.circle(TX + target.mon.x, GROUND - target.mon.y, MON_R, { density: 0.002, friction: 0.8, restitution: 0.2, label: "mon" });
    M.Sleeping.set(mon, true);
    M.Composite.add(world, [ground(), ...blocks, mon]);
    const guns = gunsOf(from, AX), firing = Object.keys(guns).filter((w) => WEAPON[w] && !WEAPON[w].once);
    R = { owner, raider, from, engine, world, blocks, mon, TX, AX, guns, weapon: firing.includes("cannon") ? "cannon" : firing[0], used: new Set(),
      monHit: false, broken: new Set(), shots: [], ball: null, extra: [], done: false, debris: [], left: {}, step: 0, wind: 0, pull: 0, bolts: [],
      ang: -35 * RAD, zoom: 1.5, cam: null, fx: [], nums: [], trail: [], shake: 0, slowUntil: 0, settle: 0, lastHit: null, lastP: null, charge: null, pointers: new Map() };
    setAng(R.ang);
    view = "fight"; root.dataset.v = "fight"; $q(".sg-bar").replaceChildren(); $q(".sg-act").replaceChildren(); hint("");
    M.Events.on(engine, "collisionStart", (ev) => ev.pairs.forEach(({ bodyA, bodyB }) => { hurt(bodyA, bodyB); hurt(bodyB, bodyA); }));
    runLoop(() => R && R.engine === engine, tick, (now) => { R.debris = R.debris.filter((d) => (d.t -= 1000 / 30) > 0); drawRaid(now); }, () => (performance.now() < R.slowUntil ? 0.3 : 1));
    SND.music(true);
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
    if (sh.w === "fan") { R.wind = 150; R.used.add("fan"); SND.play("wind"); R.shake = Math.max(R.shake, 5); return; }
    if (sh.w === "magnet") { R.pull = 120; R.used.add("magnet"); SND.play("magnet"); R.shake = Math.max(R.shake, 4); return; }
    if (sh.ammo === "zap") return strike(sh.x);
    R.weapon = sh.w; launch(sh.ammo, sh.a, sh.p);
  }
  function replayEnd() {
    R.done = true;
    const r = R.rec;
    resultBoard(`${r.name}'s raid`, [`💥 ${r.broken} ${r.broken === 1 ? "piece" : "pieces"} down`, r.hit ? "🎯 Hit your monster" : null, `🪙 Took ${r.loot}`], [["Watch again", () => playReplay(r.id), "gold"], ["Back", "log", "blue"]]);
  }
  // damage from a hit: how fast they met, times the other body's weight (shots from bigger weapons hit harder)
  function hurt(a, other) {
    if (!R) return;
    const rel = Math.hypot(a.velocity.x - other.velocity.x, a.velocity.y - other.velocity.y);
    if (a.label === "ball") {
      if (other.label !== "ground" || a.plugin.ammo === "fire") a.plugin.touched = true;
      if (!a.plugin.hitAt) { a.plugin.hitAt = 1; if (!R.rec && a === R.ball) R.lastHit = [a.position.x, a.position.y]; } // where your last shot landed (an aiming aid)
    }
    if (a.label === "mon" && rel > 3 && other.label !== "ground") hitMon();
    if (a.label !== "block" || rel < 1.8) return;
    const d = rel * Math.min(other.isStatic ? a.mass : other.mass, 40) * 2.2 * (other.label === "ball" ? other.plugin.dmg || 1 : 1);
    a.plugin.hp -= d;
    if (other.label === "ball" || d >= 25) dmgNum(a, d);
    if (d > 10) SND.play("hit-" + a.plugin.pc.m);
    if (a.plugin.hp <= 0) breakBlock(a);
  }
  function hitMon() {
    if (R.monHit) return; R.monHit = true;
    SND.play("ouch"); R.shake = Math.max(R.shake, 10);
    const now = performance.now(); R.nums.push({ txt: "MONSTER HIT!", x: R.mon.position.x, y: R.mon.position.y - 60, t0: now, t: now });
  }
  function breakBlock(body) {
    if (!R || R.broken.has(body.plugin.pc.id)) return;
    R.broken.add(body.plugin.pc.id);
    const m = body.plugin.pc.m, { x, y } = body.position;
    for (let i = 0; i < 8; i++) R.debris.push({ x, y, vx: (Math.random() - 0.5) * 9, vy: -Math.random() * 8, t: 700, m });
    puff(x, y, 6, "smoke", m === "stone" ? "160,160,160" : m === "glass" ? "220,240,255" : "200,170,130", 3, 800, 12);
    if (m === "glass") puff(x, y, 12, "spark", "210,240,255", 8, 450, 5);
    SND.play("break-" + m); R.shake = Math.max(R.shake, 5);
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
      if (o.label === "block") { const dd = (1 - d / rad) * 160 * k; o.plugin.hp -= dd; dmgNum(o, dd); if (o.plugin.hp <= 0) breakBlock(o); } else if (d < rad * 0.7) hitMon();
    });
    R.flash = { x, y, t: performance.now(), r: rad };
    puff(x, y, 28, "spark", "255,200,80", 13, 550, 8); puff(x, y, 14, "smoke", "80,76,72", 4, 1300, 20);
    SND.play("boom"); R.shake = Math.max(R.shake, 24 * k); R.slowUntil = performance.now() + 220;
    M.Composite.remove(R.world, b); R.ball = null;
  }
  // a fire pot breaks and sets the wood near it burning (about 4 s, enough to burn away a block)
  function ignite(b) {
    const { x, y } = b.position;
    R.blocks.forEach((o) => { if (o.plugin.pc.m === "wood" && !R.broken.has(o.plugin.pc.id) && Math.hypot(o.position.x - x, o.position.y - y) < 95) o.plugin.burn = 240; });
    R.flash = { x, y, t: performance.now(), r: 80, fire: true };
    puff(x, y, 18, "spark", "255,150,40", 8, 600, 7); SND.play("fire"); R.shake = Math.max(R.shake, 6);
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
    puff(b.position.x, b.position.y, 10, "spark", "255,230,150", 6, 350, 5); SND.play("pop");
    return true;
  }
  // ZUPPER ZAP: lightning straight down at x; it burns through the first pieces it meets, top down
  function strike(x) {
    const hitList = [...R.blocks.filter((o) => !R.broken.has(o.plugin.pc.id)), R.mon].filter((o) => o.bounds.min.x <= x && o.bounds.max.x >= x).sort((p, q) => p.bounds.min.y - q.bounds.min.y);
    [260, 160, 90].forEach((dmg, i) => { const o = hitList[i]; if (!o) return; M.Sleeping.set(o, false);
      if (o.label === "mon") hitMon(); else { o.plugin.hp -= dmg; dmgNum(o, dmg); M.Body.applyForce(o, o.position, { x: 0, y: o.mass * 0.01 }); if (o.plugin.hp <= 0) breakBlock(o); } });
    const yEnd = hitList[Math.min(2, hitList.length - 1)] ? hitList[Math.min(2, hitList.length - 1)].position.y : GROUND;
    const now = performance.now(); R.bolts.push({ x, y: yEnd, t: now, seed: R.step });
    puff(x, yEnd, 20, "spark", "255,250,180", 10, 500, 6); SND.play("zap"); R.shake = Math.max(R.shake, 16); R.slowUntil = now + 180; R.settle = now + 1500;
  }
  function launch(ammo, ang, p) {
    const a = AMMO[ammo], wp = WEAPON[R.weapon] || WEAPON.sling, at = launchAt(), sp = wp.speed * p;
    const ball = M.Bodies.circle(at[0], at[1], a.r, { density: a.density, restitution: 0.25, friction: 0.5, label: "ball" });
    ball.plugin = { ammo, at: R.step, dmg: wp.dmg || 1, lift: wp.lift || 0, liftFor: wp.liftFor || 0, boom: wp.boom || 0 };
    M.Composite.add(R.world, ball); M.Body.setVelocity(ball, { x: Math.cos(ang) * sp, y: Math.sin(ang) * sp });
    R.ball = ball; R.trail = [];
    // the kick: a muzzle flash, a puff of smoke, a bang and a shake
    R.muzzle = { x: at[0], y: at[1], a: ang, t: performance.now() };
    puff(at[0] + Math.cos(ang) * 20, at[1] + Math.sin(ang) * 20, 7, "smoke", "235,235,235", 3, 700, 10);
    SND.play("fire-" + (WEAPON[R.weapon] ? R.weapon : "sling")); R.shake = Math.max(R.shake, { cannon: 10, mortar: 8, rocket: 6, ballista: 5 }[R.weapon] || 2);
  }
  // render-only effects (never touch the physics): sparks, smoke, floating damage numbers
  function puff(x, y, n, kind, col, spd = 6, life = 600, r = 6) {
    if (!R) return;
    for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, s = spd * (0.3 + Math.random() * 0.7);
      R.fx.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - (kind === "smoke" ? 1 : 2), life, max: life, col, r: r * (0.6 + Math.random() * 0.8), kind }); }
  }
  function dmgNum(o, d) {
    if (!R || d < 4) return;
    const now = performance.now(), n = R.nums.find((q) => q.o === o && now - q.t < 260);
    if (n) { n.v += d; n.t = now; n.t0 = Math.max(n.t0, now - 300); } else R.nums.push({ o, x: o.position.x, y: o.position.y - 24, v: d, t: now, t0: now });
  }
  function drawFx(dt, now) {
    const f = dt / 16.7;
    R.fx = R.fx.filter((p) => (p.life -= dt) > 0);
    R.fx.forEach((p) => { const k = p.life / p.max; p.x += p.vx * f; p.y += p.vy * f;
      if (p.kind === "smoke") { p.vx *= 0.95; p.vy = p.vy * 0.95 - 0.03 * f; g.fillStyle = `rgba(${p.col},${0.5 * k})`; g.beginPath(); g.arc(p.x, p.y, p.r * (2.2 - k), 0, 7); g.fill(); }
      else { p.vy += 0.35 * f; g.strokeStyle = `rgba(${p.col},${k})`; g.lineWidth = p.r * 0.6; g.lineCap = "round"; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 2, p.y - p.vy * 2); g.stroke(); } });
    R.nums = R.nums.filter((n) => now - n.t0 < 1100);
    g.textAlign = "center"; g.lineJoin = "round";
    R.nums.forEach((n) => { const age = (now - n.t0) / 1100, pop = Math.max(1, 1.5 - (now - n.t) / 150), big = !n.txt && n.v >= 100;
      g.globalAlpha = Math.min(1, 2 - age * 2); g.font = `900 ${Math.round((n.txt ? 40 : big ? 44 : n.v >= 40 ? 34 : 28) * pop)}px 'Barlow Semi Condensed',sans-serif`;
      const txt = n.txt || `-${Math.round(n.v)}`, y = n.y - age * 80;
      g.strokeStyle = "#1d2b25"; g.lineWidth = 7; g.strokeText(txt, n.x, y); g.fillStyle = n.txt ? "#ff5a5f" : big ? "#ffd34d" : "#fff"; g.fillText(txt, n.x, y); });
    g.globalAlpha = 1;
  }
  // v96: the bar at the bottom is two big buttons, your weapon and your ammo; each opens a chooser. Gadgets sit above FIRE, Finish in the top bar.
  function raidBar() {
    const bar = $q(".sg-bar"); bar.replaceChildren();
    const w = WEAPON[R.weapon] ? R.weapon : "sling", a = R.ammo;
    bar.append(bigBtn("guns", picSprite("weapon", w), WEAPON[w].name, "Weapon ▴"),
      bigBtn("ammo", a ? picAmmo(a) : null, a ? (a === "zap" ? "ZUPPER ZAP" : AMMO[a].name) : "No ammo", a ? `×${R.left[a] || 0} left ▴` : "Buy more in the shop"));
    const once = mk("div");
    ["fan", "magnet"].filter((g2) => R.guns[g2]).forEach((g2) => once.appendChild(slot({ pic: picSprite("weapon", g2), label: g2 === "fan" ? "Fan" : "Magnet", badge: R.used.has(g2) ? "used" : "1×", on: () => useOnce(g2), off: R.used.has(g2) || !!R.ball })));
    $q(".sg-skills").replaceChildren(...once.children); // the once-a-raid gadgets sit above FIRE, like skills
    const fin = mk("button", "sg-go", R.shots.length ? "Finish" : "Give up"); fin.type = "button"; fin.addEventListener("click", () => { SND.play("click"); R.shots.length ? finish() : show("raid"); });
    $q(".sg-act").replaceChildren(fin);
    renderPick(); fightHint(); refocus();
  }
  function bigBtn(kind, pic, name, sub) {
    const b = mk("button", "sg-big " + kind); b.type = "button"; b.setAttribute("aria-expanded", String(R.pick === kind));
    if (pic) b.appendChild(pic);
    const t = mk("span"); t.append(mk("b", "", name), mk("small", "", sub)); b.appendChild(t);
    b.addEventListener("click", () => { SND.play("click"); R.pick = R.pick === kind ? null : kind; raidBar(); });
    return b;
  }
  // the chooser that pops up over the two buttons
  function renderPick() {
    let box = $q(".sg-pick");
    if (!R.pick) { if (box) box.remove(); return; }
    if (!box) { box = mk("div", "sg-pick"); $q(".sg-hud").appendChild(box); }
    const row = mk("div", "sg-group");
    if (R.pick === "guns") Object.keys(R.guns).filter((w) => WEAPON[w] && !WEAPON[w].once).forEach((w) => row.appendChild(slot({ pic: picSprite("weapon", w), label: WEAPON[w].name.split(" ")[0], on: () => { R.pick = null; pickWeapon(w); }, pressed: R.weapon === w })));
    else Object.keys(cfg.ammo).filter((a) => R.left[a] > 0 || R.ammo === a).forEach((a) => row.appendChild(slot({ pic: picAmmo(a), label: a === "zap" ? "ZAP" : AMMO[a].name.split(" ")[0], badge: `×${R.left[a] || 0}`, on: () => { R.pick = null; R.ammo = a; raidBar(); }, pressed: R.ammo === a, off: !(R.left[a] > 0) })));
    box.replaceChildren(mk("b", "", R.pick === "guns" ? "Fire from" : "Load · buy more in the shop"), row);
  }
  function fightHint() {
    if (!R || R.rec || R.done) return;
    hint(R.ammo === "zap" ? "Tap their house: lightning strikes there" : R.ball && R.ball.plugin.ammo === "cluster" && !R.ball.plugin.split ? "Tap now to split it!"
      : !R.ammo ? "Out of ammo. Finish the raid, or buy more in the shop." : "Drag to aim · hold FIRE, let go to shoot");
  }
  function pickWeapon(w) { R.weapon = w; setAng(R.ang); raidBar(); }
  function record(shot) { R.shots.push(shot); act(shot); if (shot.ammo) { R.left[shot.ammo]--; if (!(R.left[shot.ammo] > 0)) R.ammo = Object.keys(cfg.ammo).find((x) => R.left[x] > 0) || null; } raidBar(); }
  function useOnce(w) { if (R.done || R.used.has(w) || R.ball || R.shots.length >= cfg.shots) return; record({ w, s: R.step }); }
  const canFire = () => R && !R.done && !R.rec && R.ammo && R.ammo !== "zap" && R.left[R.ammo] > 0 && !R.ball && R.shots.length < cfg.shots;
  const splittable = () => R && !R.rec && R.ball && R.ball.plugin.ammo === "cluster" && !R.ball.plugin.split;
  function doSplit() { if (split()) { R.shots[R.shots.length - 1].k = R.step; fightHint(); } }
  // angle: 0 is level, up to straight up (-90°); a little below level is allowed; the mortar only fires steeply
  function setAng(a) { const wp = WEAPON[R.weapon] || {}; R.ang = wp.steep ? Math.max(-85 * RAD, Math.min(-55 * RAD, a)) : Math.max(-90 * RAD, Math.min(40 * RAD, a)); }
  function nudge(d) { if (!R || R.rec || R.done) return; setAng(R.ang - d * RAD); SND.play("tick"); }
  // hold FIRE: the power climbs to full and back down; let go to shoot
  const chargeP = (now) => { const t = ((now - R.charge.t0) / 1500) % 2; return t < 1 ? t : 2 - t; };
  function chargeStart() {
    if (!R || R.rec || R.done) return;
    if (R.pick) { R.pick = null; raidBar(); }
    if (splittable()) return doSplit();
    if (R.ammo === "zap") return hint("Tap their house: lightning strikes there", true);
    if (!canFire()) return;
    R.charge = { t0: performance.now() }; SND.charge(true); R.hud.shoot.classList.add("on");
  }
  function chargeEnd() {
    if (!R || !R.charge) return;
    const p = chargeP(performance.now()); R.charge = null; SND.charge(false); R.hud.shoot.classList.remove("on");
    if (p < 0.04 || !canFire()) return;
    R.lastP = p;
    record({ w: R.weapon, ammo: R.ammo, a: +R.ang.toFixed(5), p: +p.toFixed(3), s: R.step });
  }
  function fightHud() {
    const hud = $q(".sg-hud"); hud.hidden = false; hud.classList.toggle("watch", !!R.rec);
    R.hud = { fill: hud.querySelector(".sg-pow i"), last: hud.querySelector(".sg-pow b"), out: hud.querySelector(".sg-ang output"), shoot: hud.querySelector(".sg-shoot"), deg: null, key: null };
    R.hud.shoot.classList.remove("on");
  }
  function hudFrame(now) {
    const h = R.hud; if (!h || R.rec) return;
    const p = R.charge ? chargeP(now) : 0;
    h.fill.style.clipPath = `inset(0 ${(100 - p * 100).toFixed(1)}% 0 0 round 999px)`;
    if (R.charge) SND.chargeTo(p);
    const deg = Math.round(-R.ang / RAD); if (h.deg !== deg) { h.deg = deg; h.out.textContent = deg + "°"; }
    const key = `${R.lastP}|${canFire()}|${splittable()}|${R.ammo}`;
    if (h.key !== key) { h.key = key;
      h.last.hidden = R.lastP == null; if (R.lastP != null) h.last.style.left = (R.lastP * 100).toFixed(1) + "%";
      h.shoot.textContent = splittable() ? "SPLIT!" : R.ammo === "zap" ? "ZAP" : "FIRE"; h.shoot.disabled = !canFire() && !splittable() && R.ammo !== "zap"; fightHint(); }
  }
  // the camera: on your weapon while you aim, chasing the shot while it flies, on their house while it falls
  const zMin = () => Math.max(1, VW / W);
  const zoomClamp = (z) => Math.max(zMin(), Math.min(2.2, z));
  function camAim(dt, now) {
    const z0 = zMin(), b = R.ball; let z, cx, cy;
    if (b) { z = Math.max(z0, 1.3); cx = b.position.x + b.velocity.x * 10; cy = b.position.y + b.velocity.y * 6; }
    else if (now < R.settle || R.wind > 0 || R.pull > 0 || R.done || (R.ammo === "zap" && !R.rec)) { z = Math.max(z0, 1.15); cx = R.TX + cfg.plot.w / 2; cy = GROUND - 0.2 * H / z; }
    else { z = zoomClamp(R.zoom); const at = launchAt(); cx = VW / z / 2; cy = Math.min(GROUND - 0.2 * H / z, at[1] + 0.12 * H / z); } // ground at 70% of the screen, above the item bar
    const hw = VW / z / 2, hh = H / z / 2;
    cx = Math.max(hw, Math.min(W - hw, cx)); cy = Math.max(hh - 500, Math.min(H + 140 - hh, cy));
    if (!R.cam) R.cam = { x: cx, y: cy, z };
    const k = 1 - Math.exp(-dt / (b ? 110 : 260));
    R.cam.x += (cx - R.cam.x) * k; R.cam.y += (cy - R.cam.y) * k; R.cam.z += (z - R.cam.z) * k;
  }
  const camInv = (pt) => { const c = R.cam; return c ? [(pt[0] - VW / 2) / c.z + c.x, (pt[1] - H / 2) / c.z + c.y] : pt; };
  // the aim: a protractor at the muzzle, an arrow as long as the power, and a red X where your last shot landed
  function drawAim(at, a, p, dial) {
    const [lx, ly] = at;
    g.save(); g.translate(lx, ly);
    if (dial) { g.strokeStyle = "rgba(255,255,255,.8)"; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, 78, -Math.PI / 2, 0); g.stroke();
      for (let d = 0; d <= 90; d += 15) { const t = -d * RAD; g.beginPath(); g.moveTo(Math.cos(t) * 70, Math.sin(t) * 70); g.lineTo(Math.cos(t) * 88, Math.sin(t) * 88); g.stroke(); } }
    const L = 70 + 100 * p; g.rotate(a);
    g.strokeStyle = "#1d2b25"; g.lineWidth = 13; g.lineCap = "round"; g.beginPath(); g.moveTo(22, 0); g.lineTo(L, 0); g.stroke();
    g.strokeStyle = "#ffd34d"; g.lineWidth = 7; g.stroke();
    g.fillStyle = "#ffd34d"; g.strokeStyle = "#1d2b25"; g.lineWidth = 3; g.lineJoin = "round"; g.beginPath(); g.moveTo(L + 24, 0); g.lineTo(L - 4, -16); g.lineTo(L - 4, 16); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }
  const titleOf = () => (R.rec ? `Replay: ${R.raider.name} → you` : `${R.owner.name}'s house`) + ` · 💥 ${R.broken.size}`;
  function drawRaid(now) {
    const dt = Math.min(100, now - (R.lastDraw || now)); R.lastDraw = now;
    if (R.hadBall && !R.ball) { R.settle = now + 1500; if (!R.rec && !R.done) raidBar(); } R.hadBall = !!R.ball;
    if (R.shownDown !== R.broken.size) { R.shownDown = R.broken.size; $q(".sg-title").textContent = titleOf(); }
    camAim(dt, now); R.shake = R.shake > 0.3 ? R.shake * Math.exp(-dt / 110) : 0;
    const c = R.cam, sx = (Math.random() - 0.5) * R.shake, sy = (Math.random() - 0.5) * R.shake;
    g.setTransform(c.z, 0, 0, c.z, VW / 2 - c.x * c.z + sx, H / 2 - c.y * c.z + sy);
    sky();
    R.from.pieces.forEach((pc) => shadowOf(R.AX + pc.x, GROUND - pc.y + dims(pc).h / 2, dims(pc).w));
    R.from.pieces.forEach((pc) => pieceArt(pc, R.AX + pc.x, GROUND - pc.y, pc.a || 0));
    if (R.guns.roofSling) pieceArt({ m: "weapon", s: "sling", id: "roof" }, R.guns.sling[0], R.guns.sling[1] + 38, 0);
    monArt(R.raider, R.AX + R.from.mon.x, GROUND - R.from.mon.y);
    if (!R.rec && !R.done && !R.ball && R.ammo && R.ammo !== "zap") {
      if (R.guns[R.weapon]) { const [gx, gy] = R.guns[R.weapon]; g.strokeStyle = "rgba(255,211,77,.9)"; g.lineWidth = 4; g.setLineDash([6, 6]); g.beginPath(); g.arc(gx, gy, 26, 0, 7); g.stroke(); g.setLineDash([]); }
      drawAim(launchAt(), R.ang, R.charge ? chargeP(now) : R.lastP ?? 0.5, true);
      if (R.lastHit) { const [hx, hy] = R.lastHit; g.strokeStyle = "rgba(214,40,40,.85)"; g.lineWidth = 6; g.lineCap = "round"; g.beginPath(); g.moveTo(hx - 13, hy - 13); g.lineTo(hx + 13, hy + 13); g.moveTo(hx + 13, hy - 13); g.lineTo(hx - 13, hy + 13); g.stroke(); }
    }
    if (R.aimShow && R.step < R.aimShow.until) drawAim(R.aimShow.at, R.aimShow.a, R.aimShow.p, false); // a replay: show the aim for a moment
    R.blocks.forEach((b) => { if (!R.broken.has(b.plugin.pc.id)) shadowOf(b.position.x, b.position.y + dims(b.plugin.pc).h / 2, dims(b.plugin.pc).w); });
    R.blocks.forEach((b) => { if (!R.broken.has(b.plugin.pc.id)) pieceArt(b.plugin.pc, b.position.x, b.position.y, b.angle, b.plugin.hp / b.plugin.max, "", b.plugin.burn > 0); });
    monArt(R.owner, R.mon.position.x, R.mon.position.y, R.monHit);
    R.debris.forEach((d) => { d.x += d.vx; d.y += d.vy; d.vy += 0.5; d.r = (d.r || 0) + d.vx * 0.05; g.save(); g.translate(d.x, d.y); g.rotate(d.r); g.fillStyle = MAT[d.m].fill; g.strokeStyle = MAT[d.m].line; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-6, -4); g.lineTo(5, -6); g.lineTo(6, 4); g.lineTo(-4, 6); g.closePath(); g.fill(); g.stroke(); g.restore(); });
    if (R.ball) { R.trail.push([R.ball.position.x, R.ball.position.y]); if (R.trail.length > 18) R.trail.shift(); } else R.trail.length = 0;
    R.trail.forEach(([x, y], i) => { const k = i / R.trail.length; g.fillStyle = `rgba(255,255,255,${0.55 * k})`; g.beginPath(); g.arc(x, y, 3 + 9 * k, 0, 7); g.fill(); });
    [R.ball, ...R.extra].filter(Boolean).forEach((b) => ammoArt(b.plugin.ammo, b.position.x, b.position.y, b.circleRadius, b.angle, b.plugin.lift >= 1 && R.step - b.plugin.at < (b.plugin.liftFor || 1e9)));
    if (R.muzzle && now - R.muzzle.t < 160) { const k = 1 - (now - R.muzzle.t) / 160; g.save(); g.translate(R.muzzle.x, R.muzzle.y); g.rotate(R.muzzle.a); g.fillStyle = `rgba(255,220,120,${k})`;
      g.beginPath(); g.moveTo(0, -20 * k); g.lineTo(80 * k, 0); g.lineTo(0, 20 * k); g.closePath(); g.fill(); g.beginPath(); g.arc(0, 0, 24 * k, 0, 7); g.fill(); g.restore(); }
    if (R.wind > 0) { g.strokeStyle = "rgba(255,255,255,.75)"; g.lineWidth = 3; for (let i = 0; i < 14; i++) { const y = 260 + ((i * 97) % 520), x = ((now / 3 + i * 230) % (W + 300)) - 150; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 60, y - 10, x + 120, y); g.stroke(); } }
    if (R.pull > 0 && R.guns.magnet) { const [mx, my] = R.guns.magnet; g.strokeStyle = "rgba(214,40,40,.35)"; g.lineWidth = 3; for (let i = 0; i < 5; i++) { const k = ((now / 400 + i / 5) % 1); g.beginPath(); g.arc(mx, my, 40 + k * 900, -0.5, 0.5); g.stroke(); } }
    R.bolts = R.bolts.filter((bo) => now - bo.t < 450);
    R.bolts.forEach((bo) => { const r = seeded(bo.seed + 11), k = 1 - (now - bo.t) / 450; g.strokeStyle = `rgba(255,250,170,${k})`; g.lineWidth = 7; g.shadowColor = "#fff6b0"; g.shadowBlur = 20; g.beginPath(); g.moveTo(bo.x + (r() - 0.5) * 40, -600);
      for (let y = -600; y < bo.y; y += 60) g.lineTo(bo.x + (r() - 0.5) * 50, y); g.lineTo(bo.x, bo.y); g.stroke(); g.shadowBlur = 0; });
    if (R.flash && now - R.flash.t < 350) { const k = (now - R.flash.t) / 350; g.fillStyle = R.flash.fire ? `rgba(255,120,30,${1 - k})` : `rgba(255,190,60,${1 - k})`; g.beginPath(); g.arc(R.flash.x, R.flash.y, R.flash.r * (0.35 + 0.7 * k), 0, 7); g.fill();
      g.strokeStyle = `rgba(255,255,255,${0.8 * (1 - k)})`; g.lineWidth = 10 * (1 - k); g.beginPath(); g.arc(R.flash.x, R.flash.y, R.flash.r * (0.4 + 1.1 * k), 0, 7); g.stroke(); }
    drawFx(dt, now);
    g.setTransform(1, 0, 0, 1, 0, 0);
    R.bolts.forEach((bo) => { g.fillStyle = `rgba(255,255,220,${(1 - (now - bo.t) / 450) * 0.3})`; g.fillRect(0, 0, VW, H); }); // the sky lights up
    hudFrame(now);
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
    if (view === "build") { if (B) buildPointer(kind, pt, e); return; }
    if (view !== "fight" || !R || R.done || R.rec) return;
    const ps = R.pointers;
    if (kind === "down") ps.set(e.pointerId, pt); else if (kind === "move" && ps.has(e.pointerId)) ps.set(e.pointerId, pt); else if (kind === "up") ps.delete(e.pointerId);
    if (ps.size >= 2) { // two fingers: zoom
      const [p1, p2] = [...ps.values()], d = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]) || 1;
      if (R.pinch) R.zoom = zoomClamp(R.pinch.z * d / R.pinch.d); else R.pinch = { d, z: R.zoom };
      R.aiming = false; return;
    }
    if (kind === "up") { if (!ps.size) R.pinch = null; R.aiming = false; return; }
    const w = camInv(pt);
    if (kind === "down" && R.pick) { R.pick = null; raidBar(); return; } // a tap outside the chooser closes it
    if (kind === "down") {
      if (splittable()) return doSplit();
      if (R.ammo === "zap" && R.left.zap > 0 && !R.ball && w[0] > R.TX - 40 && R.shots.length < cfg.shots) { record({ w: "sling", ammo: "zap", x: Math.round(w[0]), s: R.step }); return; }
      const other = Object.keys(R.guns).find((k) => k !== R.weapon && WEAPON[k] && !WEAPON[k].once && Math.hypot(R.guns[k][0] - w[0], R.guns[k][1] - w[1]) < 45);
      if (other) { SND.play("click"); return pickWeapon(other); } // tap another of your weapons to fire from it
      R.aiming = true; e.preventDefault();
    }
    if (R.aiming && kind !== "up") { const [lx, ly] = launchAt(); if (Math.hypot(w[0] - lx, w[1] - ly) > 30) setAng(Math.atan2(w[1] - ly, w[0] - lx)); } // point where you want it to go
  }
  async function finish() {
    if (!R || R.done) return; R.done = true; R.charge = null; SND.charge(false);
    // anything knocked well out of place (moved over 1.5 blocks or turned more than ~50°) counts as down, like the pieces that broke
    const down = new Set(R.broken);
    R.blocks.forEach((b) => { const p = b.plugin, da = Math.abs(((b.angle - p.a0) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
      if (b.label === "block" && !R.broken.has(p.pc.id) && (Math.hypot(b.position.x - p.x0, b.position.y - p.y0) > 66 || da > 0.9)) down.add(p.pc.id); });
    // where everything ended up: their house stays like this
    const end = R.blocks.filter((b) => !R.broken.has(b.plugin.pc.id)).map((b) => ({ id: b.plugin.pc.id, x: +(b.position.x - R.TX).toFixed(1), y: +(GROUND - b.position.y).toFixed(1), a: +b.angle.toFixed(4) }));
    const raid = R; R.pick = null; renderPick(); $q(".sg-bar").replaceChildren(); $q(".sg-act").replaceChildren(); $q(".sg-hud").hidden = true; hint("Counting the damage…");
    try {
      const d = await api("siege/raid", { to: raid.p.id, shots: raid.shots, broken: [...raid.broken], down: [...down], hit: raid.monHit, end,
        endMon: { x: raid.mon.position.x - raid.TX, y: GROUND - raid.mon.position.y } });
      const s = await api("siege"); data = s; S.me.coins = s.coins; renderCoins(); coins();
      if (R !== raid) return;
      SND.play("win");
      resultBoard("Raid complete!", [`💥 ${d.broken.length} ${d.broken.length === 1 ? "piece" : "pieces"} down`, d.hit ? "🎯 Monster hit!" : null, `🪙 +${d.loot} looted from ${raid.owner.name}`], [["Raid again", "raid", "red"], ["Home", "home", "blue"]]);
    } catch (e) { if (R === raid) resultBoard("Didn't count", [e.message], [["Back", "raid", "blue"]]); }
  }
  // a board over the field at the end of a raid or a replay
  function resultBoard(title, lines, btns) {
    hint("");
    const panel = $q(".sg-panel"); panel.replaceChildren(); panel.className = "sg-panel result"; panel.hidden = false;
    panel.appendChild(mk("h2", "sg-ribbon", title));
    lines.filter(Boolean).forEach((l) => panel.appendChild(mk("p", "sg-res", l)));
    const row = mk("div", "sg-row");
    btns.forEach(([label, to, col]) => { const b = mk("button", "sg-btn small " + col, label); b.type = "button"; b.addEventListener("click", () => { SND.play("click"); typeof to === "function" ? to() : show(to); }); row.appendChild(b); });
    panel.appendChild(row);
  }
  function stopRaid() { if (R) { SND.music(false); SND.charge(false); M.Events.off(R.engine); M.Engine.clear(R.engine); R = null; } }

  /* ---------- the shop and the raid log ---------- */
  function shop() {
    const panel = $q(".sg-panel");
    panel.append(mk("h3", "", "Shop"), mk("p", "sg-note", "Weapons are yours for good: place them in My house to fire from them. Ammo works in every weapon."));
    const item = (grid, key, name, desc, price, owned, buyN, pic) => {
      const d = mk("div", "sg-item"); d.appendChild(pic);
      d.append(mk("b", "", name), mk("span", "", desc), mk("em", "", owned));
      buyN.forEach((n) => { const b = mk("button", "sg-btn small gold", price * n ? `${n > 1 ? n + " for " : ""}${price * n} 🪙` : "Free"); b.type = "button";
        if (key in cfg.weapons && data.inv[key]) { b.disabled = true; b.textContent = "Yours"; }
        b.addEventListener("click", () => buy(b, key, n, price * n)); d.appendChild(b); });
      grid.appendChild(d);
    };
    const guns = mk("div", "sg-shop"), ammo = mk("div", "sg-shop");
    Object.keys(cfg.weapons).filter((w) => w !== "sling").forEach((w) => item(guns, w, WEAPON[w].name, WEAPON[w].desc, cfg.weapons[w].price, data.inv[w] ? "Owned" : "", [1], picSprite("weapon", w)));
    Object.keys(cfg.ammo).forEach((a) => item(ammo, a, AMMO[a].name, AMMO[a].desc, cfg.ammo[a], `You have ${data.inv[a] || 0}`, cfg.ammo[a] >= 20 ? [1, 3] : [1, 10], picAmmo(a)));
    panel.append(mk("h4", "", "Weapons"), guns, mk("h4", "", "Ammo"), ammo);
  }
  async function buy(btn, item, n, price) {
    SND.play("click");
    if (!btn.classList.contains("ask")) { btn.classList.add("ask"); btn._txt = btn.textContent; btn.textContent = `Buy for ${price}?`; clearTimeout(btn._t); btn._t = setTimeout(() => { btn.classList.remove("ask"); btn.textContent = btn._txt; }, 3500); return; }
    clearTimeout(btn._t); btn.disabled = true;
    const top = $q(".sg-panel").scrollTop;
    try { const d = await api("siege/buy", { item, n }); data.inv = d.inv; S.me.coins = d.coins; renderCoins(); coins(); SND.play("win"); toast(item in cfg.weapons ? `Bought! Place your ${WEAPON[item].name.toLowerCase()} in your house to use it.` : "Bought!"); show("shop"); $q(".sg-panel").scrollTop = top; }
    catch (e) { toast(e.message); btn.disabled = false; btn.classList.remove("ask"); btn.textContent = btn._txt; }
  }
  function raidLog() {
    const panel = $q(".sg-panel"); panel.appendChild(mk("h3", "", "Who raided my house"));
    const rub = data.house.pieces.filter(isRubble).length;
    if (rub) { const b = mk("button", "sg-btn small green", `Clear ${rub} chunks of rubble`); b.type = "button"; b.addEventListener("click", () => { SND.play("click"); show("build"); }); panel.appendChild(b); }
    if (!data.raids.length) { panel.appendChild(mk("p", "sg-note", "Nobody yet. Build it strong!")); return; }
    const ul = mk("ul", "sg-list");
    data.raids.forEach((r) => { const li = mk("li"), dt = new Date(r.at);
      li.append(face(r), mk("b", "", r.name), mk("span", "", `${dt.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} · ${r.broken} pieces down${r.hit ? " · hit your monster" : ""} · took ${r.loot} 🪙`));
      if (r.replay) { const w = mk("button", "sg-btn small blue", "▶ Watch"); w.type = "button"; w.addEventListener("click", () => { SND.play("click"); playReplay(r.id); }); li.appendChild(w); }
      ul.appendChild(li); });
    panel.appendChild(ul);
  }

  window.SIEGE_GAME = { open };
})();
