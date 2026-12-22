## The farm in the 3D world (v1.12): the cave's six plots, the app's farm card ("the farm" in public/index.html) played
## on the island, with the same server calls: farm, farm/plant, farm/water, farm/harvest, farm/clear. Picked crops go
## into the Bag (fishing.gd), where Mr. Veggie buys them while he's in the yard.
extends Node

const AT := Vector3(104, 0, 8) # main.gd's FARM_AT
const PLOTS := [Vector3(-11.6, 0, -6.8), Vector3(0, 0, -6.8), Vector3(11.6, 0, -6.8), Vector3(-11.6, 0, 6.8), Vector3(0, 0, 6.8), Vector3(11.6, 0, 6.8)]
const SIZE := Vector2(10.4, 12.4)
const ROWS := [-4.2, 0.0, 4.2] # the ridges plants grow on (main.gd _make_farm builds them)
const COLS := [-3.4, 0.0, 3.4]
const SEEDS := {"radish": [10, 4, 22], "tomato": [25, 24, 60], "pumpkin": [60, 72, 170], "monflower": [150, 168, 520]} # seed coins, hours to grow, coins for 1 star: the server's CROPS
const VEG_AT := Vector3(20.5, 0, 9.0) # Mr. Veggie, by the barn door
const DEMO_THIRST := 120000.0 # the demo world's farm: an hour of growing takes a second, a day without water two minutes

var w                       # the world (main.gd)
var plots: Array = []       # from the server: [{n, crop: {id, kind, by, at, ripeAt, lastWater, dryAt, lastBy, status, waterers} or null}]
var thirst_ms := 86400000.0
var skew := 0.0             # the server's clock minus this device's
var got := -1.0e18          # when the farm was last asked for (device ms)
var loading := false
var busy := false
var sel := -1               # the plot whose card is open
var looks: Array = []       # per plot: what its crops show, so a plot is only rebuilt when that changes
var crops: Array = []       # per plot: the crops, baked into one mesh, or null
var wets: Array = []        # per plot: dark wet soil, shown while it has water
var tags: Array = []        # per plot: what's growing there, floating above it
var frame: Node3D           # the outline round the open plot
var frame_mat: StandardMaterial3D
var vegn: Node3D            # Mr. Veggie
var cm := {}                # crop materials
var helper: Node3D          # my monster with a watering can
var can: Node3D
var rain: CPUParticles3D
var dirt: CPUParticles3D
var demo: Array = []        # the demo world's pretend farm (no account): a crop or null per plot

var panel: PanelContainer
var p_title: Label
var p_text: Label
var p_box: VBoxContainer
var p_note: Label
var p_acts: HBoxContainer
var built_for := ""         # what the card was built for; the 1 s tick only refreshes its numbers
var bars: Array = []        # [[ProgressBar, left Label, right Label], ...]: grown, water


func _ready() -> void:
	for kv in [["leaf", "#4caf50", "leaf"], ["leaf2", "#7cc76a", "leaf"], ["stem", "#43a047", "leaf"], ["radish", "#e94b6a", "plain"],
			["tomato", "#e53935", "plain"], ["orange", "#ef6c00", "plain"], ["pumpkin", "#fb8c00", "plain"], ["pumpkin2", "#ffa726", "plain"],
			["purple", "#ab47bc", "plain"], ["yellow", "#ffd34d", "plain"], ["dead", "#6d4c33", "plain"], ["wet", "#4a2f1a", "dirt"], ["can", "#3f9be0", "plain"]]:
		cm[kv[0]] = w._mat(kv[1], kv[2], 0.7)
	_make_panel()


# ---------- data ----------

## Once the world is built (main.gd _build_world).
func setup() -> void:
	if not w.built.has("farm") or not tags.is_empty():
		return
	for i in PLOTS.size():
		var c: Vector3 = AT + PLOTS[i]
		var wet: MeshInstance3D = w._box(Vector3(SIZE.x - 0.3, 0.03, SIZE.y - 0.3), c + Vector3(0, 0.175, 0), "dirt")
		wet.material_override = cm.wet
		wet.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		wet.visible = false
		wets.append(wet)
		var tag: Label3D = w._label3d("", 44, Color.WHITE)
		tag.pixel_size = 0.012
		tag.position = c + Vector3(0, 3.2, 0)
		w.add_child(tag)
		tags.append(tag)
		crops.append(null)
		looks.append("-")
	_make_frame()
	_make_veggie()
	if w.api_tok == "":
		_demo_start()
	load_farm()


func tick() -> void:
	if vegn:
		vegn.visible = w.fishing._veg_here()
	if tags.is_empty():
		return
	_show() # crops grow by the clock; a plot is rebuilt only when what it shows changes
	if sel >= 0 and _local() - got > 20000.0:
		load_farm()


func load_farm() -> void:
	if loading or tags.is_empty():
		return
	loading = true
	got = _local()
	_call("farm", {}, func(code: int, d: Variant) -> void:
		loading = false
		if code == 200 and d is Dictionary and d.get("plots") is Array:
			_apply(d))


func _apply(d: Dictionary) -> void:
	plots = d.plots
	thirst_ms = float(d.get("thirstMs", thirst_ms))
	if d.has("now"):
		skew = float(d.now) - _local()
	_show()


func _local() -> float:
	return Time.get_unix_time_from_system() * 1000.0


func _now() -> float:
	return _local() + skew


func _crop(i: int) -> Variant:
	if i < 0 or i >= plots.size() or not (plots[i] is Dictionary):
		return null
	return plots[i].get("crop")


