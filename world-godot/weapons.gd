## The cannon's six weapons and what they do to buildings (v1.14): the ammo rack, how each shell flies, looks and bursts, and
## what comes down once a building's supports are gone. The server flies every shot again by the same rules, so WEAPONS,
## SPREAD, BURNS, SPAN, LOAD, advance, opened, struck and collapse must match handler.mjs (WORLD, flyShell, blastPlot, collapse).
## --autotest prints landings and collapses; test/world.test.mjs holds the server to the same numbers.
extends Node

const WEAPONS := {
	"shell": {"name": "SHELL", "vmin": 12.0, "vmax": 58.0, "blast": 2.6, "tip": "SHELL: flies far, punches a clean hole."},
	"bomb": {"name": "BIG BOMB", "vmin": 10.0, "vmax": 44.0, "blast": 3.8, "tip": "BIG BOMB: heavy, so it lands short. The hole is huge."},
	"cluster": {"name": "CLUSTER", "vmin": 12.0, "vmax": 58.0, "blast": 2.6, "split": 1.8, "tip": "CLUSTER: aim high. It opens into five at the top."},
	"rocket": {"name": "ROCKET", "vmin": 46.0, "vmax": 46.0, "blast": 2.3, "burn": [0.4, 1.8], "tip": "ROCKET: flies straight. Hold longer to burn longer."},
	"fire": {"name": "FIRE POT", "vmin": 12.0, "vmax": 50.0, "blast": 1.3, "fire": [2.0, 3], "tip": "FIRE POT: burns wood, leaves, red roofs and furniture."},
	"zap": {"name": "ZAP", "vmin": 12.0, "vmax": 58.0, "blast": 1.5, "tip": "ZAP: lightning, from the roof right down to the ground."},
}
const SPREAD := [Vector2(0, 0), Vector2(3, 0), Vector2(-3, 0), Vector2(0, 3), Vector2(0, -3)] # the bomblets' extra speed, forward and to the right
const BURNS := ["wood", "leaf", "roof", "x", "trunk", "pine"] # x: furniture. The last two are the countryside's trees
const SPAN := 3 # how many blocks out sideways a building can reach
const LOAD := 40.0 # how much one support carries
const UP := Vector3i(0, 1, 0)
const SIDES := [Vector3i(1, 0, 0), Vector3i(-1, 0, 0), Vector3i(0, 0, 1), Vector3i(0, 0, -1)]
const NEAR := [Vector3i(0, 1, 0), Vector3i(0, -1, 0), Vector3i(1, 0, 0), Vector3i(-1, 0, 0), Vector3i(0, 0, 1), Vector3i(0, 0, -1),
	Vector3i(1, 1, 0), Vector3i(-1, 1, 0), Vector3i(0, 1, 1), Vector3i(0, 1, -1),
	Vector3i(1, -1, 0), Vector3i(-1, -1, 0), Vector3i(0, -1, 1), Vector3i(0, -1, -1)] # what holds on to a block: its faces, and the edges stair-steps share
const CREAM := Color("#fff4dc")
const GOLD := Color("#ffd34d")
const INK := 'stroke="#3d2410" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"'
const ICONS := {
	"shell": '<circle cx="50" cy="51" r="37" fill="#565b68" %s/><path d="M27 45a25 25 0 0 1 20-19" fill="none" stroke="#c3cad6" stroke-width="8" stroke-linecap="round"/><path d="M80 58a31 31 0 0 1-25 23" fill="none" stroke="#3f434e" stroke-width="8" stroke-linecap="round"/>',
	"bomb": '<path d="M66 30C68 14 82 10 90 20" fill="none" stroke="#3d2410" stroke-width="11" stroke-linecap="round"/><path d="M66 30C68 14 82 10 90 20" fill="none" stroke="#e8d3a8" stroke-width="4" stroke-linecap="round"/><rect x="53" y="20" width="24" height="17" rx="4" transform="rotate(38 65 28)" fill="#8a90a0" %s/><circle cx="43" cy="59" r="36" fill="#33363f" %s/><path d="M21 54a23 23 0 0 1 18-18" fill="none" stroke="#a9b0bd" stroke-width="8" stroke-linecap="round"/><path d="M90 6l4 9 9 3-9 5-3 10-5-9-10-1 7-7-2-10z" fill="#ffd34d" stroke="#e5383b" stroke-width="4" stroke-linejoin="round"/>',
	"cluster": '<path d="M50 32V12M50 68v20M32 50H12M68 50h20" stroke="#3d2410" stroke-width="5" stroke-linecap="round" stroke-dasharray="5 8"/><circle cx="50" cy="50" r="19" fill="#ff8a3d" %s/><circle cx="21" cy="21" r="14" fill="#ffd34d" %s/><circle cx="79" cy="21" r="14" fill="#ffd34d" %s/><circle cx="21" cy="79" r="14" fill="#ffd34d" %s/><circle cx="79" cy="79" r="14" fill="#ffd34d" %s/><path d="M40 46a11 11 0 0 1 8-7" fill="none" stroke="#ffe3cc" stroke-width="5" stroke-linecap="round"/>',
	"rocket": '<g transform="rotate(42 50 50)"><path d="M39 72Q41 98 50 104Q59 98 61 72z" fill="#ffd34d" stroke="#ff7a2d" stroke-width="5" stroke-linejoin="round"/><path d="M34 46L16 72l20-2zM66 46l18 26-20-2z" fill="#b3202c" %s/><path d="M50-6C66 10 69 40 65 74H35C31 40 34 10 50-6z" fill="#f04b4e" %s/><path d="M50-6C58 2 63 12 65 24H35C37 12 42 2 50-6z" fill="#fff4dc" %s/><circle cx="50" cy="44" r="8" fill="#8fd3ff" stroke="#3d2410" stroke-width="5"/></g>',
	"fire": '<path d="M50 2C66 18 78 28 72 50H28C22 36 34 30 35 16C42 22 46 16 50 2z" fill="#ff7a2d" %s/><path d="M51 24C58 34 63 38 60 52H41C38 42 48 38 51 24z" fill="#ffd34d"/><path d="M25 56H75L69 88Q50 97 31 88z" fill="#b5562c" %s/><rect x="18" y="47" width="64" height="14" rx="6" fill="#d9774a" %s/><path d="M36 70l3 14" stroke="#e7a582" stroke-width="6" stroke-linecap="round"/>',
	"zap": '<circle cx="50" cy="50" r="42" fill="#8fd3ff"/><path d="M60 4L22 55H45L36 96L80 40H56L68 4z" fill="#ffd34d" %s/><path d="M57 14L36 45" stroke="#fff7d6" stroke-width="6" stroke-linecap="round"/>',
}

