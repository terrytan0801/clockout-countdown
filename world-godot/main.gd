extends Node3D
## Cave World, 3D first look: one floating block island per cave. A small city in the middle (station, cinema,
## travel agency, weather tower, offices), everyone's plot scattered through the suburbs, and the farm and harbour
## out in the countryside. Village buildings the cave hasn't built yet show as blueprints. You can stack blocks
## on your plot and aim a cannon at anything; shells leave craters that grass slowly fills back in.
## The sky follows Singapore time. Nothing is saved: this is to feel the idea out.

const PLOT := 16          # blocks per side
const MAX_H := 16         # build height limit
const R := 100.0          # island radius
const CITY := 30.0        # city radius
const TRACK := 36.0       # train loop radius
const GRAV := 18.0
const REFILL := 60.0      # seconds for a crater to fill back in (first look: short, so you can watch it)
const MAX_RANGE := 120.0
const COLORS := {"orange": "#ff6b3d", "red": "#e5484d", "pink": "#e0458b", "violet": "#7a5cff", "indigo": "#4f5bd5",
	"blue": "#2a8fd6", "cyan": "#0e9fb5", "teal": "#0fa37f", "green": "#5f8a1e", "amber": "#c2701b", "gold": "#b8900a", "brown": "#8a5a3c"}
const DEMO := [{"id": "me", "name": "You", "color": "orange", "sh": 9, "sm": 0, "h": 18, "m": 0},
	{"id": "a", "name": "Sukee", "color": "violet", "sh": 9, "sm": 0, "h": 17, "m": 30},
	{"id": "b", "name": "Shunyi", "color": "teal", "sh": 9, "sm": 0, "h": 18, "m": 0},
	{"id": "c", "name": "Winnie", "color": "pink", "sh": 9, "sm": 0, "h": 16, "m": 30},
	{"id": "d", "name": "Lily", "color": "gold", "sh": 9, "sm": 0, "h": 14, "m": 0},
	{"id": "e", "name": "Qitai", "color": "blue", "sh": 9, "sm": 0, "h": 18, "m": 30}]
# plots scattered through the suburbs: [angle in degrees, distance from the middle]; the farm (east) and lake (west) stay clear
const SLOTS := [[95, 54], [70, 64], [120, 63], [285, 55], [145, 55], [310, 65], [230, 56], [255, 66], [200, 64], [45, 57]]
const FARM_AT := Vector3(66, 0, 8)
const LAKE_AT := Vector3(-76, 0, 12)
const MATS := ["wood", "stone", "glass", "roof", "brick", "leaf", "white", "dark"]

var mats := {}
var cube: BoxMesh
var plots: Array = []     # {m, origin, vox: Dictionary(Vector3i -> mat), mm, mon, desk, label, cannon, working}
var mine := -1
var my_id := "me"
var built := {}           # village building -> opening time (ms); missing = not built yet
var tool := "wood"
var sfx: Sfx
var sun: DirectionalLight3D
var env: Environment
var sky_mat: ProceduralSkyMaterial
var hour_override := -1.0
var time_label: Label
var hint_label: Label
var tool_btns := {}
var fire_btn: Button
var cancel_btn: Button
var view_btn: Button

# camera
var pivot: Node3D
var cam: Camera3D
var yaw := 30.0
var pitch := 55.0
var dist := 160.0
var target := Vector3.ZERO
var trauma := 0.0
var follow: Node3D = null
var touches := {}
var pinch_d := 0.0
var press_at := Vector2.ZERO
var press_t := 0
var dragging := false
var overview := false

# train, cannon, craters
var train: Array = []
var train_t := 0.0
var track_curve: Curve3D
var aiming := false
var aim_target := Vector3.ZERO
var aim_dots: MultiMeshInstance3D
var aim_ring: MeshInstance3D
var cannon: Node3D
var barrel: Node3D
var ball: Node3D = null
var ball_v := Vector3.ZERO
var next_target := 0
var craters: Array = []
var debris_n := 0
var autotest := false
var removed_total := 0


func _ready() -> void:
	autotest = "--autotest" in OS.get_cmdline_user_args()
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--hour="):
			hour_override = float(a.substr(7))
	if OS.has_feature("web"):
		var h = JavaScriptBridge.eval("new URLSearchParams(location.search).get('hour')")
		if h != null and str(h) != "":
			hour_override = float(str(h))
	sfx = Sfx.new()
	add_child(sfx)
	_make_mats()
	_make_env()
	_make_island()
	_make_track()
	_make_camera()
	_make_hud()
	_update_sky()
	var t := Timer.new()
	t.wait_time = 1.0
	t.autostart = true
	t.timeout.connect(_tick)
	add_child(t)
	if OS.has_feature("web") and not autotest:
		_load_cave()
	else:
		_build_world(DEMO, "me", {"farm": 0, "cinema": 0, "weather": 0, "harbor": 0})


# ---------- data ----------

func _load_cave() -> void:
	var tok = JavaScriptBridge.eval("localStorage.getItem('clockout.token')||''")
	if tok == null or str(tok) == "":
		_build_world(DEMO, "me", {})
		return
	var req := HTTPRequest.new()
	add_child(req)
	req.request_completed.connect(func(_r: int, code: int, _h: PackedStringArray, body: PackedByteArray) -> void:
		var d = JSON.parse_string(body.get_string_from_utf8()) if code == 200 else null
		if d is Dictionary and d.get("cave") is Dictionary and d.cave.get("members") is Array:
			_build_world(d.cave.members, str(d.me.id), d.cave.get("built", {}) if d.cave.get("built") is Dictionary else {})
		else:
			_build_world(DEMO, "me", {})
		req.queue_free())
	var origin := str(JavaScriptBridge.eval("location.origin"))
	if req.request(origin + "/api/state", ["Authorization: Bearer " + str(tok)]) != OK:
		_build_world(DEMO, "me", {})


func _build_world(members: Array, me_id: String, b: Dictionary) -> void:
	my_id = me_id
	built = b
	_make_city()
	_make_farm()
	_make_harbor()
	var order: Array = members.duplicate()
	order.sort_custom(func(x, y) -> bool: return str(x.id) == me_id and str(y.id) != me_id) # you get the first slot
	for i in mini(order.size(), SLOTS.size()):
		var m: Dictionary = order[i]
		var a := deg_to_rad(float(SLOTS[i][0]))
		var c := Vector3(cos(a), 0, sin(a)) * float(SLOTS[i][1])
		var p := {"m": m, "origin": Vector3(roundf(c.x - PLOT / 2.0), 0, roundf(c.z - PLOT / 2.0)), "vox": {}, "mm": {}}
		plots.append(p)
		if str(m.id) == me_id:
			mine = i
		_make_plot_ground(p)
		_house(p, hash(str(m.name)))
		_rebuild(p)
		_make_monster(p)
		_path_to_city(p)
	_make_trees()
	if mine >= 0:
		_make_cannon()
	next_target = 1 if mine == 0 else 0
	_intro()
	if autotest:
		_run_autotest()


# ---------- materials and helpers ----------

func _mat(col: String, rough := 0.85, alpha := 1.0) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = Color(col)
	m.albedo_color.a = alpha
	m.roughness = rough
	if alpha < 1.0:
		m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	var o := StandardMaterial3D.new() # chunky dark outline, like the app's cards
	o.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	o.cull_mode = BaseMaterial3D.CULL_FRONT
	o.grow = true
	o.grow_amount = 0.035
	o.albedo_color = Color("#2b1d10")
	m.next_pass = o
	return m