## The server works a crop's state out when asked; between asks it moves on by the clock.
func _status(c: Dictionary) -> String:
	if str(c.status) == "growing":
		var t := _now()
		if minf(t, float(c.ripeAt)) > float(c.dryAt):
			return "dead"
		if t >= float(c.ripeAt):
			return "ripe"
	return str(c.status)


func _frac(c: Dictionary) -> float:
	return clampf((_now() - float(c.at)) / maxf(1.0, float(c.ripeAt) - float(c.at)), 0.0, 1.0)


func _thirsty(c: Dictionary) -> bool:
	return _now() - float(c.lastWater) > thirst_ms / 2.0


func _name(id: String) -> String:
	for p in w.plots:
		if str(p.m.id) == id:
			var n := str(p.m.name)
			return n.left(1).to_upper() + n.substr(1)
	return "Someone"


## The server, or in the demo world (no account) a pretend one.
func _call(path: String, body: Dictionary, done: Callable) -> void:
	if w.api_tok != "":
		if path == "farm":
			w._api(HTTPClient.METHOD_GET, path, null, done)
		else:
			w._api(HTTPClient.METHOD_POST, path, body, done)
		return
	var r := _demo(path, body)
	done.call(r[0], r[1])


# ---------- what the plots show ----------

func _show() -> void:
	for i in tags.size():
		var c = _crop(i)
		var look := ""
		if c != null:
			var st := _status(c)
			var f := _frac(c)
			look = "%s/%s/%d" % [c.kind, st, (0 if f < 0.25 else 1 if f < 0.5 else 2 if f < 0.8 else 3) if st == "growing" else 0]
		if look != looks[i]:
			looks[i] = look
			_build_crops(i)
		_tag(i, c)
		wets[i].visible = c != null and _status(c) == "growing" and not _thirsty(c)
	if sel >= 0:
		_render()


func _tag(i: int, c: Variant) -> void:
	var t := "EMPTY"
	var col := Color(1, 1, 1, 0.7)
	if c != null:
		match _status(c):
			"dead":
				t = "DIED"
				col = Color("#d9c2a8")
			"ripe":
				t = "PICK ME!" if str(c.by) == w.my_id else "READY!"
				col = Color("#ffd34d")
			_:
				var dry := _thirsty(c)
				t = "%s %d%%%s" % [w.fishing._fname(str(c.kind)).to_upper(), int(_frac(c) * 100.0), " · THIRSTY!" if dry else ""]
				col = Color("#8fd3ff") if dry else Color.WHITE
	var l: Label3D = tags[i]
	if l.text != t: # a new text re-lays the label out, so only when it changes
		l.text = t
	l.modulate = col


func _build_crops(i: int) -> void:
	if crops[i]:
		crops[i].queue_free()
		crops[i] = null
	var c = _crop(i)
	if c == null:
		return
	var st := _status(c)
	var f := _frac(c)
	var parts := Node3D.new()
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(str(c.id))
	for x in COLS:
		for z in ROWS:
			var b := Vector3(x + rng.randf_range(-0.3, 0.3), 0.3, z + rng.randf_range(-0.25, 0.25))
			_plant(parts, str(c.kind), st, f, Transform3D(Basis(Vector3.UP, rng.randf() * TAU) * Basis.from_scale(Vector3.ONE * rng.randf_range(0.88, 1.12)), b), b)
	var mi: MeshInstance3D = w._bake(parts)
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF # v1.13: small plants' shadows cost a lot of drawing for little to see
	mi.position = AT + PLOTS[i]
	w.add_child(mi)
	crops[i] = mi


func _put(dst: Node3D, mesh: String, m: Material, xf: Transform3D, p: Vector3, sc: Vector3, deg := Vector3.ZERO) -> void:
	w._mp(dst, mesh, m, xf * Transform3D(Basis.from_euler(deg * PI / 180.0) * Basis.from_scale(sc), p))


## Leaves round a stem, spiralling up it, tips raised.
func _leaves(dst: Node3D, xf: Transform3D, n: int, h: float, length: float) -> void:
	for k in n:
		var ry := Basis(Vector3.UP, k * 2.4)
		var y := h * (0.3 + 0.65 * k / maxf(1.0, n - 1.0))
		w._mp(dst, "sph_xs", cm.leaf if k % 2 == 0 else cm.leaf2, xf * Transform3D(ry * Basis(Vector3.BACK, 0.45) * Basis.from_scale(Vector3(length, 0.06, length * 0.45)), ry * Vector3(length * 0.42, y, 0)))