var w                      # main.gd
var kind := "shell"        # what's in the barrel
var parts: Array = []      # what's in the air: [{n: its node, p, v, i: which bomblet, r: blast, smoke}]
var step_n := 0            # fixed steps since it left the barrel
var acc := 0.0
var burn := 0              # steps a rocket flies before it starts to fall
var whole := false         # a cluster shell that hasn't opened yet
var steps: Array = []      # the step each part burst on, for the server
var tally := {}            # what this shot has done so far
var spot: Node3D           # where it burst, for the camera to look at
var falls: Array = []      # pieces of buildings on their way down
var unfreeze := 0          # when the hit-stop ends (real time, ms)

var rack: PanelContainer
var grid: GridContainer
var slots := {}            # weapon -> its button
var tag: Label
var loading: Node3D
var models := {}
var wm := {}               # the weapons' own materials
var dust_mesh: SphereMesh
var dust_mat: StandardMaterial3D
var ember_mat: StandardMaterial3D # these two are kept: a shader goes with the last material that uses it, and would be compiled again


func _ready() -> void:
	for kv in [["iron", "#3f434e"], ["red", "#f04b4e"], ["cream", "#fff4dc"], ["clay", "#b5562c"], ["orange", "#ff8a3d"]]:
		wm[kv[0]] = w._mat(kv[1], "plain", 0.5)
	for kv in [["flame", "#ff8a3d"], ["volt", "#ffe14d"]]:
		wm[kv[0]] = w._mat(kv[1])
		wm[kv[0]].emission_enabled = true
		wm[kv[0]].emission = Color(kv[1])
	spot = Node3D.new()
	w.add_child(spot)
	dust_mesh = SphereMesh.new()
	dust_mesh.radius = 0.35
	dust_mesh.height = 0.7
	dust_mesh.radial_segments = 8
	dust_mesh.rings = 4
	dust_mat = _glow_mat(Color.WHITE)
	dust_mat.vertex_color_use_as_albedo = true
	ember_mat = _ember()
	for k in WEAPONS:
		models[k] = _make_model(k)
	models.bomblet = _make_model("bomblet")
	_make_rack()


# ---------- the rack: six slots, the loaded one gold and raised ----------

func _make_rack() -> void:
	rack = PanelContainer.new()
	rack.add_theme_stylebox_override("panel", w.fishing._style(Color(0.16, 0.1, 0.04, 0.88), 26, 9, 5))
	w._place(w.hud, rack, Control.PRESET_CENTER_BOTTOM, Vector2.ZERO, Vector2.ZERO)
	grid = GridContainer.new()
	grid.add_theme_constant_override("h_separation", 6)
	grid.add_theme_constant_override("v_separation", 22) # room for the LOADED tag of the slot below
	rack.add_child(grid)
	for k in WEAPONS:
		var cell := Control.new() # the grid places this; the button inside is free to jump
		cell.custom_minimum_size = Vector2(108, 108)
		var b: Button = w._btn(WEAPONS[k].name, CREAM, 19)
		b.icon = w.fishing._svg(ICONS[k].replace("%s", INK), 100, 100, 1.5)
		b.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER
		b.vertical_icon_alignment = VERTICAL_ALIGNMENT_TOP
		b.add_theme_constant_override("icon_max_width", 60)
		b.add_theme_constant_override("h_separation", 0)
		b.pressed.connect(pick.bind(k))
		cell.add_child(b)
		grid.add_child(cell)
		b.size = cell.custom_minimum_size # only now: outside the tree it still counts the icon at full size
		b.pivot_offset = b.size / 2
		slots[k] = b
	tag = w._text("LOADED", 16, Color.WHITE)
	tag.add_theme_stylebox_override("normal", w.fishing._style(Color("#e5383b"), 11, 3, 3))
	tag.add_theme_constant_override("outline_size", 0)
	tag.size = Vector2(84, 26)
	tag.position = Vector2(12, -17)
	tag.pivot_offset = tag.size / 2
	slots[kind].add_child(tag)
	rack.grow_vertical = Control.GROW_DIRECTION_BEGIN
	rack.visible = false
	w.get_viewport().size_changed.connect(_layout)
	_layout()
	_light()


func _layout() -> void: # a row above the buttons on a phone; on wider screens, where that would hide the cannon, a block at the side
	var size: Vector2 = w.get_viewport().get_visible_rect().size
	var row := size.y >= 1250.0
	grid.columns = 6 if row else 2
	rack.set_anchors_preset(Control.PRESET_CENTER_BOTTOM if row else Control.PRESET_BOTTOM_LEFT)
	rack.grow_horizontal = Control.GROW_DIRECTION_BOTH if row else Control.GROW_DIRECTION_END
	rack.offset_left = 0.0 if row else 18.0
	rack.offset_right = rack.offset_left
	rack.offset_bottom = -22.0 if size.x >= 1260.0 else -200.0 # wide enough to stand next to the buttons
	rack.offset_top = rack.offset_bottom