func _make_mats() -> void:
	cube = BoxMesh.new()
	cube.size = Vector3.ONE
	mats = {"wood": _mat("#c8894a"), "stone": _mat("#a9b0b8", 0.95), "glass": _mat("#aee3fb", 0.2, 0.55), "roof": _mat("#e5484d"),
		"brick": _mat("#c0603f"), "leaf": _mat("#4fae5a"), "grass": _mat("#79c66a"), "dirt": _mat("#7a4f2a"), "rock": _mat("#5e4632"),
		"plot": _mat("#8fd27c"), "pave": _mat("#a39d92"), "road": _mat("#6c6760"), "path": _mat("#d6b27a"), "tie": _mat("#6b4a2b"),
		"rail": _mat("#9aa3ad", 0.4), "mrt": _mat("#009645", 0.5), "white": _mat("#ffffff"), "dark": _mat("#22252b"),
		"water": _mat("#3fa7d6", 0.1, 0.85), "trunk": _mat("#7a4a1f"), "cinema": _mat("#5b3a8c"), "travel": _mat("#0e9fb5"),
		"gold": _mat("#ffd34d", 0.4), "crater": _mat("#4a3018")}
	var tint := StandardMaterial3D.new() # one material for MultiMeshes that colour each instance
	tint.vertex_color_use_as_albedo = true
	tint.roughness = 0.85
	tint.next_pass = mats.wood.next_pass
	mats.tint = tint
	var ghost := StandardMaterial3D.new() # blueprint of a village building the cave hasn't built yet
	ghost.albedo_color = Color(0.45, 0.72, 1.0, 0.33)
	ghost.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	ghost.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mats.ghost = ghost


func _box(size: Vector3, pos: Vector3, mat: String, parent: Node = self) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var b := BoxMesh.new()
	b.size = size
	mi.mesh = b
	mi.material_override = mats[mat]
	mi.position = pos
	parent.add_child(mi)
	return mi


func _cyl(r_top: float, r_bot: float, h: float, pos: Vector3, mat: String, parent: Node = self, sides := 16) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var c := CylinderMesh.new()
	c.top_radius = r_top
	c.bottom_radius = r_bot
	c.height = h
	c.radial_segments = sides
	c.rings = 1
	mi.mesh = c
	mi.material_override = mats[mat]
	mi.position = pos
	parent.add_child(mi)
	return mi


func _label3d(text: String, size: int, col: Color) -> Label3D:
	var l := Label3D.new()
	l.text = text
	l.font = load("res://fonts/BarlowSemiCondensed-ExtraBold.ttf")
	l.font_size = size
	l.outline_size = 18
	l.outline_modulate = Color("#2b1d10")
	l.modulate = col
	l.pixel_size = 0.014
	l.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	return l


func _sign(text: String, pos: Vector3, parent: Node = self) -> void:
	var l := _label3d(text, 80, Color.WHITE)
	l.position = pos
	parent.add_child(l)


## A village building: real if the cave has built it, a see-through blueprint with a sign if not.
func _village(kind: String, title: String, at: Vector3, make: Callable) -> void:
	var n := Node3D.new()
	n.position = at
	add_child(n)
	make.call(n)
	var open := built.has(kind)
	if not open:
		for c in n.get_children():
			if c is MeshInstance3D:
				(c as MeshInstance3D).material_override = mats.ghost
	var top := 0.0
	for c in n.get_children():
		if c is MeshInstance3D:
			top = maxf(top, (c as MeshInstance3D).position.y + (c as MeshInstance3D).get_aabb().size.y / 2.0)
	_sign(title if open else title + " · NOT BUILT YET", Vector3(0, top + 2.5, 0), n)


# ---------- the island ----------

func _make_env() -> void:
	env = Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = Sky.new()
	sky_mat = ProceduralSkyMaterial.new()
	env.sky.sky_material = sky_mat
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR # sky ambient washed everything out on WebGL
	env.ambient_light_color = Color("#b8d4f0")
	env.ambient_light_energy = 0.55
	env.tonemap_mode = Environment.TONE_MAPPER_LINEAR # keeps the cartoon colours as picked
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
	sun = DirectionalLight3D.new()
	sun.shadow_enabled = true
	sun.directional_shadow_max_distance = 130.0
	add_child(sun)


func _make_island() -> void:
	_cyl(R, R, 1.0, Vector3(0, -0.5, 0), "grass", self, 18)
	_cyl(R - 0.3, R - 1.5, 4.0, Vector3(0, -3, 0), "dirt", self, 18)
	var rock := _cyl(R - 2, 6.0, 34.0, Vector3(0, -22, 0), "rock", self, 9)
	rock.rotation.y = 0.3
	var ground := StaticBody3D.new() # debris lands on the grass
	var cs := CollisionShape3D.new()
	var shape := CylinderShape3D.new()
	shape.radius = R
	shape.height = 1.0
	cs.shape = shape
	ground.add_child(cs)
	ground.position = Vector3(0, -0.5, 0)
	add_child(ground)
	var rng := RandomNumberGenerator.new()
	rng.seed = 7
	for i in 12: # clouds drifting below and around
		var c := MeshInstance3D.new()
		var s := SphereMesh.new()
		s.radius = rng.randf_range(6, 11)
		s.height = s.radius * 1.1
		c.mesh = s
		var cm := StandardMaterial3D.new()
		cm.albedo_color = Color(1, 1, 1, 0.92)
		cm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		cm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		c.material_override = cm
		var a := rng.randf() * TAU
		c.position = Vector3(cos(a), 0, sin(a)) * rng.randf_range(120, 170) + Vector3(0, rng.randf_range(-40, 15), 0)
		c.scale = Vector3(1.8, 0.6, 1.2)
		c.set_meta("spin", rng.randf_range(0.008, 0.02))
		c.add_to_group("cloud")
		add_child(c)


func _make_city() -> void:
	_cyl(CITY, CITY, 0.1, Vector3(0, 0.05, 0), "pave", self, 24)
	for d in [Vector3(1, 0, 0), Vector3(0, 0, 1)]: # two main streets
		var s := _box(Vector3(CITY * 2 - 2, 0.06, 4) if d.x > 0 else Vector3(4, 0.06, CITY * 2 - 2), Vector3(0, 0.12, 0), "road")
		s.name = "street"
	_cyl(4.5, 5, 0.8, Vector3(0, 0.4, 0), "stone") # fountain
	_cyl(3.6, 3.6, 0.2, Vector3(0, 0.85, 0), "water")
	_cyl(0.6, 0.8, 2.4, Vector3(0, 1.6, 0), "stone")
	# offices, each in its own colour: one MultiMesh, one draw call
	var spots: Array = []
	var rng := RandomNumberGenerator.new()
	rng.seed = 11
	for x in range(-25, 26, 6):
		for z in range(-25, 26, 6):
			var p := Vector3(x + 0.5, 0, z + 0.5)
			if p.length() > CITY - 4 or absf(p.x) < 5 or absf(p.z) < 5: # keep the streets clear
				continue
			if p.distance_to(Vector3(-14, 0, -12)) < 9 or p.distance_to(Vector3(13, 0, -13)) < 7 or p.distance_to(Vector3(13, 0, 13)) < 4:
				continue # cinema, travel agency, weather tower
			spots.append(p)
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	mm.mesh = cube
	mm.instance_count = spots.size() * 2
	var tones := ["#f4a261", "#8ecae6", "#e76f51", "#a98fe0", "#7fc46f", "#ffd166", "#5fa8d3"]
	for i in spots.size():
		var h := rng.randf_range(4, 13)
		var w := rng.randf_range(3.8, 5.0)
		var p: Vector3 = spots[i]
		mm.set_instance_transform(i * 2, Transform3D(Basis().scaled(Vector3(w, h, w)), p + Vector3(0, h / 2, 0)))
		mm.set_instance_color(i * 2, Color(tones[rng.randi() % tones.size()]))
		mm.set_instance_transform(i * 2 + 1, Transform3D(Basis().scaled(Vector3(w * 0.6, 1.2, w * 0.6)), p + Vector3(0, h + 0.6, 0)))
		mm.set_instance_color(i * 2 + 1, Color("#8a8f96"))
	var mi := MultiMeshInstance3D.new()
	mi.multimesh = mm
	mi.material_override = mats.tint
	add_child(mi)
	# the MRT station sits on the loop, north of the city
	var st := Node3D.new()
	st.position = Vector3(0, 0, -TRACK - 3.2)
	add_child(st)
	_box(Vector3(16, 1, 4), Vector3(0, 0.5, 0), "stone", st)
	for x in [-6.5, -2, 2, 6.5]:
		_box(Vector3(0.4, 3, 0.4), Vector3(x, 2.5, 1), "white", st)
	_box(Vector3(17, 0.5, 5), Vector3(0, 4.2, 0.5), "mrt", st)
	_sign("CAVE STATION", Vector3(0, 6.5, 0), st)
	_village("cinema", "CINEMA", Vector3(-14, 0, -12), func(n: Node3D) -> void:
		_box(Vector3(14, 8, 10), Vector3(0, 4, 0), "cinema", n)
		_box(Vector3(12, 1.6, 0.6), Vector3(0, 6.2, 5.2), "gold", n) # the marquee
		for x in [-4, 0, 4]:
			_box(Vector3(2.4, 3.2, 0.3), Vector3(x, 2.6, 5.1), "white", n)
		_box(Vector3(3, 2.6, 0.4), Vector3(0, 1.3, 5.1), "dark", n))
	_village("planner", "TRAVEL", Vector3(13, 0, -13), func(n: Node3D) -> void:
		_box(Vector3(9, 6, 7), Vector3(0, 3, 0), "travel", n)
		_box(Vector3(7, 2.2, 0.3), Vector3(0, 3, 3.6), "glass", n)
		_cyl(1.6, 1.0, 2.2, Vector3(0, 9, 0), "roof", n) # a hot-air balloon on the roof
		_box(Vector3(0.9, 0.7, 0.9), Vector3(0, 7.3, 0), "wood", n))
	_village("weather", "WEATHER", Vector3(13, 0, 13), func(n: Node3D) -> void:
		for c in [Vector3(-1, 0, -1), Vector3(1, 0, -1), Vector3(-1, 0, 1), Vector3(1, 0, 1)]:
			_box(Vector3(0.35, 12, 0.35), c + Vector3(0, 6, 0), "white", n)
		_box(Vector3(3, 0.4, 3), Vector3(0, 12, 0), "stone", n)
		var dome := MeshInstance3D.new()
		var s := SphereMesh.new()
		s.radius = 1.4
		s.height = 2.8
		dome.mesh = s
		dome.material_override = mats.white
		dome.position = Vector3(0, 13.4, 0)
		n.add_child(dome))