## One plant (its own frame xf), the 3D take on village.js plant(): sprout, young, grown, budding; then the crop, or dead.
func _plant(dst: Node3D, kind: String, st: String, f: float, xf: Transform3D, base: Vector3) -> void:
	match st:
		"dead":
			_put(dst, "cyl", cm.dead, xf, Vector3(0.1, 0.24, 0), Vector3(0.07, 0.55, 0.07), Vector3(0, 0, 34))
			_put(dst, "sph_xs", cm.dead, xf, Vector3(-0.2, 0.04, 0.1), Vector3(0.44, 0.06, 0.2), Vector3(0, 30, 0))
			_put(dst, "sph_xs", cm.dead, xf, Vector3(0.28, 0.03, -0.12), Vector3(0.38, 0.05, 0.18), Vector3(0, -40, 0))
		"ripe":
			match kind:
				"radish":
					_put(dst, "sph_lo", cm.radish, xf, Vector3(0, 0.14, 0), Vector3(0.56, 0.62, 0.56))
					for k in 3:
						var ry := Basis(Vector3.UP, k * TAU / 3.0)
						w._mp(dst, "sph_xs", cm.leaf if k != 1 else cm.leaf2, xf * Transform3D(ry * Basis(Vector3.BACK, -0.35) * Basis.from_scale(Vector3(0.13, 0.5, 0.06)), ry * Vector3(0.09, 0.62, 0)))
				"tomato":
					_put(dst, "cyl", w.mats.trunk, xf, Vector3(0.15, 0.75, -0.1), Vector3(0.05, 1.5, 0.05))
					_put(dst, "cyl", cm.stem, xf, Vector3(0, 0.6, 0), Vector3(0.06, 1.2, 0.06))
					_leaves(dst, xf, 5, 1.1, 0.44)
					for t in [[Vector3(0.2, 0.5, 0.14), 0.3, cm.tomato], [Vector3(-0.18, 0.82, 0.12), 0.28, cm.tomato], [Vector3(0.14, 1.08, -0.1), 0.26, cm.tomato], [Vector3(-0.15, 0.4, -0.16), 0.24, cm.orange]]:
						_put(dst, "sph_xs", t[2], xf, t[0], Vector3.ONE * float(t[1]))
				"pumpkin":
					_put(dst, "sph_lo", cm.pumpkin, xf, Vector3(0, 0.3, 0), Vector3(0.95, 0.62, 0.85))
					_put(dst, "sph_lo", cm.pumpkin2, xf, Vector3(0, 0.31, 0), Vector3(0.5, 0.64, 0.88))
					_put(dst, "cyl", cm.dead, xf, Vector3(0.02, 0.68, 0), Vector3(0.08, 0.2, 0.08), Vector3(0, 0, 15))
					_put(dst, "sph_xs", cm.leaf, xf, Vector3(-0.55, 0.05, 0.25), Vector3(0.5, 0.06, 0.32))
					_put(dst, "sph_xs", cm.leaf2, xf, Vector3(0.5, 0.05, -0.32), Vector3(0.46, 0.06, 0.3))
				_: # monster flower: its face looks south, where the camera usually is
					_put(dst, "cyl", cm.stem, xf, Vector3(0, 0.78, 0), Vector3(0.07, 1.56, 0.07))
					_leaves(dst, xf, 3, 0.8, 0.4)
					var head := Transform3D(Basis.from_scale(xf.basis.get_scale()), base + Vector3(0, 1.65 * xf.basis.get_scale().y, 0))
					for k in 6:
						var a := k * TAU / 6.0
						_put(dst, "sph_xs", cm.purple, head, Vector3(sin(a) * 0.3, cos(a) * 0.3, -0.02), Vector3(0.2, 0.34, 0.08), Vector3(0, 0, -k * 60.0))
					_put(dst, "cyl", cm.yellow, head, Vector3(0, 0, 0.03), Vector3(0.42, 0.08, 0.42), Vector3(90, 0, 0))
					for sx in [-1.0, 1.0]:
						_put(dst, "sph_xs", w.mats.dark, head, Vector3(sx * 0.075, 0.03, 0.08), Vector3(0.07, 0.09, 0.04))
		_: # growing
			var stage := 0 if f < 0.25 else 1 if f < 0.5 else 2
			var h: float = [0.22, 0.5, 0.85][stage]
			_put(dst, "cyl", cm.stem, xf, Vector3(0, h / 2.0, 0), Vector3(0.07, h, 0.07))
			_leaves(dst, xf, [2, 4, 6][stage], h, [0.3, 0.42, 0.52][stage])
			if f >= 0.8: # the crop on its way
				match kind:
					"radish":
						_put(dst, "sph_lo", cm.radish, xf, Vector3(0, 0.05, 0), Vector3.ONE * 0.26)
					"tomato":
						_put(dst, "sph_xs", cm.leaf2, xf, Vector3(0.14, 0.55, 0.1), Vector3.ONE * 0.13)
						_put(dst, "sph_xs", cm.leaf2, xf, Vector3(-0.12, 0.7, -0.06), Vector3.ONE * 0.13)
					"pumpkin":
						_put(dst, "sph_lo", cm.leaf2, xf, Vector3(0.25, 0.08, 0.15), Vector3(0.28, 0.2, 0.25))
					_:
						_put(dst, "sph_lo", cm.purple, xf, Vector3(0, h + 0.1, 0), Vector3(0.14, 0.24, 0.14))


# ---------- tapping and the card ----------

## Taps from the world (main.gd _tap): Mr. Veggie, a plot; with a card open, any other tap puts it away.
func tapped(px: Vector2, hit: Dictionary) -> bool:
	if vegn and vegn.visible and not w.cam.is_position_behind(vegn.global_position):
		var feet: Vector2 = w.cam.unproject_position(vegn.global_position)
		var head: Vector2 = w.cam.unproject_position(vegn.global_position + Vector3(0, 2.0, 0))
		if ((feet + head) / 2.0).distance_to(px) < clampf(feet.distance_to(head), 28.0, 90.0): # as big as he looks, so from afar he doesn't take taps meant for the plots
			w.fishing.open_bag()
			return true
	var n := -1
	if not hit.is_empty() and hit.ground:
		n = _plot_at(hit.at)
	if n >= 0:
		if not w.built.has("farm"):
			w._hint("The cave hasn't built the farm yet.")
		else:
			open(n)
		return true
	if sel >= 0:
		close(false)
		return true
	return false


func _plot_at(p: Vector3) -> int:
	for i in PLOTS.size():
		var d: Vector3 = p - (AT + PLOTS[i])
		if absf(d.x) <= SIZE.x / 2.0 + 0.3 and absf(d.z) <= SIZE.y / 2.0 + 0.3:
			return i
	return -1