func _light() -> void:
	for k in slots:
		var b: Button = slots[k]
		var on: bool = k == kind
		w.fishing._tint(b, GOLD if on else CREAM)
		b.create_tween().tween_property(b, "position:y", -12.0 if on else 0.0, 0.22).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)


## Loads another weapon: its slot jumps up gold, and the round drops into the barrel with a clunk.
func pick(k: String) -> void:
	if w.charging or w.away:
		return
	w._hint(WEAPONS[k].tip)
	if k == kind:
		w.sfx.play("click")
		return
	kind = k
	_light()
	tag.reparent(slots[k], false)
	for c in [tag, slots[k]]:
		c.scale = Vector2.ONE * 0.7
		c.create_tween().tween_property(c, "scale", Vector2.ONE, 0.3).set_trans(Tween.TRANS_ELASTIC).set_ease(Tween.EASE_OUT)
	w._draw_guide()
	w.sfx.play("whoosh", -8.0, 1.3)
	if is_instance_valid(loading):
		loading.queue_free()
	var n := MeshInstance3D.new()
	n.mesh = models[k]
	loading = n
	w.add_child(n)
	var mouth: Vector3 = w._muzzle()
	n.position = mouth + Vector3(0, 2.6, 0)
	n.scale = Vector3.ONE * 0.2
	var tw := n.create_tween()
	tw.tween_property(n, "scale", Vector3.ONE, 0.14).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(n, "position", mouth, 0.16).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_IN)
	tw.tween_property(n, "position", mouth - w._dir() * 1.4, 0.08)
	tw.parallel().tween_property(n, "scale", Vector3.ONE * 0.5, 0.08)
	tw.tween_callback(func() -> void:
		n.queue_free()
		w.sfx.play("stone", -3.0, 1.7)
		w.barrel.scale = Vector3(1.25, 1.25, 0.85)
		w.barrel.create_tween().tween_property(w.barrel, "scale", Vector3.ONE, 0.45).set_trans(Tween.TRANS_ELASTIC).set_ease(Tween.EASE_OUT))


func _make_model(k: String) -> Mesh: # each points along -z, the way the barrel does
	var n := Node3D.new()
	match k:
		"shell":
			w._mp(n, "sph", w.mats.dark, w._xf(Vector3.ZERO, Vector3.ONE))
		"bomb":
			w._mp(n, "sph", wm.iron, w._xf(Vector3.ZERO, Vector3.ONE * 1.8))
			w._mp(n, "cyl", w.mats.stone, w._xf(Vector3(0, 0.95, 0), Vector3(0.62, 0.3, 0.62)))
			w._mp(n, "cyl", wm.cream, w._xf(Vector3(0.08, 1.25, 0), Vector3(0.12, 0.5, 0.12), Vector3(0, 0, -18)))
			w._mp(n, "sph_lo", wm.flame, w._xf(Vector3(0.16, 1.55, 0), Vector3.ONE * 0.34))
		"cluster", "bomblet":
			var s := 1.25 if k == "cluster" else 0.7
			w._mp(n, "sph", w.mats.gold, w._xf(Vector3.ZERO, Vector3.ONE * s))
			w._mp(n, "cyl", wm.orange, w._xf(Vector3.ZERO, Vector3(s * 1.03, s * 0.22, s * 1.03)))
			w._mp(n, "cyl", wm.orange, w._xf(Vector3.ZERO, Vector3(s * 1.03, s * 0.22, s * 1.03), Vector3(90, 0, 0)))
		"rocket":
			w._mp(n, "caps", wm.red, w._xf(Vector3.ZERO, Vector3(0.62, 0.95, 0.62), Vector3(-90, 0, 0)))
			w._mp(n, "cone", wm.cream, w._xf(Vector3(0, 0, -0.95), Vector3(0.6, 0.75, 0.6), Vector3(-90, 0, 0)))
			for a in 4:
				var at := Basis(Vector3.BACK, a * PI / 2)
				w._mp(n, w.meshes.cube, wm.iron, Transform3D(at * Basis.from_scale(Vector3(0.1, 0.5, 0.55)), at * Vector3(0, 0.45, 0.7)))
			w._mp(n, "cone", wm.flame, w._xf(Vector3(0, 0, 1.25), Vector3(0.42, 0.8, 0.42), Vector3(90, 0, 0)))
		"fire":
			w._mp(n, "sph", wm.clay, w._xf(Vector3.ZERO, Vector3(1.15, 1.0, 1.15)))
			w._mp(n, "cyl", wm.clay, w._xf(Vector3(0, 0.45, 0), Vector3(0.85, 0.24, 0.85)))
			w._mp(n, "cone", wm.flame, w._xf(Vector3(0, 0.95, 0), Vector3(0.62, 0.95, 0.62)))
			w._mp(n, "cone", wm.volt, w._xf(Vector3(0, 0.8, 0.14), Vector3(0.36, 0.6, 0.36)))
		"zap":
			w._mp(n, "sph", wm.volt, w._xf(Vector3.ZERO, Vector3.ONE * 0.7))
			for d in [Vector3.UP, Vector3.DOWN, Vector3.LEFT, Vector3.RIGHT, Vector3.FORWARD, Vector3.BACK, Vector3(1, 1, 1).normalized(), Vector3(-1, -1, 1).normalized(), Vector3(-1, 1, -1).normalized(), Vector3(1, -1, -1).normalized()]:
				w._spike(n, wm.volt, Vector3.ZERO, d, 0.32, 0.42, 0.2)
	var baked: MeshInstance3D = w._bake(n)
	var m := baked.mesh
	baked.free()
	return m


# ---------- in the air ----------

func speed(pw: float) -> float:
	return lerpf(WEAPONS[kind].vmin, WEAPONS[kind].vmax, pw)


func burn_time(pw: float) -> float:
	var b: Array = WEAPONS[kind].get("burn", [0.0, 0.0])
	return b[0] + b[1] * pw