func _make_farm() -> void:
	_village("farm", "FARM", FARM_AT, func(n: Node3D) -> void:
		var crops := ["#7cc35a", "#e0b33a", "#ff8a3d", "#5aa84f"]
		for fx in 2:
			for fz in 2:
				var c := Vector3(fx * 16 - 8, 0, fz * 12 - 6)
				_box(Vector3(14, 0.15, 10), c + Vector3(0, 0.08, 0), "dirt", n)
				for row in 7:
					_box(Vector3(12.5, 0.7, 0.6), c + Vector3(0, 0.45, row * 1.35 - 4), "white", n).material_override = _mat(crops[fx * 2 + fz])
		_box(Vector3(8, 6, 7), Vector3(22, 3, 0), "roof", n) # barn
		_box(Vector3(8.6, 1.2, 7.6), Vector3(22, 6.4, 0), "white", n)
		_box(Vector3(2.6, 3.4, 0.3), Vector3(22, 1.7, 3.6), "white", n)
		_cyl(1.8, 1.8, 10, Vector3(22, 5, 7), "stone", n)
		_cyl(0.1, 2.0, 1.6, Vector3(22, 10.8, 7), "roof", n))


func _make_harbor() -> void:
	_cyl(16, 16, 0.12, LAKE_AT + Vector3(0, 0.06, 0), "water", self, 20)
	_village("harbor", "HARBOR", LAKE_AT + Vector3(14, 0, 0), func(n: Node3D) -> void:
		_box(Vector3(9, 0.4, 2.2), Vector3(-6, 0.5, 0), "wood", n) # the pier
		for x in [-2.5, -6, -9.5]:
			_box(Vector3(0.4, 1.4, 0.4), Vector3(x, 0.2, 1.2), "trunk", n)
		_box(Vector3(3.2, 0.8, 1.6), Vector3(-9, 0.45, 3), "brick", n) # a little boat
		_box(Vector3(5, 3.6, 4), Vector3(3, 1.8, 0), "wood", n) # the fishing shack
		_box(Vector3(5.6, 0.6, 4.6), Vector3(3, 3.9, 0), "roof", n))


func _make_trees() -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = 23
	var spots: Array = []
	var tries := 0
	while spots.size() < 150 and tries < 3000:
		tries += 1
		var a := rng.randf() * TAU
		var d := sqrt(rng.randf_range(pow(CITY + 3, 2), pow(R - 4, 2)))
		var p := Vector3(cos(a) * d, 0, sin(a) * d)
		if absf(p.length() - TRACK) < 3 or p.distance_to(LAKE_AT) < 20 or (absf(p.x - FARM_AT.x - 6) < 26 and absf(p.z - FARM_AT.z) < 16):
			continue
		var clear := true
		for pl in plots:
			var o: Vector3 = pl.origin
			if p.x > o.x - 3 and p.x < o.x + PLOT + 3 and p.z > o.z - 3 and p.z < o.z + PLOT + 3:
				clear = false
		if clear:
			spots.append(p)
	var trunks := MultiMesh.new()
	trunks.transform_format = MultiMesh.TRANSFORM_3D
	trunks.mesh = cube
	trunks.instance_count = spots.size()
	var leaves := MultiMesh.new()
	leaves.transform_format = MultiMesh.TRANSFORM_3D
	leaves.use_colors = true
	leaves.mesh = cube
	leaves.instance_count = spots.size() * 2
	for i in spots.size():
		var p: Vector3 = spots[i]
		var h := rng.randf_range(2, 4)
		var s := rng.randf_range(2.6, 4.0)
		trunks.set_instance_transform(i, Transform3D(Basis().scaled(Vector3(0.8, h, 0.8)), p + Vector3(0, h / 2, 0)))
		var green := Color("#4fae5a").lerp(Color("#2f8a3e"), rng.randf())
		leaves.set_instance_transform(i * 2, Transform3D(Basis().scaled(Vector3(s, s * 0.8, s)), p + Vector3(0, h + s * 0.4, 0)))
		leaves.set_instance_color(i * 2, green)
		leaves.set_instance_transform(i * 2 + 1, Transform3D(Basis().scaled(Vector3(s * 0.6, s * 0.5, s * 0.6)), p + Vector3(0, h + s * 0.95, 0)))
		leaves.set_instance_color(i * 2 + 1, green.lightened(0.15))
	var a1 := MultiMeshInstance3D.new()
	a1.multimesh = trunks
	a1.material_override = mats.trunk
	add_child(a1)
	var a2 := MultiMeshInstance3D.new()
	a2.multimesh = leaves
	a2.material_override = mats.tint
	add_child(a2)


# ---------- plots and houses ----------

func _make_plot_ground(p: Dictionary) -> void:
	var o: Vector3 = p.origin
	var col := Color(COLORS.get(str(p.m.get("color", "orange")), "#ff6b3d"))
	var c := o + Vector3(PLOT / 2.0, 0, PLOT / 2.0)
	_box(Vector3(PLOT, 0.06, PLOT), c + Vector3(0, 0.03, 0), "plot")
	var fm := _mat(col.to_html(false))
	for side in 4: # a low fence in the owner's colour
		var horiz := side < 2
		var sz := Vector3(PLOT, 0.3, 0.2) if horiz else Vector3(0.2, 0.3, PLOT)
		var off := Vector3(0, 0.15, (-PLOT / 2.0) if side == 0 else (PLOT / 2.0)) if horiz else Vector3((-PLOT / 2.0) if side == 2 else (PLOT / 2.0), 0.15, 0)
		_box(sz, c + off, "white").material_override = fm
	var flag := _box(Vector3(0.15, 2.4, 0.15), o + Vector3(0.3, 1.2, PLOT - 0.3), "white")
	_box(Vector3(1.1, 0.7, 0.08), Vector3(0.6, 0.85, 0), "white", flag).material_override = fm
	var you := str(p.m.id) == my_id
	var l := _label3d(str(p.m.name).to_upper() + ("  (YOU)" if you else ""), 80, col.lightened(0.35))
	l.position = c + Vector3(0, 13, 0)
	add_child(l)
	p.label = l