func open(n: int) -> void:
	if w.aiming:
		w._cancel_aim()
	var first := sel < 0
	sel = n
	built_for = ""
	w.overview = false
	w.view_btn.text = "MAP"
	w.build_bar.visible = false
	w.picker.visible = false
	w.hint_label.visible = false
	panel.visible = true
	frame.visible = true
	frame.position = AT + PLOTS[n]
	w.follow = null
	var y0: float = w.yaw
	w._fly(AT + PLOTS[n] + Vector3(0, 0, 5.0), 22.0, 46.0, 0.9 if first else 0.5, y0 + wrapf(0.0 - y0, -180.0, 180.0))
	w.sfx.play("click")
	_render()
	if _local() - got > 5000.0:
		load_farm()


func close(fly_home := true) -> void:
	if sel < 0:
		return
	sel = -1
	panel.visible = false
	frame.visible = false
	w.build_bar.visible = true
	w.hint_label.visible = true
	if fly_home and w.mine >= 0:
		w._fly(w._plot_center(w.mine), 36.0, 40.0)


func _render() -> void:
	if sel < 0:
		return
	var c = _crop(sel)
	var st := "" if c == null else _status(c)
	var mine: bool = c != null and str(c.by) == w.my_id
	var watered: bool = c != null and w.my_id in (c.get("waterers", []) as Array)
	var key := "%d/%s/%s/%s/%s/%d" % [sel, "" if c == null else str(c.id), st, mine, watered, int(w.fishing.coins)]
	if key != built_for:
		built_for = key
		_build_card(c, st, mine, watered)
	if bars.size() == 2 and c != null and st == "growing":
		var t := _now()
		var grown := _frac(c)
		var wet := clampf((float(c.dryAt) - t) / thirst_ms, 0.0, 1.0)
		_set_bar(bars[0], grown, "GROWN %d%%" % int(grown * 100.0), "ripe in " + _dur(float(c.ripeAt) - t))
		_set_bar(bars[1], wet, "WATER %d%%" % int(wet * 100.0), "dries out in " + _dur(float(c.dryAt) - t))
		((bars[1][0] as ProgressBar).get_theme_stylebox("fill") as StyleBoxFlat).bg_color = Color("#ffb36b") if wet < 0.5 else Color("#5fb8ff")
	if p_note and c != null:
		var ws: Array = c.get("waterers", [])
		p_note.text = "" if ws.is_empty() else "Watered today by %s." % ", ".join(ws.map(func(id: Variant) -> String: return "you" if str(id) == w.my_id else _name(str(id))))


func _build_card(c: Variant, st: String, mine: bool, watered: bool) -> void:
	for k in p_box.get_children() + p_acts.get_children():
		k.queue_free()
	bars = []
	p_note = null
	if c == null:
		p_title.text = "PLOT %d · EMPTY" % (sel + 1)
		p_text.text = "Pick a seed to plant. Crops need water at least once a day until they're ripe."
		var g := GridContainer.new()
		g.columns = 2
		g.add_theme_constant_override("h_separation", 10)
		g.add_theme_constant_override("v_separation", 10)
		for k in SEEDS:
			g.add_child(_seed_btn(k))
		p_box.add_child(g)
		return
	var who := "Your" if mine else "%s's" % _name(str(c.by))
	var nm: String = w.fishing._fname(str(c.kind)).to_lower()
	p_title.text = "PLOT %d · %s %s" % [sel + 1, who.to_upper(), nm.to_upper()]
	match st:
		"dead":
			p_text.text = "%s %s went a day without water and died." % [who, nm]
			_act_btn("CLEAR THE PLOT", Color.WHITE, "clear")
		"ripe":
			p_text.text = ("Your %s is ripe. Pick it and sell it to Mr. Veggie." % nm) if mine else ("%s %s is ripe, waiting to be picked." % [who, nm])
			if mine:
				_act_btn("PICK", Color("#ffd34d"), "harvest")
		_:
			p_text.text = "%s %s. Water it before the water bar runs out or it dies." % [who, nm]
			bars = [_bar(Color("#7ee0a1")), _bar(Color("#5fb8ff"))]
			p_note = w._text("", 20, Color("#cfeefb"))
			p_note.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
			p_box.add_child(p_note)
			_act_btn("WATER IT (+2 COINS)" if not mine and not watered else "WATER IT", Color("#8fd3ff"), "water")
			if mine:
				_act_btn("DIG IT UP", Color.WHITE, "clear")


func _bar(col: Color) -> Array:
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 2)
	var row := HBoxContainer.new()
	var l: Label = w._text("", 22)
	l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	var r: Label = w._text("", 20, Color("#cfeefb"))
	r.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	row.add_child(l)
	row.add_child(r)
	v.add_child(row)
	var pb := ProgressBar.new()
	pb.show_percentage = false
	pb.max_value = 1.0
	pb.step = 0.0
	pb.custom_minimum_size = Vector2(0, 22)
	pb.mouse_filter = Control.MOUSE_FILTER_IGNORE
	pb.add_theme_stylebox_override("background", w.fishing._style(Color(0.1, 0.07, 0.03, 0.9), 11, 0, 3))
	pb.add_theme_stylebox_override("fill", w.fishing._style(col, 11, 0, 3))
	v.add_child(pb)
	p_box.add_child(v)
	return [pb, l, r]


func _set_bar(b: Array, v: float, left: String, right: String) -> void:
	(b[0] as ProgressBar).value = v
	(b[1] as Label).text = left
	(b[2] as Label).text = right


func _dur(ms: float) -> String: # the app's durText
	var m := maxi(1, ceili(ms / 60000.0))
	var h := m / 60
	if h / 24 >= 2:
		return "%d days" % (h / 24)
	return "%dh %dm" % [h, m % 60] if h > 0 else "%dm" % m