func launch(from: Vector3, pw: float) -> Node3D:
	step_n = 0
	acc = 0.0
	burn = roundi(burn_time(pw) / w.DT)
	whole = WEAPONS[kind].has("split")
	steps = [w.MAX_STEPS]
	tally = {"blocks": 0, "fell": 0, "hurt": "", "flung": 0, "cars": 0, "at": []}
	parts = [_part(kind, from, w._dir() * speed(pw), 0, WEAPONS[kind].blast)]
	match kind:
		"rocket":
			w.sfx.play("whoosh", 2.0, 0.55)
		"bomb":
			w.sfx.play("fire", 3.0, 0.7)
	return parts[0].n


func _part(k: String, p: Vector3, v: Vector3, i: int, r: float) -> Dictionary:
	var n := MeshInstance3D.new()
	n.mesh = models[k]
	n.position = p
	w.add_child(n)
	var looks: Array = {"rocket": [Color("#ffb03a"), 1.1, 0.7, 44], "fire": [Color("#ff7a2d"), 1.0, 0.6, 34], "zap": [Color("#9fe0ff"), 0.6, 0.5, 34],
		"bomblet": [Color(0.95, 0.9, 0.75), 0.5, 0.5, 14]}.get(k, [Color(0.85, 0.85, 0.85), 1.0, 0.9, 38])
	return {"n": n, "p": p, "v": v, "i": i, "r": r, "smoke": _trail(n, looks[0], looks[1], looks[2], looks[3])}


## One fixed step: the new speed, and where it takes the shell. The server does the same.
func advance(b: Dictionary) -> Vector3:
	b.v += (w.wind + Vector3(0, 0.0 if step_n <= burn else -w.GRAV, 0)) * w.DT
	return b.p + b.v * w.DT


## The speeds of the five bomblets a cluster shell opens into.
func opened(v: Vector3, yaw: float) -> Array:
	var fwd := Vector3(-sin(yaw), 0, -cos(yaw))
	var right := Vector3(cos(yaw), 0, -sin(yaw))
	return SPREAD.map(func(s: Vector2) -> Vector3: return v + fwd * s.x + right * s.y)


func fly(delta: float) -> void:
	acc += delta
	while not parts.is_empty() and acc >= w.DT:
		acc -= w.DT
		_step()


func _step() -> void:
	step_n += 1
	for b in parts.duplicate():
		var next := advance(b)
		var flat := Vector2(next.x, next.z).length()
		var g: Dictionary = w._grid_at(next)
		if ((not g.is_empty() and g.vox.has(w._cell_of(g, next))) or next.y <= 0.3) and flat < w.R - 0.5:
			steps[b.i] = step_n
			_retire(b)
			burst(next, b.r)
		elif flat > w.R + 40 or next.y < -60 or step_n >= w.MAX_STEPS:
			_retire(b)
		else:
			b.p = next
			b.n.position = next
			if kind == "rocket":
				b.n.look_at(next + b.v)
			else:
				b.n.rotation += Vector3(0.11, 0.05, 0.0)
	if whole and parts.size() == 1 and parts[0].v.y <= 0.0: # the top of the arc
		_open()
	if parts.is_empty():
		w._send_shot(steps)
		if tally.at.is_empty():
			w._hint("Over the edge! Into the clouds.")
			w.back_in = 0.8


func _open() -> void:
	whole = false
	var b: Dictionary = parts[0]
	steps = SPREAD.map(func(_s: Vector2) -> int: return w.MAX_STEPS)
	var chase: bool = w.follow == b.n
	_retire(b)
	for v in opened(b.v, w.shot.yaw):
		parts.append(_part("bomblet", b.p, v, parts.size(), WEAPONS[kind].split))
	if chase:
		w.follow = parts[0].n
	w._puff(b.p, Color("#ffd34d"), 16, 6.0)
	w.sfx.play("fire", -4.0, 1.9)


func _retire(b: Dictionary) -> void: # the shell is gone; its smoke hangs on a moment
	parts.erase(b)
	var s: CPUParticles3D = b.smoke
	s.reparent(w)
	s.emitting = false
	s.create_tween().tween_callback(s.queue_free).set_delay(1.0)
	if w.follow == b.n:
		spot.position = b.n.position
		w.follow = spot
	b.n.queue_free()


# ---------- the burst ----------

func burst(at: Vector3, r: float) -> void:
	var broke := 0
	for g in w._grids():
		if w.mine >= 0 and is_same(g, w.plots[w.mine]):
			continue # your own shells don't break your own house
		var gone := struck(g, at, r)
		if gone.is_empty():
			continue
		var fell := collapse(g.vox, gone)
		if g.has("saved") and not g.saved:
			w.last_hurt = str(g.m.name)
		tally.hurt = str(g.m.name)
		tally.fell += fell.size()
		broke += gone.size() + fell.size()
		_break(g, gone, fell, at)
	tally.blocks += broke
	tally.at.append(at)
	w.removed_total += broke
	w.back_in = 1.3
	tally.cars += w._knock_cars(at, r)
	tally.flung += w._knock_npcs(at, r)
	_show(at, r, broke)
	_report()