func _path_to_city(p: Dictionary) -> void:
	var c: Vector3 = p.origin + Vector3(PLOT / 2.0, 0, PLOT / 2.0)
	var dir := -c.normalized()
	var a := c + dir * (PLOT / 2.0 + 0.5)
	var b := dir * -(CITY - 1)
	var len := a.distance_to(b)
	var path := _box(Vector3(2.6, 0.05, len), (a + b) / 2 + Vector3(0, 0.04, 0), "path")
	path.rotation.y = atan2(dir.x, dir.z)


## Everyone's home looks different: one of six styles, sized and coloured from their name. (Later: you build your own.)
func _house(p: Dictionary, seed_v: int) -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = seed_v
	var style := absi(seed_v) % 6
	var v: Dictionary = p.vox
	var ox := rng.randi_range(2, 5)
	var oz := rng.randi_range(1, 3)
	var wall: String = ["wood", "brick", "stone", "white"][rng.randi() % 4]
	match style:
		0: # cottage with a stepped roof
			_shell(v, Vector3i(ox, 0, oz), 7, 6, 3, wall, true)
			_stepped_roof(v, Vector3i(ox, 3, oz), 7, 6, "roof")
		1: # tall tower with a glass top
			_shell(v, Vector3i(ox + 1, 0, oz + 1), 5, 5, 9, "stone", true)
			_shell(v, Vector3i(ox + 1, 9, oz + 1), 5, 5, 2, "glass", false)
			_slab(v, Vector3i(ox + 1, 11, oz + 1), 5, 5, "roof")
		2: # wide bungalow with a flat roof and a hedge
			_shell(v, Vector3i(ox - 1, 0, oz), 10, 6, 3, wall, true)
			_slab(v, Vector3i(ox - 1, 3, oz), 10, 6, "dark")
			for x in range(1, PLOT - 1, 2):
				v[Vector3i(x, 0, PLOT - 2)] = "leaf"
		3: # two floors and a balcony
			_shell(v, Vector3i(ox, 0, oz), 7, 6, 3, wall, true)
			_slab(v, Vector3i(ox, 3, oz), 7, 8, "wood")
			_shell(v, Vector3i(ox, 4, oz), 7, 6, 3, wall, false)
			_stepped_roof(v, Vector3i(ox, 7, oz), 7, 6, "roof")
		4: # A-frame cabin
			for y in 5:
				for x in range(y, 9 - y):
					for z in 7:
						if z == 0 or z == 6 or x == y or x == 8 - y:
							v[Vector3i(ox - 1 + x, y, oz + z)] = "roof" if x == y or x == 8 - y else "wood"
			v.erase(Vector3i(ox + 3, 0, oz + 6))
			v.erase(Vector3i(ox + 3, 1, oz + 6))
			v[Vector3i(ox + 3, 2, oz + 6)] = "glass"
		5: # glass greenhouse home
			_shell(v, Vector3i(ox, 0, oz), 8, 7, 4, "glass", true)
			for x in 8:
				for z in 7:
					v[Vector3i(ox + x, 0, oz + z)] = "white" if x == 0 or z == 0 or x == 7 or z == 6 else v.get(Vector3i(ox + x, 0, oz + z), "white")
			_slab(v, Vector3i(ox, 4, oz), 8, 7, "glass")
			for x in range(1, 7):
				v[Vector3i(ox + x, 1, oz + 3)] = "leaf"
	for c in v.keys(): # keep everything inside the plot
		if c.x < 0 or c.x >= PLOT or c.z < 0 or c.z >= PLOT:
			v.erase(c)
	p.cannon = Vector3i(2, 0, PLOT - 2)


func _shell(v: Dictionary, o: Vector3i, w: int, d: int, h: int, mat: String, door: bool) -> void:
	for y in h:
		for x in w:
			for z in d:
				var ex := x == 0 or x == w - 1
				var ez := z == 0 or z == d - 1
				if not (ex or ez):
					continue
				if door and z == d - 1 and x == w / 2 and o.y + y < 2:
					continue
				var m := "stone" if ex and ez and mat != "glass" else mat
				if y == 1 and not ex and ez and (x == 1 or x == w - 2) and mat != "glass":
					m = "glass"
				v[o + Vector3i(x, y, z)] = m


func _slab(v: Dictionary, o: Vector3i, w: int, d: int, mat: String) -> void:
	for x in w:
		for z in d:
			v[o + Vector3i(x, 0, z)] = mat


func _stepped_roof(v: Dictionary, o: Vector3i, w: int, d: int, mat: String) -> void:
	for layer in 3:
		for x in range(layer, w - layer):
			for z in range(layer, d - layer):
				if layer < 2 and x > layer and x < w - 1 - layer and z > layer and z < d - 1 - layer:
					continue
				v[o + Vector3i(x, layer, z)] = mat


func _rebuild(p: Dictionary) -> void:
	for k in MATS:
		if not p.mm.has(k):
			var mmi := MultiMeshInstance3D.new()
			mmi.material_override = mats[k]
			add_child(mmi)
			p.mm[k] = mmi
		var list: Array = []
		for cell in p.vox:
			if p.vox[cell] == k:
				list.append(cell)
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.mesh = cube
		mm.instance_count = list.size()
		for i in list.size():
			mm.set_instance_transform(i, Transform3D(Basis(), _cell_pos(p, list[i])))
		p.mm[k].multimesh = mm


func _cell_pos(p: Dictionary, c: Vector3i) -> Vector3:
	return p.origin + Vector3(c.x + 0.5, c.y + 0.5, c.z + 0.5)


func _plot_at(w: Vector3) -> int:
	for i in plots.size():
		var o: Vector3 = plots[i].origin
		if w.x >= o.x and w.x < o.x + PLOT and w.z >= o.z and w.z < o.z + PLOT:
			return i
	return -1


func _cell_of(p: Dictionary, w: Vector3) -> Vector3i:
	return Vector3i(floori(w.x - p.origin.x), floori(w.y), floori(w.z - p.origin.z))


## A round monster in the owner's colour: at a desk typing while they work, bouncing by the door once they're off.
func _make_monster(p: Dictionary) -> void:
	var col := Color(COLORS.get(str(p.m.get("color", "orange")), "#ff6b3d"))
	var root := Node3D.new()
	var body := MeshInstance3D.new()
	var s := SphereMesh.new()
	s.radius = 0.55
	s.height = 1.0
	body.mesh = s
	body.material_override = _mat(col.to_html(false), 0.6)
	body.position.y = 0.5
	root.add_child(body)
	for side in [-1, 1]:
		var eye := MeshInstance3D.new()
		var es := SphereMesh.new()
		es.radius = 0.16
		es.height = 0.32
		eye.mesh = es
		eye.material_override = mats.white
		eye.position = Vector3(side * 0.2, 0.62, 0.45)
		root.add_child(eye)
		var pupil := MeshInstance3D.new()
		var ps := SphereMesh.new()
		ps.radius = 0.08
		ps.height = 0.16
		pupil.mesh = ps
		pupil.material_override = mats.dark
		pupil.position = Vector3(side * 0.2, 0.62, 0.59)
		root.add_child(pupil)
	root.scale = Vector3.ONE * 1.7
	add_child(root)
	p.mon = root
	p.desk = _box(Vector3(1.4, 0.7, 0.7), Vector3.ZERO, "wood")
	_box(Vector3(0.7, 0.05, 0.45), Vector3(0, 0.38, 0), "dark", p.desk)
	_place_monster(p)


func _is_working(m: Dictionary) -> bool:
	if m.get("off") != null:
		return false
	var t := _sg_time()
	if t.weekday == 0 or t.weekday == 6:
		return false
	var mins: int = t.hour * 60 + t.minute
	return mins >= int(m.get("sh", 9)) * 60 + int(m.get("sm", 0)) and mins < int(m.get("h", 18)) * 60 + int(m.get("m", 0))


func _monster_spot(p: Dictionary) -> Vector3:
	return p.origin + (Vector3(PLOT - 3.5, 0, PLOT - 1.6) if p.working else Vector3(PLOT / 2.0 + 2, 0, PLOT - 2.2))