func _hours(h: int) -> String: # the app's hoursText
	return "%d h" % h if h < 24 else "%d %s" % [h / 24, "day" if h == 24 else "days"]


func _seed_btn(k: String) -> Button:
	var price: int = SEEDS[k][0]
	var b: Button = w._btn("", Color("#fff6e0"), 20)
	b.custom_minimum_size = Vector2(318, 96)
	b.add_theme_stylebox_override("disabled", b.get_theme_stylebox("normal"))
	var row := HBoxContainer.new()
	row.set_anchors_preset(Control.PRESET_FULL_RECT)
	row.offset_left = 12
	row.offset_right = -8
	row.offset_bottom = -6
	row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	row.add_theme_constant_override("separation", 8)
	var ic := TextureRect.new()
	ic.texture = w.fishing._ftex(k)
	ic.custom_minimum_size = Vector2(96, 0)
	ic.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	ic.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	ic.mouse_filter = Control.MOUSE_FILTER_IGNORE
	row.add_child(ic)
	var col := VBoxContainer.new()
	col.alignment = BoxContainer.ALIGNMENT_CENTER
	col.mouse_filter = Control.MOUSE_FILTER_IGNORE
	col.add_child(_ink(w.fishing._fname(k).to_upper(), 22))
	col.add_child(_ink("%d coins · %s" % [price, _hours(SEEDS[k][1])], 18))
	row.add_child(col)
	b.add_child(row)
	b.disabled = w.fishing.coins < price
	b.modulate.a = 0.45 if b.disabled else 1.0
	b.pressed.connect(func() -> void: _act("plant", {"plot": sel, "kind": k}, b))
	return b


func _ink(t: String, size: int) -> Label: # dark text on a light button
	var l := Label.new()
	l.text = t
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", Color("#3d2410"))
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return l


func _act_btn(text: String, col: Color, what: String) -> void:
	var b: Button = w._btn(text, col, 24)
	b.custom_minimum_size = Vector2(0, 84)
	b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	b.pressed.connect(func() -> void: _act(what, {"plot": sel}, b))
	p_acts.add_child(b)


func _act(what: String, body: Dictionary, btn: Button) -> void:
	if busy:
		return
	busy = true
	btn.disabled = true
	_call("farm/" + what, body, func(code: int, d: Variant) -> void:
		busy = false
		if is_instance_valid(btn):
			btn.disabled = false
		if code != 200 or not (d is Dictionary) or not (d.get("plots") is Array):
			w.fishing._toast(d.error if d is Dictionary and d.has("error") else "Couldn't reach the farm. Try again.")
			if code == 409:
				load_farm()
			return
		_done(what, body, d))


## After the server said yes: the new state, then what it looks and sounds like.
func _done(what: String, body: Dictionary, d: Dictionary) -> void:
	var n: int = body.plot
	var old: MeshInstance3D = null
	if what in ["harvest", "clear"]: # the old crops leave with a hop instead of vanishing
		old = crops[n]
		crops[n] = null
	got = _local()
	_apply(d)
	match what:
		"plant":
			w.fishing._earn(-int(SEEDS[str(body.kind)][0]))
			w.fishing._toast("Planted! Keep it watered.")
			_dirt(n)
			_grow_in(n)
			w.sfx.play("plop")
		"water":
			var c = _crop(n)
			var whose := "your" if c == null or str(c.by) == w.my_id else "%s's" % _name(str(c.by))
			if d.get("again", false):
				w.fishing._toast("You watered it a moment ago. It's fine for now.")
			else:
				_water_fx(n)
				w.fishing._toast("You watered %s %s! Its water bar is full again.%s" % [whose, "crop" if c == null else w.fishing._fname(str(c.kind)).to_lower(), " +%d coins for helping out." % int(d.tip) if int(d.get("tip", 0)) > 0 else ""])
			if int(d.get("tip", 0)) > 0:
				w.fishing._earn(int(d.tip))
		"harvest":
			_hop_off(old)
			_dirt(n)
			if d.get("crop") is Dictionary:
				w.fishing.bag.append(d.crop)
				_reward(d.crop, n)
		"clear":
			_hop_off(old)
			_dirt(n)
			w.sfx.play("thud")


# ---------- game feel ----------

func _grow_in(n: int) -> void:
	var mi: MeshInstance3D = crops[n]
	if mi == null:
		return
	mi.scale = Vector3(1, 0.05, 1)
	create_tween().tween_property(mi, "scale", Vector3.ONE, 0.5).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)


func _hop_off(mi: MeshInstance3D) -> void:
	if mi == null:
		return
	var tw := create_tween()
	tw.tween_property(mi, "position:y", mi.position.y + 0.8, 0.18).set_ease(Tween.EASE_OUT)
	tw.parallel().tween_property(mi, "scale", Vector3(1.1, 1.2, 1.1), 0.18)
	tw.tween_property(mi, "scale", Vector3(1, 0.01, 1), 0.22).set_ease(Tween.EASE_IN)
	tw.tween_callback(mi.queue_free)