## The blocks a burst takes by itself: a ball round it, the whole column for ZAP, and whatever the fire gets to.
## Returns cell -> how many blocks the fire had to spread to reach it (0 for everything else).
func struck(g: Dictionary, at: Vector3, r: float) -> Dictionary:
	var gone := {}
	var fire: Array = WEAPONS[kind].get("fire", [0.0, 0])
	var m := maxf(r, fire[0])
	var o: Vector3 = g.origin
	if at.x < o.x - m or at.x > o.x + g.size + m or at.z < o.z - m or at.z > o.z + g.size + m:
		return gone
	var zap := kind == "zap"
	var lo: Vector3i = w._cell_of(g, at - Vector3.ONE * m)
	var hi: Vector3i = w._cell_of(g, at + Vector3.ONE * m)
	var lit := {}
	for x in range(lo.x, hi.x + 1): # only the cells in reach, so the big city grid stays cheap
		for y in range(0 if zap else maxi(lo.y, 0), 32 if zap else hi.y + 1):
			for z in range(lo.z, hi.z + 1):
				var c := Vector3i(x, y, z)
				if not g.vox.has(c):
					continue
				var d: Vector3 = w._cell_pos(g, c) - at
				if zap:
					d.y = 0.0
				if d.length() <= r:
					gone[c] = 0
				if d.length() <= fire[0] and _burns(g.vox[c]):
					lit[c] = true
	for n in int(fire[1]) + 1:
		for c in lit:
			gone[c] = n
		var next := {}
		for c in lit:
			for s in NEAR:
				if g.vox.has(c + s) and not gone.has(c + s) and _burns(g.vox[c + s]):
					next[c + s] = true
		lit = next
	return gone


func _burns(v: String) -> bool:
	return w._parse(v)[1] in BURNS


## Takes the blocks out of the grid and shows them go: blown away, burnt, or down in one piece.
func _break(g: Dictionary, gone: Dictionary, fell: Array, at: Vector3) -> void:
	var down := {}
	for c in fell:
		down[c] = g.vox[c]
	var wait := 0.0
	if kind == "fire":
		_burn(g, gone)
		wait = 1.1
	else:
		for c in gone:
			var wp: Vector3 = w._cell_pos(g, c)
			var out := Vector3(wp.x - at.x, 0.0 if kind == "zap" else wp.y - at.y, wp.z - at.z).normalized()
			w._debris(wp, w._parse(g.vox[c])[1], out * randf_range(6, 11) + Vector3(0, randf_range(4, 8), 0))
	for c in gone.keys() + fell:
		w._hide(g, c)
		g.vox.erase(c)
	var seen := {}
	for c in down: # each piece that hangs together comes down together
		if seen.has(c):
			continue
		var piece := joined([c], down)
		seen.merge(piece)
		if piece.size() < 4:
			for q in piece:
				w._debris(w._cell_pos(g, q), w._parse(down[q])[1], Vector3(randf_range(-1, 1), 0, randf_range(-1, 1)))
		else:
			_fall(g, piece.keys(), down, at, wait)


func _report() -> void:
	var whose: String = tally.hurt if str(tally.hurt).begins_with("the ") else str(tally.hurt) + "'s house"
	if tally.fell >= 8:
		w._hint("TIMBER! %d blocks of %s come down." % [tally.blocks, whose])
	elif tally.blocks > 0:
		w._hint("BOOM! %d blocks off %s." % [tally.blocks, whose])
	elif tally.flung > 0:
		w._hint("BOOM! Somebody goes flying. They'll be fine.")
	elif tally.cars > 0:
		w._hint("BOOM! A car goes flying.")
	else:
		w._hint("BOOM! Just a hole in the grass.")


# ---------- what stays up: the same rules as the server's collapse ----------

## Every cell joined to the seeds, seeds included, going no lower than <low>.
static func joined(seeds: Array, cells: Dictionary, low := 0) -> Dictionary:
	var all := {}
	var todo := seeds.duplicate()
	for c in seeds:
		all[c] = true
	while not todo.is_empty():
		var c: Vector3i = todo.pop_back()
		for d in NEAR:
			var n: Vector3i = c + d
			if n.y >= low and cells.has(n) and not all.has(n):
				all[n] = true
				todo.append(n)
	return all


## Does a cell stand on the ground, on the block under it, or like a stair-step on the edge of a block with nothing else on top?
static func _stands(c: Vector3i, cells: Dictionary) -> bool:
	if c.y == 0 or cells.has(c - UP):
		return true
	for s in SIDES:
		if cells.has(c - UP + s) and not cells.has(c + s):
			return true
	return false


## How many blocks out from firm footing each cell hangs: standing right on another costs nothing, any other hold costs 1.
static func _reach(cells: Dictionary) -> Dictionary:
	var far := {}
	var ring: Array = cells.keys().filter(func(c: Vector3i) -> bool: return c.y == 0)
	var d := 0
	while not ring.is_empty():
		var now: Array = []
		for c in ring:
			if not far.has(c):
				far[c] = d
				now.append(c)
		var i := 0
		while i < now.size():
			var u: Vector3i = now[i] + UP
			if cells.has(u) and not far.has(u):
				far[u] = d
				now.append(u)
			i += 1
		ring = []
		for c in now:
			for s in NEAR:
				if cells.has(c + s) and not far.has(c + s):
					ring.append(c + s)
		d += 1
	return far


## The weight on the hardest-pressed block that <part> (everything above level y) stands on: more when it stands off-centre.
static func _strain(part: Array, y: int, left: Dictionary) -> float:
	var feet: Array = part.filter(func(c: Vector3i) -> bool: return c.y == y and _stands(c, left))
	if feet.is_empty():
		return INF
	var lean := 1.0
	for axis in [0, 2]:
		var mid := 0.0
		for c in feet:
			mid += c[axis]
		mid /= feet.size()
		var off := 0.0
		for c in part:
			off += c[axis]
		off = off / part.size() - mid
		var edge := -INF
		var vary := 0.0
		for c in feet:
			edge = maxf(edge, (c[axis] - mid) * signf(off))
			vary += (c[axis] - mid) * (c[axis] - mid)
		lean += absf(off) * (edge + 0.5) / (vary / feet.size() + 1.0 / 12.0)
	return float(part.size()) / feet.size() * lean