func _place_monster(p: Dictionary) -> void:
	p.working = _is_working(p.m)
	p.desk.visible = p.working
	p.desk.position = p.origin + Vector3(PLOT - 3.5, 0.35, PLOT - 2.6)
	p.mon.position = _monster_spot(p)
	p.mon.rotation.y = PI if p.working else 0.0


# ---------- train ----------

func _make_track() -> void:
	track_curve = Curve3D.new()
	for i in 49:
		var a := i * TAU / 48
		track_curve.add_point(Vector3(cos(a) * TRACK, 0.25, sin(a) * TRACK))
	track_curve.bake_interval = 0.5
	var total := track_curve.get_baked_length()
	var n := int(total / 0.9)
	var ties := MultiMesh.new()
	ties.transform_format = MultiMesh.TRANSFORM_3D
	var tm := BoxMesh.new()
	tm.size = Vector3(1.6, 0.12, 0.35)
	ties.mesh = tm
	ties.instance_count = n
	var rails := MultiMesh.new()
	rails.transform_format = MultiMesh.TRANSFORM_3D
	var rm := BoxMesh.new()
	rm.size = Vector3(0.12, 0.12, 0.95)
	rails.mesh = rm
	rails.instance_count = n * 2
	for i in n:
		var xf := _track_xf(i * 0.9)
		ties.set_instance_transform(i, xf.translated_local(Vector3(0, -0.15, 0)))
		rails.set_instance_transform(i * 2, xf.translated_local(Vector3(-0.55, -0.05, 0)))
		rails.set_instance_transform(i * 2 + 1, xf.translated_local(Vector3(0.55, -0.05, 0)))
	var a1 := MultiMeshInstance3D.new()
	a1.multimesh = ties
	a1.material_override = mats.tie
	add_child(a1)
	var a2 := MultiMeshInstance3D.new()
	a2.multimesh = rails
	a2.material_override = mats.rail
	add_child(a2)
	for i in 4:
		var car := Node3D.new()
		_box(Vector3(1.3, 1.1, 2.5), Vector3(0, 0.75, 0), "mrt", car)
		_box(Vector3(1.34, 0.4, 2.2), Vector3(0, 0.95, 0), "glass", car)
		_box(Vector3(1.36, 0.12, 2.52), Vector3(0, 0.45, 0), "white", car)
		add_child(car)
		train.append(car)


func _track_xf(off: float) -> Transform3D:
	var total := track_curve.get_baked_length()
	off = fposmod(off, total)
	var p := track_curve.sample_baked(off)
	var q := track_curve.sample_baked(fposmod(off + 0.4, total))
	var xf := Transform3D(Basis(), p)
	if p.distance_to(q) > 0.01:
		xf = xf.looking_at(q, Vector3.UP)
	return xf


# ---------- camera and input ----------

func _make_camera() -> void:
	pivot = Node3D.new()
	add_child(pivot)
	cam = Camera3D.new()
	cam.fov = 50
	cam.far = 700
	pivot.add_child(cam)
	cam.current = true


func _fly(to: Vector3, d: float, p: float, secs := 1.6) -> void:
	var tw := create_tween().set_parallel().set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_IN_OUT)
	tw.tween_property(self, "target", to, secs)
	tw.tween_property(self, "dist", d, secs)
	tw.tween_property(self, "pitch", p, secs)


func _intro() -> void:
	if mine >= 0:
		_fly(_plot_center(mine), 36.0, 40.0, 3.0)


func _plot_center(i: int) -> Vector3:
	return plots[i].origin + Vector3(PLOT / 2.0, 1.5, PLOT / 2.0)


func _toggle_view() -> void:
	overview = not overview
	follow = null
	if overview:
		_fly(Vector3.ZERO, 165.0, 58.0)
	elif mine >= 0:
		_fly(_plot_center(mine), 36.0, 40.0)
	view_btn.text = "MY PLOT" if overview else "MAP"
	sfx.play("click")


func _update_camera(delta: float) -> void:
	if follow and is_instance_valid(follow):
		target = target.lerp(follow.global_position, 1.0 - exp(-5.0 * delta))
	pivot.position = target
	pivot.rotation_degrees = Vector3(-pitch, yaw, 0)
	cam.position = Vector3(0, 0, dist)
	trauma = maxf(0.0, trauma - delta * 1.6)
	var s := trauma * trauma
	cam.h_offset = (randf() * 2 - 1) * s * 0.9
	cam.v_offset = (randf() * 2 - 1) * s * 0.9


func _unhandled_input(e: InputEvent) -> void:
	if e is InputEventScreenTouch:
		if e.pressed:
			touches[e.index] = e.position
		else:
			touches.erase(e.index)
		pinch_d = _pinch_len()
		return
	if e is InputEventScreenDrag:
		touches[e.index] = e.position
		if touches.size() >= 2:
			var d2 := _pinch_len()
			if pinch_d > 0:
				dist = clampf(dist * pinch_d / maxf(d2, 1.0), 12.0, 180.0)
			pinch_d = d2
			dragging = true
		return
	if e is InputEventMouseButton:
		if e.button_index == MOUSE_BUTTON_WHEEL_UP and e.pressed:
			dist = clampf(dist * 0.9, 12.0, 180.0)
		elif e.button_index == MOUSE_BUTTON_WHEEL_DOWN and e.pressed:
			dist = clampf(dist * 1.1, 12.0, 180.0)
		elif e.button_index == MOUSE_BUTTON_LEFT:
			if e.pressed:
				press_at = e.position
				press_t = Time.get_ticks_msec()
				dragging = false
			elif not dragging and touches.size() < 2 and Time.get_ticks_msec() - press_t < 600:
				_tap(e.position)
	elif e is InputEventMouseMotion and (e.button_mask & MOUSE_BUTTON_MASK_LEFT) and touches.size() < 2:
		if e.position.distance_to(press_at) > 12:
			dragging = true
		if dragging:
			follow = null
			yaw -= e.relative.x * 0.3
			pitch = clampf(pitch + e.relative.y * 0.25, 15.0, 82.0)


func _pinch_len() -> float:
	if touches.size() < 2:
		return 0.0
	var v: Array = touches.values()
	return (v[0] as Vector2).distance_to(v[1])


## What a tap ray hits first: a block on any plot, or the ground. Returns {at, plot, cell, prev, ground}.
## shortcut: fixed 0.05 m steps instead of a voxel DDA; fine at this size, swap if plots get much bigger.
func _pick(at: Vector2) -> Dictionary:
	var from := cam.project_ray_origin(at)
	var dir := cam.project_ray_normal(at)
	var prev := Vector3i(-99, -99, -99)
	var prev_plot := -1
	var t := 0.0
	while t < 400.0:
		var w := from + dir * t
		var i := _plot_at(w)
		if i >= 0:
			var c := _cell_of(plots[i], w)
			if plots[i].vox.has(c):
				return {"at": _cell_pos(plots[i], c), "plot": i, "cell": c, "prev": prev if prev_plot == i else Vector3i(-99, -99, -99), "ground": false}
			prev = c
			prev_plot = i
		else:
			prev_plot = -1
		if w.y <= 0.0:
			return {"at": Vector3(w.x, 0, w.z), "plot": i, "cell": Vector3i(floori(w.x - (plots[i].origin.x if i >= 0 else 0.0)), 0, floori(w.z - (plots[i].origin.z if i >= 0 else 0.0))), "prev": prev, "ground": true}
		t += 0.05 if t > 8 else 0.1
	return {}


func _tap(at: Vector2) -> void:
	if ball:
		return
	var hit := _pick(at)
	if hit.is_empty():
		return
	if aiming:
		if Vector3(hit.at.x, 0, hit.at.z).length() > R:
			return
		_set_aim(hit.at)
		return
	if mine < 0 or hit.plot != mine:
		_hint("Tap your own plot to build. Theirs are theirs.")
		return
	var p: Dictionary = plots[mine]
	if tool == "remove":
		if not hit.ground:
			_remove_block(p, hit.cell)
		return
	var put: Vector3i = hit.cell if hit.ground else hit.prev
	if put.y < 0 or put.y >= MAX_H or put.x < 0 or put.x >= PLOT or put.z < 0 or put.z >= PLOT:
		_hint("That's as high as a plot goes.")
		return
	_place_block(p, put, tool)