func _dirt(n: int) -> void:
	if dirt == null:
		dirt = CPUParticles3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3.ONE * 0.16
		dirt.mesh = bm
		var dm := StandardMaterial3D.new()
		dm.albedo_color = Color("#6b4423")
		dirt.material_override = dm
		dirt.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		dirt.emitting = false
		dirt.one_shot = true
		dirt.explosiveness = 0.9
		dirt.amount = 48
		dirt.lifetime = 0.9
		dirt.emission_shape = CPUParticles3D.EMISSION_SHAPE_BOX
		dirt.emission_box_extents = Vector3(SIZE.x / 2.0 - 0.6, 0.1, SIZE.y / 2.0 - 0.6)
		dirt.direction = Vector3.UP
		dirt.spread = 30.0
		dirt.initial_velocity_min = 2.5
		dirt.initial_velocity_max = 5.0
		dirt.gravity = Vector3(0, -16, 0)
		dirt.angular_velocity_min = -300.0
		dirt.angular_velocity_max = 300.0
		dirt.scale_amount_min = 0.6
		dirt.scale_amount_max = 1.4
		w.add_child(dirt)
	dirt.position = AT + PLOTS[n] + Vector3(0, 0.3, 0)
	dirt.restart()
	dirt.emitting = true
	w.trauma = maxf(w.trauma, 0.12)


## My monster pops up at the far edge of the plot, facing the camera, and tips a watering can; a shower falls on the plot
## and the soil goes dark.
func _water_fx(n: int) -> void:
	if helper == null:
		_make_helper()
	var c: Vector3 = AT + PLOTS[n]
	helper.position = c + Vector3(1.4, 0.16, -SIZE.y / 2.0 - 0.9) # models face +z: over the plot, towards the camera
	helper.scale = Vector3.ONE * 0.01
	helper.visible = true
	can.rotation.x = 0.0
	rain.position = c + Vector3(0, 3.2, 0)
	var tw := create_tween()
	tw.tween_property(helper, "scale", Vector3.ONE * 2.2, 0.25).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(can, "rotation:x", deg_to_rad(55.0), 0.22).set_ease(Tween.EASE_OUT)
	tw.tween_callback(func() -> void:
		rain.emitting = true
		w.sfx.play("pour"))
	tw.tween_interval(1.1)
	tw.tween_callback(func() -> void: rain.emitting = false)
	tw.tween_property(can, "rotation:x", 0.0, 0.2)
	tw.tween_property(helper, "scale", Vector3.ONE * 0.01, 0.2).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_IN)
	tw.tween_callback(func() -> void: helper.visible = false)
	var mi: MeshInstance3D = crops[n]
	if mi: # the plants perk up
		var perk := create_tween()
		perk.tween_interval(0.7)
		perk.tween_property(mi, "scale", Vector3(1, 1.12, 1), 0.2).set_ease(Tween.EASE_OUT)
		perk.tween_property(mi, "scale", Vector3.ONE, 0.35).set_trans(Tween.TRANS_ELASTIC).set_ease(Tween.EASE_OUT)


func _make_helper() -> void:
	helper = Node3D.new()
	var me: Dictionary = w.plots[w.mine].m if w.mine >= 0 else {"id": "me", "color": "orange"}
	w._monster_parts(helper, int(me.get("monster", absi(hash(str(me.id))))) % 10, Color(str(w.COLORS.get(str(me.get("color", "orange")), "#ff6b3d"))))
	can = Node3D.new()
	can.position = Vector3(0.5, 0.5, 0.22)
	w._mp(can, "box2.4", cm.can, w._xf(Vector3.ZERO, Vector3(0.3, 0.28, 0.26)))
	w._mp(can, "cyl", cm.can, w._xf(Vector3(0, 0.08, 0.24), Vector3(0.05, 0.36, 0.05), Vector3(60, 0, 0)))
	w._mp(can, "cyl", w.mats.dark, w._xf(Vector3(0, 0.2, -0.05), Vector3(0.03, 0.24, 0.03), Vector3(0, 0, 90)))
	helper.add_child(can)
	helper.visible = false
	w.add_child(helper)
	rain = CPUParticles3D.new()
	var dm := CapsuleMesh.new()
	dm.radius = 0.04
	dm.height = 0.28
	dm.radial_segments = 6
	dm.rings = 1
	rain.mesh = dm
	var rm := StandardMaterial3D.new()
	rm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	rm.albedo_color = Color("#9fdcff")
	rain.material_override = rm
	rain.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	rain.emitting = false
	rain.amount = 90
	rain.lifetime = 0.55
	rain.emission_shape = CPUParticles3D.EMISSION_SHAPE_BOX
	rain.emission_box_extents = Vector3(SIZE.x / 2.0 - 0.5, 0.2, SIZE.y / 2.0 - 0.5)
	rain.direction = Vector3.DOWN
	rain.spread = 4.0
	rain.initial_velocity_min = 4.0
	rain.initial_velocity_max = 6.0
	rain.gravity = Vector3(0, -12, 0)
	w.add_child(rain)