## From the bottom up: the first level that lost supports where what's above is now too much for the ones left. Returns all that's above.
static func _overloaded(left: Dictionary, lost: Array, was: Dictionary) -> Array:
	var cuts := {} # level -> cells above it that lost something underneath
	var add := func(y: int, c: Vector3i) -> void:
		if left.has(c):
			cuts.get_or_add(y, []).append(c)
	for c in lost:
		add.call(c.y + 1, c + UP)
		if not was.has(c + UP):
			for s in SIDES:
				add.call(c.y + 1, c + UP + s)
		if _stands(c, was):
			for d in NEAR:
				if d.y >= 0:
					add.call(c.y, c + d)
	var ys := cuts.keys()
	ys.sort()
	for y in ys:
		var seen := {}
		var drop: Array = []
		for c in cuts[y]:
			if seen.has(c):
				continue
			var part := joined([c], left, y)
			seen.merge(part)
			if _strain(part.keys(), y, left) > LOAD:
				drop.append_array(part.keys())
		if not drop.is_empty():
			return drop
	return []


## What comes down after a blast takes <gone> out of <cells>: blocks left hanging in the air or reaching out too far, then
## whatever the remaining supports can't carry. Only the building that was hit is looked at, and nothing falls that the blast didn't weaken.
## shortcut: a plot filled solid (4,000 blocks) takes about 0.2 s here, switch to numbered cells like the server's if anyone builds that big
static func collapse(cells: Dictionary, gone: Dictionary) -> Array:
	var left := joined(gone.keys(), cells)
	var was := _reach(left)
	var lost := gone.keys()
	var fell: Array = []
	for c in gone:
		left.erase(c)
	while true:
		var now := _reach(left)
		var drop: Array = left.keys().filter(func(c: Vector3i) -> bool: return not now.has(c) or (now[c] > SPAN and now[c] > was[c]))
		if drop.is_empty():
			drop = _overloaded(left, lost, was)
		if drop.is_empty():
			break
		for c in drop:
			left.erase(c)
		lost.append_array(drop)
		fell.append_array(drop)
	return fell


# ---------- coming down ----------

## One piece of a building on its way down. Trees and tall pieces that lean tip over the supports they have left; the rest drop
## straight down and sink into their own dust.
func _fall(g: Dictionary, cells: Array, vals: Dictionary, at: Vector3, wait: float) -> void:
	var lo: Vector3i = cells[0]
	var hi := lo
	var com := Vector3.ZERO
	var sub := {}
	for c in cells:
		lo = lo.min(c)
		hi = hi.max(c)
		com += Vector3(c)
		sub[c] = vals[c]
	com /= cells.size()
	var drop := lo.y # how far it falls before it lands on the ground, or on what's still standing
	for c in cells:
		var y: int = c.y - 1
		while y >= 0 and not g.vox.has(Vector3i(c.x, y, c.z)):
			y -= 1
		if not sub.has(c - UP):
			drop = mini(drop, c.y - 1 - y)
	var feet: Array = cells.filter(func(c: Vector3i) -> bool: return c.y == lo.y and _stands(c, g.vox))
	var mid := com
	if not feet.is_empty():
		mid = Vector3.ZERO
		for c in feet:
			mid += Vector3(c)
		mid /= feet.size()
	var lean := Vector3(com.x - mid.x, 0, com.z - mid.z)
	var tall := hi.y - lo.y + 1
	var tips := lean.length() > 0.35 and tall >= 1.3 * (mini(hi.x - lo.x, hi.z - lo.z) + 1)
	var dir := lean.normalized()
	if not tips: # no side to fall to: away from the blast
		dir = g.origin + com + Vector3.ONE * 0.5 - at
		dir = Vector3(dir.x, 0, dir.z).normalized() if Vector2(dir.x, dir.z).length() > 0.1 else Vector3.RIGHT
		tips = is_same(g, w.nature)
	var edge := 0.0
	for c in feet:
		edge = maxf(edge, (Vector3(c) - mid).dot(dir))
	var hinge: Vector3 = g.origin + Vector3(mid.x + 0.5, lo.y, mid.z + 0.5) + (dir * (edge + 0.5) if tips else Vector3.ZERO)
	var n := Node3D.new()
	n.position = hinge
	w.add_child(n)
	var batches: Dictionary = w._batch(sub, g.origin - hinge)
	for key in batches:
		var mmi := MultiMeshInstance3D.new()
		mmi.multimesh = batches[key]
		if key.get_slice("/", 0) in w.SHAPES:
			mmi.material_override = w.mats.get(key.get_slice("/", 1), w.mats.wood)
		n.add_child(mmi)
	falls.append({"n": n, "axis": Vector3.UP.cross(dir), "tips": tips, "tall": tall, "wait": wait, "a": 0.0, "s": 0.0, "v": 0.0, "dust": 0.0, "down": false, "floor": lo.y - drop,
		"wide": Vector2(hi.x - lo.x + 1, hi.z - lo.z + 1), "blocks": cells.map(func(c: Vector3i) -> Array: return [g.origin + Vector3(c) + Vector3.ONE * 0.5 - hinge, w._parse(vals[c])[1]])})
	if cells.size() > 60 and w.away: # a big one: step back to see it
		w._zoom(48.0, w.pitch)