# ---------- building ----------

func _place_block(p: Dictionary, c: Vector3i, mat: String) -> void:
	if p.vox.has(c):
		return
	var pop := MeshInstance3D.new() # pops in, then joins the plot's block mesh
	pop.mesh = cube
	pop.material_override = mats[mat]
	pop.position = _cell_pos(p, c)
	pop.scale = Vector3.ONE * 0.2
	add_child(pop)
	p.vox[c] = mat
	var tw := pop.create_tween()
	tw.tween_property(pop, "scale", Vector3.ONE, 0.18).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_callback(func() -> void:
		_rebuild(p)
		pop.queue_free())
	sfx.play("stone" if mat == "stone" else ("glass" if mat == "glass" else "wood"), -6.0)


func _remove_block(p: Dictionary, c: Vector3i) -> void:
	var mat: String = p.vox[c]
	p.vox.erase(c)
	_debris(_cell_pos(p, c), mat, Vector3.UP * 3)
	_settle(p)
	_rebuild(p)
	sfx.play("click")


# ---------- cannon ----------

func _make_cannon() -> void:
	var p: Dictionary = plots[mine]
	p.vox.erase(p.cannon)
	cannon = Node3D.new()
	cannon.position = _cell_pos(p, p.cannon) - Vector3(0, 0.5, 0)
	add_child(cannon)
	_box(Vector3(1.6, 0.6, 1.6), Vector3(0, 0.3, 0), "wood", cannon)
	barrel = Node3D.new()
	barrel.position = Vector3(0, 1.0, 0)
	cannon.add_child(barrel)
	var tube := _cyl(0.32, 0.42, 2.2, Vector3(0, 0, -0.8), "dark", barrel, 12)
	tube.rotation.x = PI / 2
	aim_dots = MultiMeshInstance3D.new()
	var dm := MultiMesh.new()
	dm.transform_format = MultiMesh.TRANSFORM_3D
	var ds := SphereMesh.new()
	ds.radius = 0.2
	ds.height = 0.4
	dm.mesh = ds
	dm.instance_count = 28
	aim_dots.multimesh = dm
	var wm := StandardMaterial3D.new()
	wm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	wm.albedo_color = Color.WHITE
	aim_dots.material_override = wm
	aim_dots.visible = false
	add_child(aim_dots)
	aim_ring = MeshInstance3D.new()
	var tor := TorusMesh.new()
	tor.inner_radius = 1.6
	tor.outer_radius = 2.2
	aim_ring.mesh = tor
	var rm := StandardMaterial3D.new()
	rm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	rm.albedo_color = Color("#e5383b")
	aim_ring.material_override = rm
	aim_ring.visible = false
	add_child(aim_ring)


func _muzzle() -> Vector3:
	return cannon.position + Vector3(0, 1.4, 0)


func _launch_v(to: Vector3) -> Array:
	var from := _muzzle()
	var flight := clampf(from.distance_to(to) / 20.0, 1.2, 3.4)
	return [(to - from) / flight + Vector3(0, 0.5 * GRAV * flight, 0), flight]


func _fire_pressed() -> void:
	if ball or mine < 0:
		return
	if not aiming:
		if plots.size() < 2:
			_hint("Nobody next door to aim at yet.")
			return
		aiming = true
		_set_aim(_aim_point(plots[next_target]))
		fire_btn.text = "SHOOT!"
		cancel_btn.visible = true
		_hint("Tap anywhere to aim · then SHOOT!")
		sfx.play("click")
		_fly((_muzzle() + aim_target) / 2, clampf(_muzzle().distance_to(aim_target) * 1.3, 40, 170), 58.0, 1.0)
	else:
		_shoot()


func _cancel_aim() -> void:
	aiming = false
	aim_dots.visible = false
	aim_ring.visible = false
	fire_btn.text = "FIRE"
	cancel_btn.visible = false
	_hint("Drag to look around · tap your plot to build")


func _set_aim(to: Vector3) -> void:
	var from := _muzzle()
	var flat := Vector2(to.x - from.x, to.z - from.z)
	if flat.length() > MAX_RANGE:
		var f := flat.normalized() * MAX_RANGE
		to = Vector3(from.x + f.x, to.y, from.z + f.y)
		_hint("That's as far as the cannon reaches.")
	aim_target = to
	var lv: Array = _launch_v(to)
	var v: Vector3 = lv[0]
	var flight: float = lv[1]
	var mm := aim_dots.multimesh
	for i in mm.instance_count:
		var t := flight * float(i + 1) / (mm.instance_count + 1)
		mm.set_instance_transform(i, Transform3D(Basis(), from + v * t + Vector3(0, -0.5 * GRAV * t * t, 0)))
	aim_dots.visible = true
	aim_ring.position = Vector3(to.x, maxf(to.y - 0.4, 0.15), to.z)
	aim_ring.visible = true
	barrel.rotation = Vector3(deg_to_rad(35), atan2(-(to.x - from.x), -(to.z - from.z)), 0)
	barrel.rotation_order = EULER_ORDER_YXZ


func _aim_point(p: Dictionary) -> Vector3:
	var sum := Vector3.ZERO
	var n := 0
	for c in p.vox:
		if p.vox[c] != "roof":
			sum += _cell_pos(p, c)
			n += 1
	return sum / n if n > 0 else p.origin + Vector3(PLOT / 2.0, 1, PLOT / 2.0)


func _shoot() -> void:
	var lv: Array = _launch_v(aim_target)
	ball_v = lv[0]
	var from := _muzzle()
	_cancel_aim()
	ball = MeshInstance3D.new()
	var s := SphereMesh.new()
	s.radius = 0.5
	s.height = 1.0
	(ball as MeshInstance3D).mesh = s
	(ball as MeshInstance3D).material_override = mats.dark
	ball.position = from
	add_child(ball)
	follow = ball
	overview = false
	view_btn.text = "MAP"
	trauma = 0.4
	sfx.play("fire")
	_puff(from, Color(0.95, 0.93, 0.88), 14, 3.0)
	var kick := barrel.create_tween() # recoil
	kick.tween_property(barrel, "position:z", 0.6, 0.06)
	kick.tween_property(barrel, "position:z", 0.0, 0.35).set_trans(Tween.TRANS_ELASTIC).set_ease(Tween.EASE_OUT)
	var tgt := _plot_at(aim_target)
	if tgt >= 0 and tgt != mine:
		next_target = (tgt + 1) % plots.size()
		if next_target == mine:
			next_target = (next_target + 1) % plots.size()
	_hint("Incoming!")


func _update_ball(delta: float) -> void:
	if not ball:
		return
	ball_v.y -= GRAV * delta
	var next := ball.position + ball_v * delta
	var i := _plot_at(next)
	if (i >= 0 and plots[i].vox.has(_cell_of(plots[i], next))) or next.y <= 0.3:
		_explode(next)
		return
	if Vector2(next.x, next.z).length() > R + 30 or next.y < -40:
		ball.queue_free()
		ball = null
		follow = null
		_hint("Over the edge! Into the clouds.")
		return
	ball.position = next
	if randf() < 0.6:
		_puff(ball.position, Color(0.85, 0.85, 0.85, 0.8), 1, 0.4)