## The picked crop pops up over the plot with its stars, one ding each, then drops into the BAG button.
func _reward(crop: Dictionary, n: int) -> void:
	var box := VBoxContainer.new()
	box.alignment = BoxContainer.ALIGNMENT_CENTER
	box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var ic := TextureRect.new()
	ic.texture = w.fishing._ftex(str(crop.kind))
	ic.custom_minimum_size = Vector2(220, 132)
	ic.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	ic.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	ic.mouse_filter = Control.MOUSE_FILTER_IGNORE
	box.add_child(ic)
	var stars: HBoxContainer = w.fishing._stars(int(crop.size), 46)
	box.add_child(stars)
	box.add_child(w._text("WORTH %d COINS" % int(crop.get("worth", 0)), 28, Color("#ffd34d")))
	w.hud.add_child(box)
	box.reset_size()
	var at: Vector2 = w.cam.unproject_position(AT + PLOTS[n] + Vector3(0, 1.0, 0))
	box.position = at - box.size / 2.0
	box.pivot_offset = box.size / 2.0
	box.scale = Vector2.ONE * 0.3
	for s in stars.get_children():
		(s as Control).modulate.a = 0.0
	var tw := create_tween()
	tw.tween_property(box, "scale", Vector2.ONE * 1.1, 0.28).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.parallel().tween_property(box, "position:y", box.position.y - 110.0, 0.4).set_ease(Tween.EASE_OUT)
	for s in stars.get_children():
		tw.tween_callback(func() -> void:
			s.modulate.a = 1.0
			s.pivot_offset = s.size / 2.0
			s.scale = Vector2.ONE * 1.6
			create_tween().tween_property(s, "scale", Vector2.ONE, 0.2).set_trans(Tween.TRANS_BACK)
			w.sfx.play("coin"))
		tw.tween_interval(0.18)
	tw.tween_interval(0.7)
	var bag: Button = w.fishing.bag_btn
	tw.tween_property(box, "position", bag.position + bag.size / 2.0 - box.size / 2.0, 0.45).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_IN)
	tw.parallel().tween_property(box, "scale", Vector2.ONE * 0.15, 0.45).set_ease(Tween.EASE_IN)
	tw.tween_callback(func() -> void:
		box.queue_free()
		w.fishing._counts()
		w.sfx.play("plop")
		bag.pivot_offset = bag.size / 2.0
		bag.scale = Vector2.ONE * 1.25
		create_tween().tween_property(bag, "scale", Vector2.ONE, 0.3).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
		w.fishing._toast("It's in your bag. Mr. Veggie buys crops in the farm yard."))


func _process(_delta: float) -> void:
	var t := Time.get_ticks_msec() * 0.001
	if vegn and vegn.visible: # Mr. Veggie rocks on his feet while he waits
		vegn.position.y = absf(sin(t * 2.0)) * 0.07
		vegn.rotation.z = sin(t * 1.0) * 0.06
	if frame and frame.visible:
		frame_mat.albedo_color = Color("#ffd34d").lerp(Color.WHITE, 0.5 + 0.5 * sin(t * 6.0))


# ---------- the pieces ----------

func _make_frame() -> void:
	frame = Node3D.new()
	frame_mat = StandardMaterial3D.new()
	frame_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	frame_mat.albedo_color = Color("#ffd34d")
	var hx := SIZE.x / 2.0 + 0.35
	var hz := SIZE.y / 2.0 + 0.35
	for s in [[Vector3(hx * 2.0 + 0.3, 0.14, 0.3), Vector3(0, 0.34, hz)], [Vector3(hx * 2.0 + 0.3, 0.14, 0.3), Vector3(0, 0.34, -hz)],
			[Vector3(0.3, 0.14, hz * 2.0), Vector3(hx, 0.34, 0)], [Vector3(0.3, 0.14, hz * 2.0), Vector3(-hx, 0.34, 0)]]:
		var mi := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = s[0]
		mi.mesh = bm
		mi.material_override = frame_mat
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		mi.position = s[1]
		frame.add_child(mi)
	frame.visible = false
	w.add_child(frame)


## Mr. Veggie: his picture from the app (village.js VEGGIE) built up from round parts like the monsters and Mr. Fishfish.
func _make_veggie() -> void:
	var parts := Node3D.new()
	var eyes := {}
	var c := Vector3(0, 0.52, 0) # his body: x 28-72, y 28-92 in a 100x100 picture, 0.0145 m a unit
	var h := Vector3(0.32, 0.46, 0.3)
	var straw: StandardMaterial3D = w._mat("#e9c46a", "plain", 0.9)
	w._mp(parts, "sph", w._mat("#8bc34a", "plain", 0.6), w._xf(c, h * 2.0))
	w._on(parts, "sph", w._mat("#dcedc8", "plain", 0.6), w._surf(c, h, 0, 0.3), Vector3(0.36, 0.26, 0.07)) # pale belly
	for sd in [-1.0, 1.0]:
		w._mp(parts, "cone", w._mat("#689f38", "leaf", 0.6), w._xf(Vector3(sd * 0.37, 0.5, 0), Vector3(0.13, 0.3, 0.05), Vector3(0, 0, -sd * 115.0))) # leafy arms
		w._eye(eyes, w._surf(c, h, sd * 0.13, 0.67), 0.09, 0.045)
		w._mp(parts, "cone", w._mat("#8d6e63", "plain", 0.6), w._xf(Vector3(sd * 0.15, 0.04, 0.05), Vector3(0.15, 0.09, 0.15)))
	w._on(parts, "sph_lo", w._mat("#33691e", "plain", 0.6), w._surf(c, h, 0, 0.43), Vector3(0.17, 0.06, 0.03)) # his smile
	w._mp(parts, "cyl", straw, w._xf(Vector3(0, 0.95, 0), Vector3(0.98, 0.035, 0.9))) # the straw hat
	w._mp(parts, "box2.4", w._mat("#f2d68a", "plain", 0.9), w._xf(Vector3(0, 1.07, 0), Vector3(0.5, 0.26, 0.46)))
	w._mp(parts, "cyl", cm.stem, w._xf(Vector3(0, 0.99, 0), Vector3(0.53, 0.07, 0.49)))
	w._mp(parts, "cyl", w._mat("#c8915a", "wood", 0.9), w._xf(Vector3(0.56, 0.18, 0.1), Vector3(0.32, 0.3, 0.26))) # his basket
	w._mp(parts, "sph_lo", cm.tomato, w._xf(Vector3(0.5, 0.38, 0.12), Vector3.ONE * 0.17))
	w._mp(parts, "cone", cm.orange, w._xf(Vector3(0.63, 0.43, 0.08), Vector3(0.07, 0.28, 0.07), Vector3(0, 0, -25)))
	vegn = Node3D.new()
	var body: MeshInstance3D = w._bake(parts)
	vegn.add_child(body)
	for y in eyes:
		var e: MeshInstance3D = w._bake(eyes[y])
		e.position.y = y
		vegn.add_child(e)
	var holder := Node3D.new() # rocks about its feet; the label stays put
	holder.position = AT + VEG_AT
	holder.scale = Vector3.ONE * 1.7
	holder.add_child(vegn)
	var l: Label3D = w._label3d("MR. VEGGIE · BUYS CROPS", 40, Color("#c5f27a"))
	l.pixel_size = 0.004
	l.position = Vector3(0, 1.5, 0)
	holder.add_child(l)
	w.add_child(holder)
	vegn.visibility_changed.connect(func() -> void: l.visible = vegn.visible)
	vegn.visible = w.fishing._veg_here()
	l.visible = vegn.visible