func _process(delta: float) -> void:
	if unfreeze > 0 and Time.get_ticks_msec() >= unfreeze:
		unfreeze = 0
		Engine.time_scale = 1.0
	for f in falls.duplicate():
		if f.wait >= 0.0: # the fire is still eating what held it up
			f.wait -= delta
			if f.wait >= 0.0:
				continue
			w.sfx.play("crumble", clampf(f.blocks.size() / 30.0 - 7.0, -7.0, 2.0), 1.0 if f.blocks.size() > 60 else 1.35)
		var n: Node3D = f.n
		if f.tips:
			f.s += 6.0 * sin(f.a + 0.14) * delta
			f.a += f.s * delta
			if f.a > 0.75: # past the point of no return it slides off its stump
				f.v += w.GRAV * delta
				n.position.y = maxf(0.0, n.position.y - f.v * delta)
			w.trauma = maxf(w.trauma, 0.3)
			if f.a >= 1.47:
				_crash(f)
				continue
		else:
			f.v += w.GRAV * delta
			n.position.y -= f.v * delta
			f.a = minf(f.a + 0.4 * delta, 0.35)
			if n.position.y <= f.floor:
				if not f.down: # touchdown
					f.down = true
					w.trauma = maxf(w.trauma, clampf(0.35 + f.blocks.size() / 260.0, 0.0, 0.9))
					w.sfx.play("boom", -5.0, 1.25)
				if f.tall <= 2 or n.position.y <= f.floor - f.tall:
					_crash(f)
					continue
		n.basis = Basis(f.axis, f.a)
		f.dust -= delta
		if f.dust <= 0.0 and (f.tips or f.down): # it sinks into its own dust, throwing blocks out
			f.dust = 0.13
			var p := Vector3(n.position.x + randf_range(-0.5, 0.5) * f.wide.x, 0.6, n.position.z + randf_range(-0.5, 0.5) * f.wide.y)
			w._puff(p, Color(0.8, 0.74, 0.65, 0.75), 7, 4.0)
			if f.down:
				for i in 3:
					var b: Array = f.blocks[randi() % f.blocks.size()]
					w._debris(p, b[1], Vector3(randf_range(-1, 1), 0, randf_range(-1, 1)).normalized() * randf_range(4, 8) + Vector3(0, randf_range(3, 6), 0))


## It hits the ground and breaks up along its whole length.
func _crash(f: Dictionary) -> void:
	falls.erase(f)
	var n: Node3D = f.n
	var every := maxi(1, f.blocks.size() / 40)
	var i := randi() % every
	while i < f.blocks.size():
		var b: Array = f.blocks[i]
		var p: Vector3 = n.transform * b[0]
		if p.y > -0.6:
			p.y = maxf(p.y, 0.5)
			w._debris(p, b[1], Vector3(randf_range(-4, 4), randf_range(2, 6), randf_range(-4, 4)) + (f.axis as Vector3).cross(n.basis * Vector3.UP) * f.s * 1.5)
		i += every
	if f.tips: # a tower on its side: dust, and anyone under it, all along
		var along := n.basis * Vector3.UP
		for k in 4:
			var p: Vector3 = n.position + along * f.tall * (k + 0.5) / 4.0
			p.y = 0.8
			w._puff(p, Color(0.8, 0.74, 0.65, 0.85), 14, 6.0)
			w._knock_npcs(p, 1.5)
			w._knock_cars(p, 1.5)
		w.trauma = 1.0
		w.sfx.play("boom", 2.0, 0.8)
	else:
		w._puff(Vector3(n.position.x, 0.8, n.position.z), Color(0.8, 0.74, 0.65, 0.85), 16, 5.0)
	n.queue_free()
	w.back_in = maxf(w.back_in, 0.8)


# ---------- effects ----------

func _show(at: Vector3, r: float, broke: int) -> void:
	var small: bool = r == WEAPONS[kind].get("split", 0.0) # a bomblet
	if at.y < 1.2:
		w._crater(Vector3(at.x, 0, at.z), 0.55 if small or kind in ["fire", "zap"] else r / 2.6)
	match kind:
		"zap":
			_bolt(at)
			w._flash(at, Color("#9fe0ff"), 1.3)
			w._puff(at, Color("#ffe98a"), 18, 9.0)
			w._puff(at, Color(0.3, 0.3, 0.35, 0.8), 14, 4.0)
			w.sfx.play("zap", 2.0)
			w.trauma = maxf(w.trauma, 0.85)
		"fire":
			w._flash(at, Color("#ff8a3d"), 0.8)
			w._puff(at, Color("#ff7a2d"), 22, 5.0)
			w.sfx.play("glass", -4.0, 0.8)
			w.sfx.play("burn", 2.0)
			w.trauma = maxf(w.trauma, 0.35)
		_:
			var k := 0.6 if small else r / 2.6
			w._flash(at, GOLD, k)
			w._puff(at, Color(0.35, 0.33, 0.32, 0.9), int(30 * k), 6.0 * sqrt(k))
			w._puff(at, Color("#ff9a3d"), int(16 * k), 8.0 * sqrt(k))
			if not small:
				_wave(at, 5.0 * k)
			w.sfx.play("boom", -5.0 if small else 2.0 * k, 1.5 if small else 1.0 / k)
			w.trauma = maxf(w.trauma, 0.5 if small else minf(1.0, 0.85 * k))
	if broke > 0:
		if kind != "fire":
			w.sfx.play("glass", -6.0)
		if not small:
			_freeze(0.07)


func _freeze(secs: float) -> void: # hit-stop, in real time: a beat of stillness as it lands
	Engine.time_scale = 0.05
	unfreeze = Time.get_ticks_msec() + int(secs * 1000)


func _glow_mat(col: Color) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.albedo_color = col
	return m


## Smoke or flame that streams off <n> as it flies.
func _trail(n: Node3D, col: Color, size: float, life: float, amount: int) -> CPUParticles3D:
	var c := CPUParticles3D.new()
	c.mesh = dust_mesh
	c.material_override = dust_mat
	c.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	c.local_coords = false
	c.amount = amount
	c.lifetime = life
	c.direction = Vector3.UP
	c.spread = 180
	c.initial_velocity_min = 0.2
	c.initial_velocity_max = 0.9
	c.gravity = Vector3(0, 1.0, 0)
	c.scale_amount_min = size * 0.7
	c.scale_amount_max = size * 1.3
	c.color_ramp = _fade(col)
	n.add_child(c)
	return c


func _fade(col: Color) -> Gradient:
	var g := Gradient.new()
	g.set_color(0, Color(col, 0.9))
	g.set_color(1, Color(col.darkened(0.3), 0.0))
	return g