func _explode(at: Vector3) -> void:
	ball.queue_free()
	ball = null
	var removed := 0
	var hurt := ""
	var r := 2.4
	for p in plots:
		var o: Vector3 = p.origin
		if at.x < o.x - r or at.x > o.x + PLOT + r or at.z < o.z - r or at.z > o.z + PLOT + r:
			continue
		var before: int = p.vox.size()
		for c in p.vox.keys():
			var wp := _cell_pos(p, c)
			if wp.distance_to(at) <= r:
				var mat: String = p.vox[c]
				p.vox.erase(c)
				_debris(wp, mat, (wp - at).normalized() * randf_range(6, 11) + Vector3(0, randf_range(4, 8), 0))
		_settle(p)
		_rebuild(p)
		if p.vox.size() < before:
			removed += before - p.vox.size()
			hurt = str(p.m.name)
	removed_total += removed
	if at.y < 1.2 and Vector2(at.x, at.z).length() < R - 1:
		_crater(Vector3(at.x, 0, at.z))
	trauma = 1.0
	sfx.play("boom")
	if removed > 0:
		sfx.play("glass", -6.0)
	_puff(at, Color(0.35, 0.33, 0.32, 0.9), 30, 6.0)
	_flash(at)
	_hint("BOOM! %d blocks off %s's house." % [removed, hurt] if removed > 0 else "BOOM! Just a hole in the grass.")
	var tw := create_tween()
	tw.tween_interval(1.6)
	tw.tween_callback(func() -> void:
		follow = null)


## A scorched hole with dirt thrown up around it. Grass fills it back in over REFILL seconds.
func _crater(at: Vector3) -> void:
	var n := Node3D.new()
	n.position = at
	add_child(n)
	_cyl(2.4, 1.2, 0.5, Vector3(0, -0.12, 0), "crater", n, 12)
	var rng := RandomNumberGenerator.new()
	rng.randomize()
	for i in 9:
		var a := i * TAU / 9 + rng.randf_range(-0.2, 0.2)
		var b := _box(Vector3.ONE * rng.randf_range(0.5, 0.9), Vector3(cos(a) * 2.6, 0.2, sin(a) * 2.6), "dirt", n)
		b.rotation = Vector3(rng.randf(), rng.randf(), rng.randf())
	craters.append(n)
	var tw := n.create_tween()
	tw.tween_property(n, "scale", Vector3(0.05, 0.05, 0.05), REFILL).set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_IN)
	tw.tween_callback(func() -> void:
		craters.erase(n)
		n.queue_free())


## Block rules: anything no longer joined to the ground (through faces) falls.
func _settle(p: Dictionary) -> int:
	var held := {}
	var stack: Array = []
	for c in p.vox:
		if c.y == 0:
			held[c] = true
			stack.append(c)
	while stack.size() > 0:
		var c: Vector3i = stack.pop_back()
		for d in [Vector3i(1, 0, 0), Vector3i(-1, 0, 0), Vector3i(0, 1, 0), Vector3i(0, -1, 0), Vector3i(0, 0, 1), Vector3i(0, 0, -1)]:
			var n: Vector3i = c + d
			if p.vox.has(n) and not held.has(n):
				held[n] = true
				stack.append(n)
	var fall := 0
	for c in p.vox.keys():
		if not held.has(c):
			var mat: String = p.vox[c]
			p.vox.erase(c)
			_debris(_cell_pos(p, c), mat, Vector3(randf_range(-1, 1), 0, randf_range(-1, 1)))
			fall += 1
	return fall


func _debris(at: Vector3, mat: String, v: Vector3) -> void:
	if debris_n > 70: # shortcut: caps flying blocks for phones; past that they just vanish
		return
	debris_n += 1
	var rb := RigidBody3D.new()
	var mi := MeshInstance3D.new()
	mi.mesh = cube
	mi.material_override = mats[mat]
	mi.scale = Vector3.ONE * 0.92
	rb.add_child(mi)
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = Vector3.ONE * 0.9
	cs.shape = bs
	rb.add_child(cs)
	rb.position = at
	rb.linear_velocity = v
	rb.angular_velocity = Vector3(randf_range(-6, 6), randf_range(-6, 6), randf_range(-6, 6))
	add_child(rb)
	var tw := rb.create_tween()
	tw.tween_interval(3.2)
	tw.tween_property(mi, "scale", Vector3.ZERO, 0.4)
	tw.tween_callback(func() -> void:
		debris_n -= 1
		rb.queue_free())


func _puff(at: Vector3, col: Color, n: int, speed: float) -> void:
	var cp := CPUParticles3D.new()
	var s := SphereMesh.new()
	s.radius = 0.35
	s.height = 0.7
	cp.mesh = s
	var m := StandardMaterial3D.new()
	m.albedo_color = col
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.vertex_color_use_as_albedo = true
	cp.material_override = m
	cp.amount = n
	cp.one_shot = true
	cp.explosiveness = 1.0
	cp.lifetime = 1.1
	cp.direction = Vector3.UP
	cp.spread = 180
	cp.initial_velocity_min = speed * 0.4
	cp.initial_velocity_max = speed
	cp.gravity = Vector3(0, 1.5, 0)
	cp.damping_min = 2.0
	cp.damping_max = 4.0
	cp.scale_amount_min = 0.8
	cp.scale_amount_max = 2.2
	var fade := Gradient.new()
	fade.set_color(0, col)
	fade.set_color(1, Color(col.r, col.g, col.b, 0))
	cp.color_ramp = fade
	cp.position = at
	add_child(cp)
	cp.emitting = true
	cp.finished.connect(cp.queue_free)


func _flash(at: Vector3) -> void:
	var l := OmniLight3D.new()
	l.light_color = Color("#ffd34d")
	l.light_energy = 8.0
	l.omni_range = 12.0
	l.position = at + Vector3(0, 1, 0)
	add_child(l)
	var fb := MeshInstance3D.new()
	var s := SphereMesh.new()
	s.radius = 1.0
	s.height = 2.0
	fb.mesh = s
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.albedo_color = Color(1, 0.85, 0.4, 0.9)
	fb.material_override = m
	fb.position = at
	add_child(fb)
	var tw := create_tween().set_parallel()
	tw.tween_property(l, "light_energy", 0.0, 0.45)
	tw.tween_property(fb, "scale", Vector3.ONE * 3.2, 0.3)
	tw.tween_property(m, "albedo_color:a", 0.0, 0.3)
	tw.chain().tween_callback(func() -> void:
		l.queue_free()
		fb.queue_free())


# ---------- sky and time ----------

func _sg_time() -> Dictionary:
	var t := Time.get_datetime_dict_from_unix_time(int(Time.get_unix_time_from_system()) + 8 * 3600)
	if hour_override >= 0:
		t.hour = int(hour_override)
		t.minute = int(fmod(hour_override, 1.0) * 60)
	return t


func _update_sky() -> void:
	var t := _sg_time()
	var h: float = t.hour + t.minute / 60.0
	var day := clampf((h - 6.5) / 13.0, 0.0, 1.0) # 6:30 am to 7:30 pm
	var up := sin(day * PI)
	var is_day := h > 6.5 and h < 19.5
	var dusk := clampf(1.0 - absf(h - 19.0) / 1.4, 0.0, 1.0) + clampf(1.0 - absf(h - 7.0) / 1.2, 0.0, 1.0)
	if is_day:
		sun.rotation_degrees = Vector3(-lerpf(8.0, 70.0, up), lerpf(-110.0, 70.0, day), 0)
		sun.light_color = Color("#fff4e0").lerp(Color("#ff9a4d"), dusk)
		sun.light_energy = lerpf(0.45, 0.95, up)
	else:
		sun.rotation_degrees = Vector3(-50, 30, 0) # moonlight
		sun.light_color = Color("#9db4ff")
		sun.light_energy = 0.28
	var top := Color("#3d8fd6").lerp(Color("#5a4a8a"), dusk * 0.7)
	var hor := Color("#cfeefb").lerp(Color("#ffb27a"), dusk)
	if not is_day:
		top = Color("#0b1330")
		hor = Color("#2a3560")
	sky_mat.sky_top_color = top
	sky_mat.sky_horizon_color = hor
	sky_mat.ground_horizon_color = hor
	sky_mat.ground_bottom_color = top.darkened(0.3)
	env.ambient_light_energy = 0.55 if is_day else 0.3
	var hh: int = int(t.hour) % 12
	if hh == 0:
		hh = 12
	time_label.text = "SINGAPORE %d:%02d %s" % [hh, t.minute, "AM" if t.hour < 12 else "PM"]


func _tick() -> void:
	_update_sky()
	for p in plots:
		if _is_working(p.m) != p.get("working", false):
			_place_monster(p)