# ---------- the demo world's pretend farm ----------

func _demo_start() -> void:
	var t := _local()
	var other := str(w.plots[1].m.id) if w.plots.size() > 1 else "someone"
	demo = [
		{"id": "d0", "kind": "pumpkin", "by": other, "at": t - 80000.0, "ripeAt": t - 8000.0, "lastWater": t - 9000.0, "waterers": [other]},
		{"id": "d1", "kind": "tomato", "by": w.my_id, "at": t - 12000.0, "ripeAt": t + 12000.0, "lastWater": t - 75000.0, "waterers": []},
		null,
		{"id": "d3", "kind": "radish", "by": w.my_id, "at": t - 9000.0, "ripeAt": t - 5000.0, "lastWater": t - 9000.0, "waterers": []},
		{"id": "d4", "kind": "monflower", "by": other, "at": t - 60000.0, "ripeAt": t + 108000.0, "lastWater": t - 20000.0, "waterers": [other]},
		{"id": "d5", "kind": "monflower", "by": other, "at": t - 150000.0, "ripeAt": t + 18000.0, "lastWater": t - 150000.0, "waterers": []},
	]


func _demo_status(c: Dictionary, t: float) -> String:
	if minf(t, float(c.ripeAt)) > float(c.lastWater) + DEMO_THIRST:
		return "dead"
	return "ripe" if t >= float(c.ripeAt) else "growing"


func _demo(path: String, body: Dictionary) -> Array:
	var t := _local()
	var n := int(body.get("plot", 0))
	var c = demo[n] if path != "farm" and n >= 0 and n < demo.size() else null
	var extra := {}
	match path:
		"farm/plant":
			if c != null:
				return [409, {"error": "Something's already growing there."}]
			if w.fishing.coins < int(SEEDS[str(body.kind)][0]):
				return [402, {"error": "You don't have enough coins."}]
			demo[n] = {"id": str(Time.get_ticks_usec()), "kind": str(body.kind), "by": w.my_id, "at": t, "ripeAt": t + float(SEEDS[str(body.kind)][1]) * 1000.0, "lastWater": t, "waterers": []}
		"farm/water":
			if c == null or _demo_status(c, t) != "growing":
				return [409, {"error": "It's too late for this one."}]
			c.lastWater = t
			if not (w.my_id in c.waterers):
				c.waterers.append(w.my_id)
				extra.tip = 0 if str(c.by) == w.my_id else 2
		"farm/harvest":
			if c == null or _demo_status(c, t) != "ripe":
				return [409, {"error": "It isn't ripe yet."}]
			demo[n] = null
			var stars := 1 + int(randf() < 0.3) + int(randf() < 0.05)
			extra.crop = {"id": str(Time.get_ticks_usec()), "kind": c.kind, "size": stars, "crop": true, "worth": int(round(float(SEEDS[str(c.kind)][2]) * [1.0, 1.5, 2.5][stars - 1]))}
		"farm/clear":
			demo[n] = null
	var out: Array = []
	for i in demo.size():
		var d = demo[i]
		if d == null:
			out.append({"n": i, "crop": null})
			continue
		var o: Dictionary = d.duplicate(true)
		o.dryAt = float(d.lastWater) + DEMO_THIRST
		o.lastBy = d.by
		o.status = _demo_status(d, t)
		out.append({"n": i, "crop": o})
	var r := {"plots": out, "now": t, "thirstMs": DEMO_THIRST}
	r.merge(extra)
	return [200, r]


func _make_panel() -> void:
	panel = PanelContainer.new()
	panel.add_theme_stylebox_override("panel", w.fishing._style(Color(0.16, 0.1, 0.04, 0.95), 24, 18, 5))
	w._place(w.hud, panel, Control.PRESET_CENTER_BOTTOM, Vector2(-350, -24), Vector2(700, 4))
	panel.grow_vertical = Control.GROW_DIRECTION_BEGIN # sits on the bottom edge and grows up to fit what it shows
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 10)
	panel.add_child(v)
	var top := HBoxContainer.new()
	p_title = w._text("", 30, Color("#ffd34d"))
	p_title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	p_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	p_title.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	top.add_child(p_title)
	var x: Button = w._btn("X", Color.WHITE, 26)
	x.custom_minimum_size = Vector2(80, 72)
	x.pressed.connect(close)
	top.add_child(x)
	v.add_child(top)
	p_text = w._text("", 22, Color.WHITE)
	p_text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	p_text.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	v.add_child(p_text)
	p_box = VBoxContainer.new()
	p_box.add_theme_constant_override("separation", 8)
	v.add_child(p_box)
	p_acts = HBoxContainer.new()
	p_acts.add_theme_constant_override("separation", 12)
	v.add_child(p_acts)
	panel.visible = false