func _wave(at: Vector3, size: float) -> void: # a ring of air rushing out along the ground
	var m := MeshInstance3D.new()
	var t := TorusMesh.new()
	t.inner_radius = 0.82
	t.outer_radius = 1.0
	t.rings = 28
	t.ring_segments = 4
	m.mesh = t
	m.material_override = _glow_mat(Color(1, 0.97, 0.88, 0.8))
	m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	m.position = at
	m.scale = Vector3(0.6, 0.4, 0.6)
	w.add_child(m)
	var tw := m.create_tween().set_parallel().set_ease(Tween.EASE_OUT)
	tw.tween_property(m, "scale", Vector3(size, 0.4, size), 0.38).set_trans(Tween.TRANS_CUBIC)
	tw.tween_property(m.material_override, "albedo_color:a", 0.0, 0.38)
	tw.chain().tween_callback(m.queue_free)


## Lightning from the sky down to the ground: a jagged white core inside a blue glow.
func _bolt(at: Vector3) -> void:
	var from := Vector3(at.x + randf_range(-6, 6), 46.0, at.z + randf_range(-6, 6))
	var to := Vector3(at.x, 0.0, at.z)
	var pts: Array = [from]
	for i in range(1, 9):
		pts.append(from.lerp(to, i / 9.0) + Vector3(randf_range(-1.6, 1.6), 0, randf_range(-1.6, 1.6)) * (1.0 - i / 12.0))
	pts.append(to)
	for layer in [[0.9, Color(0.45, 0.8, 1.0, 0.4)], [0.3, Color(1, 1, 0.92, 1.0)]]:
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.mesh = w.meshes.cube
		mm.instance_count = pts.size() - 1
		for i in pts.size() - 1:
			var d: Vector3 = pts[i + 1] - pts[i]
			mm.set_instance_transform(i, Transform3D(w._up_to(d.normalized()) * Basis.from_scale(Vector3(layer[0], d.length() + layer[0] * 0.5, layer[0])), (pts[i] + pts[i + 1]) / 2))
		var n := MultiMeshInstance3D.new()
		n.multimesh = mm
		n.material_override = _glow_mat(layer[1])
		n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		w.add_child(n)
		var tw := n.create_tween()
		tw.tween_interval(0.1)
		tw.tween_property(n.material_override, "albedo_color:a", 0.0, 0.32)
		tw.tween_callback(n.queue_free)


## Blocks on fire: flames run from where the pot broke out to the last block it reaches, and each glows, blackens and is gone.
func _burn(g: Dictionary, gone: Dictionary) -> void:
	var by := {}
	var pts := PackedVector3Array()
	for c in gone:
		by.get_or_add(gone[c], {})[c] = g.vox[c]
		pts.append(w._cell_pos(g, c))
	for d in by:
		var ember := _ember()
		var n := Node3D.new()
		w.add_child(n)
		var batches: Dictionary = w._batch(by[d], g.origin)
		for key in batches:
			var mmi := MultiMeshInstance3D.new()
			mmi.multimesh = batches[key]
			if key.get_slice("/", 0) in w.SHAPES:
				mmi.material_override = w.mats.get(key.get_slice("/", 1), w.mats.wood)
			n.add_child(mmi)
		var tw := n.create_tween()
		tw.tween_interval(d * 0.2)
		tw.tween_callback(func() -> void:
			for mmi in n.get_children():
				mmi.material_override = ember)
		tw.tween_property(ember, "albedo_color", Color("#3a2418"), 0.4)
		tw.parallel().tween_property(ember, "emission", Color.BLACK, 0.45)
		tw.tween_property(ember, "albedo_color:a", 0.0, 0.3)
		tw.tween_callback(n.queue_free)
	var f := CPUParticles3D.new()
	f.mesh = dust_mesh
	f.material_override = dust_mat
	f.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	f.amount = clampi(pts.size() * 2, 16, 70)
	f.lifetime = 0.6
	f.emission_shape = CPUParticles3D.EMISSION_SHAPE_POINTS
	f.emission_points = pts
	f.direction = Vector3.UP
	f.spread = 12
	f.initial_velocity_min = 1.5
	f.initial_velocity_max = 4.0
	f.gravity = Vector3(0, 3, 0)
	f.scale_amount_min = 1.0
	f.scale_amount_max = 2.4
	var flames := Gradient.new()
	flames.set_color(0, Color("#ffe14d"))
	flames.set_color(1, Color(0.5, 0.1, 0.05, 0.0))
	flames.add_point(0.4, Color("#ff7a2d"))
	f.color_ramp = flames
	w.add_child(f)
	var end := f.create_tween()
	end.tween_interval(1.1)
	end.tween_callback(func() -> void: f.emitting = false)
	end.tween_interval(0.8)
	end.tween_callback(f.queue_free)


func _ember() -> StandardMaterial3D: # a block on fire
	var m := StandardMaterial3D.new()
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.albedo_color = Color("#ff8a3d")
	m.emission_enabled = true
	m.emission = Color("#ff5a1d")
	return m


## For the views behind the loading screen (main.gd _warm_up): one of each kind of surface a shot brings, so that the first one doesn't stutter.
func warm_up(at: Vector3, box: Node3D) -> void:
	var glow := _glow_mat(Color.WHITE)
	var all: Array = []
	for m in [ember_mat, dust_mat, glow] + ([w.guide.material_override] if w.guide else []): # burning blocks, smoke, lightning, the aiming dots
		all.append(MultiMeshInstance3D.new())
		all[-1].multimesh = w._batch({Vector3i.ZERO: "wood"}, Vector3.ZERO).values()[0]
		all[-1].material_override = m
	for mesh in models.values() + [w.meshes.cube]:
		all.append(MeshInstance3D.new())
		all[-1].mesh = mesh
	all[-1].material_override = glow # the flash and the shock wave
	for n in all:
		n.position = at
		box.add_child(n)