# ---------- HUD ----------

func _make_hud() -> void:
	var ui := CanvasLayer.new()
	add_child(ui)
	var root := Control.new()
	root.set_anchors_preset(Control.PRESET_FULL_RECT)
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ui.add_child(root)
	var back := _btn("BACK", Color("#ffd34d"), 26)
	_place(root, back, Control.PRESET_TOP_LEFT, Vector2(18, 18), Vector2(120, 64))
	back.pressed.connect(_close)
	_place(root, _text("CAVE WORLD · FIRST LOOK", 30), Control.PRESET_CENTER_TOP, Vector2(-220, 16), Vector2(440, 40))
	_place(root, _text("NOTHING IS SAVED YET", 20, Color("#ffd34d")), Control.PRESET_CENTER_TOP, Vector2(-220, 52), Vector2(440, 30))
	time_label = _text("", 22)
	time_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	_place(root, time_label, Control.PRESET_TOP_RIGHT, Vector2(-318, 92), Vector2(300, 34))
	view_btn = _btn("MAP", Color("#cfeefb"), 24)
	_place(root, view_btn, Control.PRESET_TOP_RIGHT, Vector2(-158, 18), Vector2(140, 64))
	view_btn.pressed.connect(_toggle_view)
	hint_label = _text("Drag to look around · tap your plot to build", 24)
	_place(root, hint_label, Control.PRESET_CENTER_BOTTOM, Vector2(-340, -190), Vector2(680, 40))
	var bar := HBoxContainer.new()
	bar.add_theme_constant_override("separation", 10)
	bar.alignment = BoxContainer.ALIGNMENT_CENTER
	_place(root, bar, Control.PRESET_CENTER_BOTTOM, Vector2(-350, -140), Vector2(700, 118))
	for k in [["wood", "WOOD", "#c8894a"], ["stone", "STONE", "#a9b0b8"], ["glass", "GLASS", "#aee3fb"], ["remove", "REMOVE", "#ffffff"]]:
		var b := _btn(k[1], Color(k[2]), 24)
		b.custom_minimum_size = Vector2(118, 104)
		b.pressed.connect(_pick_tool.bind(k[0]))
		bar.add_child(b)
		tool_btns[k[0]] = b
	fire_btn = _btn("FIRE", Color("#e5383b"), 34)
	fire_btn.custom_minimum_size = Vector2(150, 118)
	fire_btn.add_theme_color_override("font_color", Color.WHITE)
	fire_btn.add_theme_color_override("font_pressed_color", Color.WHITE)
	fire_btn.add_theme_color_override("font_hover_color", Color.WHITE)
	fire_btn.pressed.connect(_fire_pressed)
	bar.add_child(fire_btn)
	cancel_btn = _btn("X", Color.WHITE, 34) # the font has no ✕
	_place(root, cancel_btn, Control.PRESET_BOTTOM_RIGHT, Vector2(-96, -260), Vector2(78, 72))
	cancel_btn.pressed.connect(_cancel_aim)
	cancel_btn.visible = false
	_pick_tool("wood")


func _pick_tool(k: String) -> void:
	tool = k
	if aiming:
		_cancel_aim()
	for key in tool_btns:
		var b: Button = tool_btns[key]
		b.modulate = Color.WHITE if key == k else Color(1, 1, 1, 0.55)
		b.scale = Vector2.ONE
	var sb: Button = tool_btns[k]
	sb.pivot_offset = sb.size / 2
	sb.scale = Vector2(1.12, 1.12)
	create_tween().tween_property(sb, "scale", Vector2.ONE, 0.25).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	sfx.play("click")


func _btn(text: String, bg: Color, size: int) -> Button:
	var b := Button.new()
	b.text = text
	b.focus_mode = Control.FOCUS_NONE
	b.add_theme_font_size_override("font_size", size)
	b.add_theme_color_override("font_color", Color("#3d2410"))
	b.add_theme_color_override("font_pressed_color", Color("#3d2410"))
	b.add_theme_color_override("font_hover_color", Color("#3d2410"))
	for st in ["normal", "hover", "pressed", "focus"]:
		var s := StyleBoxFlat.new()
		s.bg_color = bg if st != "pressed" else bg.darkened(0.12)
		s.border_color = Color("#3d2410")
		s.set_border_width_all(5)
		s.border_width_bottom = 5 if st == "pressed" else 11
		s.set_corner_radius_all(22)
		b.add_theme_stylebox_override(st, s)
	return b


func _text(t: String, size: int, col := Color.WHITE) -> Label:
	var l := Label.new()
	l.text = t
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", col)
	l.add_theme_color_override("font_outline_color", Color("#3d2410"))
	l.add_theme_constant_override("outline_size", 10)
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return l


func _place(root: Control, c: Control, preset: int, off: Vector2, size: Vector2) -> void:
	root.add_child(c)
	c.set_anchors_preset(preset)
	c.position = Vector2.ZERO
	c.offset_left = off.x
	c.offset_top = off.y
	c.offset_right = off.x + size.x
	c.offset_bottom = off.y + size.y


func _hint(t: String) -> void:
	hint_label.text = t
	hint_label.pivot_offset = hint_label.size / 2
	hint_label.scale = Vector2(1.1, 1.1)
	create_tween().tween_property(hint_label, "scale", Vector2.ONE, 0.2)


func _close() -> void:
	if OS.has_feature("web"):
		JavaScriptBridge.eval("parent!==window?parent.postMessage({caveWorld:'close'},location.origin):history.back()")


# ---------- frame ----------

func _process(delta: float) -> void:
	_update_ball(delta)
	_update_camera(delta)
	train_t += delta * 7.0
	for i in train.size():
		(train[i] as Node3D).transform = _track_xf(train_t - i * 2.8)
	var now := Time.get_ticks_msec() * 0.001
	for p in plots:
		var m: Node3D = p.mon
		var base := _monster_spot(p)
		if p.working: # typing: a quick little jiggle
			m.position.y = absf(sin(now * 14.0 + base.x)) * 0.06
			m.scale = Vector3(1.7 + sin(now * 14.0) * 0.05, 1.7, 1.7)
		else: # off work: happy bouncing by the door
			m.scale = Vector3.ONE * 1.7
			m.position.y = absf(sin(now * 3.0 + base.x)) * 0.35
	if aiming:
		aim_ring.rotate_y(delta * 2.0)
	for c in get_tree().get_nodes_in_group("cloud"):
		var n3 := c as Node3D
		n3.position = n3.position.rotated(Vector3.UP, n3.get_meta("spin") * delta)


# ---------- autotest (godot --headless --path . -- --autotest) ----------

func _run_autotest() -> void:
	var p: Dictionary = plots[mine]
	await get_tree().create_timer(3.4).timeout # let the intro camera land on your plot
	var spot := _cell_pos(p, Vector3i(13, 0, 13)) - Vector3(0, 0.5, 0)
	var n0: int = p.vox.size()
	_tap(cam.unproject_position(spot))
	await get_tree().create_timer(0.4).timeout
	print("AUTOTEST tap placed=%d" % [p.vox.size() - n0])
	assert(p.vox.size() == n0 + 1)
	# aim at a neighbour's house and shoot
	var t: Dictionary = plots[next_target]
	var tb: int = t.vox.size()
	_fire_pressed()
	assert(aiming and aim_dots.visible)
	_fire_pressed()
	await get_tree().create_timer(4.0).timeout
	print("AUTOTEST hit %s: blocks %d -> %d" % [t.m.name, tb, t.vox.size()])
	# aim at bare grass in the countryside: a crater, which later fills in
	_fire_pressed()
	_set_aim(Vector3(-30, 0, 80) if Vector3(-30, 0, 80).distance_to(_muzzle()) < MAX_RANGE else _muzzle() + Vector3(0, -1.4, 20))
	_fire_pressed()
	await get_tree().create_timer(4.0).timeout
	print("AUTOTEST plots=%d craters=%d removed=%d" % [plots.size(), craters.size(), removed_total])
	get_tree().quit(0 if removed_total > 0 and t.vox.size() < tb and craters.size() >= 1 else 1)
