extends Node3D
## Cave World, 3D first look: one floating block island per cave. Everyone gets a 12x12 plot around the
## station; you can stack blocks on yours and lob a cannonball at a neighbour's house. The sky follows
## Singapore time. Nothing is saved: this is to feel the idea out.

const PLOT := 12          # blocks per side
const MAX_H := 12         # build height limit
const PITCH := 16.0       # plot + road
const HALF := 26.0        # island half size
const TRACK := 24.0       # train loop half size
const GRAV := 18.0
const COLORS := {"orange": "#ff6b3d", "red": "#e5484d", "pink": "#e0458b", "violet": "#7a5cff", "indigo": "#4f5bd5",
	"blue": "#2a8fd6", "cyan": "#0e9fb5", "teal": "#0fa37f", "green": "#5f8a1e", "amber": "#c2701b", "gold": "#b8900a", "brown": "#8a5a3c"}
const DEMO := [{"id": "me", "name": "You", "color": "orange", "sh": 9, "sm": 0, "h": 18, "m": 0},
	{"id": "a", "name": "Sukee", "color": "violet", "sh": 9, "sm": 0, "h": 17, "m": 30},
	{"id": "b", "name": "Shunyi", "color": "teal", "sh": 9, "sm": 0, "h": 18, "m": 0},
	{"id": "c", "name": "Winnie", "color": "pink", "sh": 9, "sm": 0, "h": 16, "m": 30},
	{"id": "d", "name": "Lily", "color": "gold", "sh": 9, "sm": 0, "h": 14, "m": 0}]
# ring cells around the station, so the first friends sit closest to you
const CELLS := [Vector2i(0, 1), Vector2i(1, 1), Vector2i(-1, 1), Vector2i(1, 0), Vector2i(-1, 0), Vector2i(1, -1), Vector2i(-1, -1), Vector2i(0, -1)]
const MATS := ["wood", "stone", "glass", "roof"]

var mats := {}            # name -> material
var cube: BoxMesh
var plots: Array = []     # {m, origin: Vector3, vox: Dictionary(Vector3i -> mat), mm: {mat: MultiMeshInstance3D}, mon: Node3D, label}
var mine := -1
var my_id := "me"
var tool := "wood"
var sfx: Sfx
var sun: DirectionalLight3D
var env: Environment
var sky_mat: ProceduralSkyMaterial
var hour_override := -1.0
var time_label: Label
var hint_label: Label
var tool_btns := {}

# camera
var pivot: Node3D
var cam: Camera3D
var yaw := 35.0
var pitch := 48.0
var dist := 72.0
var target := Vector3.ZERO
var trauma := 0.0
var follow: Node3D = null
var touches := {}
var pinch_d := 0.0
var press_at := Vector2.ZERO
var press_t := 0
var dragging := false

# train and cannon
var train: Array = []
var train_t := 0.0
var track_curve: Curve3D
var ball: Node3D = null
var ball_v := Vector3.ZERO
var ball_target := -1
var next_target := 0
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
		_build_plots(DEMO, "me")


# ---------- data ----------

func _load_cave() -> void:
	var tok = JavaScriptBridge.eval("localStorage.getItem('clockout.token')||''")
	if tok == null or str(tok) == "":
		_build_plots(DEMO, "me")
		return
	var req := HTTPRequest.new()
	add_child(req)
	req.request_completed.connect(func(_r: int, code: int, _h: PackedStringArray, body: PackedByteArray) -> void:
		var d = JSON.parse_string(body.get_string_from_utf8()) if code == 200 else null
		if d is Dictionary and d.get("cave") is Dictionary and d.cave.get("members") is Array:
			_build_plots(d.cave.members, str(d.me.id))
		else:
			_build_plots(DEMO, "me")
		req.queue_free())
	var origin := str(JavaScriptBridge.eval("location.origin"))
	if req.request(origin + "/api/state", ["Authorization: Bearer " + str(tok)]) != OK:
		_build_plots(DEMO, "me")


func _build_plots(members: Array, me_id: String) -> void:
	my_id = me_id
	var order: Array = members.duplicate()
	order.sort_custom(func(a, b) -> bool: return str(a.id) == me_id and str(b.id) != me_id) # you sit at the front
	for i in mini(order.size(), CELLS.size()):
		var m: Dictionary = order[i]
		var c: Vector2i = CELLS[i]
		var origin := Vector3(c.x * PITCH - PLOT / 2.0, 0, c.y * PITCH - PLOT / 2.0)
		var p := {"m": m, "origin": origin, "vox": {}, "mm": {}}
		plots.append(p)
		if str(m.id) == me_id:
			mine = i
		_make_plot_ground(p)
		_starter_house(p, hash(str(m.name)))
		_rebuild(p)
		_make_monster(p)
	next_target = 1 if mine == 0 else 0
	_intro()
	if autotest:
		_run_autotest()


# ---------- materials and scene ----------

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
		"grass": _mat("#79c66a"), "dirt": _mat("#7a4f2a"), "rock": _mat("#5e4632"), "plot": _mat("#8fd27c"), "pave": _mat("#cfc8b8"),
		"tie": _mat("#6b4a2b"), "rail": _mat("#9aa3ad", 0.4), "mrt": _mat("#009645", 0.5), "white": _mat("#ffffff"), "dark": _mat("#22252b")}


func _box(size: Vector3, pos: Vector3, mat: String, parent: Node = self) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var b := BoxMesh.new()
	b.size = size
	mi.mesh = b
	mi.material_override = mats[mat]
	mi.position = pos
	parent.add_child(mi)
	return mi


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
	sun.directional_shadow_max_distance = 110.0
	add_child(sun)


func _make_island() -> void:
	_box(Vector3(HALF * 2, 1, HALF * 2), Vector3(0, -0.5, 0), "grass")
	_box(Vector3(HALF * 2 - 0.4, 3, HALF * 2 - 0.4), Vector3(0, -2.5, 0), "dirt")
	var rock := MeshInstance3D.new() # the floating island's underside
	var cyl := CylinderMesh.new()
	cyl.top_radius = HALF * 1.32
	cyl.bottom_radius = 3.0
	cyl.height = 20.0
	cyl.radial_segments = 8
	cyl.rings = 2
	rock.mesh = cyl
	rock.material_override = mats.rock
	rock.position = Vector3(0, -14, 0)
	rock.rotation.y = PI / 8
	add_child(rock)
	var ground := StaticBody3D.new() # debris lands on the grass
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = Vector3(HALF * 2, 1, HALF * 2)
	cs.shape = bs
	ground.add_child(cs)
	ground.position = Vector3(0, -0.5, 0)
	add_child(ground)
	# the station in the middle
	_box(Vector3(PLOT, 0.2, PLOT), Vector3(0, 0.1, 0), "pave")
	_box(Vector3(8, 1, 3), Vector3(0, 0.5, 0), "stone")
	for x in [-3.5, 3.5]:
		for z in [-1, 1]:
			_box(Vector3(0.4, 3, 0.4), Vector3(x, 2.5, z), "white")
	_box(Vector3(9, 0.5, 4), Vector3(0, 4.2, 0), "roof")
	var board := _label3d("CAVE STATION", 90, Color.WHITE)
	board.position = Vector3(0, 6, 0)
	add_child(board)
	# clouds drifting below and around
	var rng := RandomNumberGenerator.new()
	rng.seed = 7
	for i in 9:
		var c := MeshInstance3D.new()
		var s := SphereMesh.new()
		s.radius = rng.randf_range(3, 6)
		s.height = s.radius * 1.1
		c.mesh = s
		var cm := StandardMaterial3D.new()
		cm.albedo_color = Color(1, 1, 1, 0.92)
		cm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		cm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		c.material_override = cm
		var a := rng.randf() * TAU
		c.position = Vector3(cos(a), 0, sin(a)) * rng.randf_range(44, 70) + Vector3(0, rng.randf_range(-22, 10), 0)
		c.scale = Vector3(1.8, 0.6, 1.2)
		c.set_meta("spin", rng.randf_range(0.01, 0.025))
		c.add_to_group("cloud")
		add_child(c)


func _label3d(text: String, size: int, col: Color) -> Label3D:
	var l := Label3D.new()
	l.text = text
	l.font = load("res://fonts/BarlowSemiCondensed-ExtraBold.ttf")
	l.font_size = size
	l.outline_size = 18
	l.outline_modulate = Color("#2b1d10")
	l.modulate = col
	l.pixel_size = 0.012
	l.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	l.no_depth_test = false
	return l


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
		var f := _box(sz, c + off, "white")
		f.material_override = fm
	var flag := _box(Vector3(0.15, 2.4, 0.15), o + Vector3(0.3, 1.2, PLOT - 0.3), "white")
	var cloth := _box(Vector3(1.1, 0.7, 0.08), Vector3(0.6, 0.85, 0), "white", flag)
	cloth.material_override = fm
	var mine_too := str(p.m.id) == my_id
	var l := _label3d(str(p.m.name).to_upper() + ("  (YOU)" if mine_too else ""), 72, col.lightened(0.35))
	l.position = c + Vector3(0, 9.5, 0)
	add_child(l)
	p.label = l


## A small starter house so each plot reads as someone's home: walls, corner posts, a window, a door, a roof.
func _starter_house(p: Dictionary, seed_v: int) -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = seed_v
	var w := rng.randi_range(5, 7)
	var d := rng.randi_range(5, 6)
	var hgt := rng.randi_range(3, 4)
	var x0 := (PLOT - w) / 2
	var z0 := 2
	for y in hgt:
		for x in w:
			for z in d:
				var edge_x := x == 0 or x == w - 1
				var edge_z := z == 0 or z == d - 1
				if not (edge_x or edge_z):
					continue
				var mat := "stone" if (edge_x and edge_z) or y == 0 else "wood"
				if z == d - 1 and x == w / 2 and y < 2:
					continue # the door
				if y == 1 and edge_z and x != w / 2 and not edge_x and (x == 1 or x == w - 2):
					mat = "glass"
				p.vox[Vector3i(x0 + x, y, z0 + z)] = mat
	for layer in 3: # stepped roof, no overhang so the walls show
		for x in range(layer, w - layer):
			for z in range(layer, d - layer):
				if layer < 2 and x > layer and x < w - 1 - layer and z > layer and z < d - 1 - layer:
					continue
				var cell := Vector3i(x0 + x, hgt + layer, z0 + z)
				if cell.x >= 0 and cell.x < PLOT and cell.z >= 0 and cell.z < PLOT:
					p.vox[cell] = "roof"
	p.cannon = Vector3i(2, 0, PLOT - 2)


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


func _place_monster(p: Dictionary) -> void:
	var work := _is_working(p.m)
	p.working = work
	p.desk.visible = work
	p.desk.position = p.origin + Vector3(PLOT - 2.5, 0.35, PLOT - 2.6)
	p.mon.position = p.origin + (Vector3(PLOT - 2.5, 0, PLOT - 1.6) if work else Vector3(PLOT / 2.0, 0, PLOT - 2.4))
	p.mon.rotation.y = PI if work else 0.0


# ---------- train ----------

func _make_track() -> void:
	track_curve = Curve3D.new()
	var r := 4.0
	var pts: Array = []
	for corner in [Vector2(1, 1), Vector2(-1, 1), Vector2(-1, -1), Vector2(1, -1)]:
		var c := Vector2(corner.x * (TRACK - r), corner.y * (TRACK - r))
		var a0 := atan2(corner.y, corner.x) - PI / 4
		for i in 7:
			var a := a0 + i * (PI / 2) / 6
			pts.append(Vector3(c.x + cos(a) * r, 0.25, c.y + sin(a) * r))
	for pt in pts:
		track_curve.add_point(pt)
	track_curve.add_point(pts[0])
	track_curve.bake_interval = 0.5
	var total := track_curve.get_baked_length()
	var ties := MultiMesh.new()
	ties.transform_format = MultiMesh.TRANSFORM_3D
	var tm := BoxMesh.new()
	tm.size = Vector3(1.6, 0.12, 0.35)
	ties.mesh = tm
	var n := int(total / 0.9)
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
	var a := MultiMeshInstance3D.new()
	a.multimesh = ties
	a.material_override = mats.tie
	add_child(a)
	var b := MultiMeshInstance3D.new()
	b.multimesh = rails
	b.material_override = mats.rail
	add_child(b)
	for i in 3:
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
	cam.far = 400
	pivot.add_child(cam)
	cam.current = true


func _intro() -> void:
	if mine < 0:
		return
	var tw := create_tween().set_parallel().set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_IN_OUT)
	tw.tween_property(self, "target", _plot_center(mine), 2.4)
	tw.tween_property(self, "dist", 30.0, 2.4)
	tw.tween_property(self, "pitch", 38.0, 2.4)
	tw.tween_property(self, "yaw", 20.0, 2.4)


func _plot_center(i: int) -> Vector3:
	return plots[i].origin + Vector3(PLOT / 2.0, 1.5, PLOT / 2.0)


func _update_camera(delta: float) -> void:
	if follow and is_instance_valid(follow):
		target = target.lerp(follow.global_position, 1.0 - exp(-6.0 * delta))
	pivot.position = target
	pivot.rotation_degrees = Vector3(-pitch, yaw, 0)
	cam.position = Vector3(0, 0, dist)
	trauma = maxf(0.0, trauma - delta * 1.6)
	var s := trauma * trauma
	cam.h_offset = (randf() * 2 - 1) * s * 0.8
	cam.v_offset = (randf() * 2 - 1) * s * 0.8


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
				dist = clampf(dist * pinch_d / maxf(d2, 1.0), 12.0, 95.0)
			pinch_d = d2
			dragging = true
		return
	if e is InputEventMouseButton:
		if e.button_index == MOUSE_BUTTON_WHEEL_UP and e.pressed:
			dist = clampf(dist * 0.9, 12.0, 95.0)
		elif e.button_index == MOUSE_BUTTON_WHEEL_DOWN and e.pressed:
			dist = clampf(dist * 1.1, 12.0, 95.0)
		elif e.button_index == MOUSE_BUTTON_LEFT:
			if e.pressed:
				press_at = e.position
				press_t = Time.get_ticks_msec()
				dragging = false
			elif not dragging and touches.size() < 2 and Time.get_ticks_msec() - press_t < 450:
				_tap(e.position)
	elif e is InputEventMouseMotion and (e.button_mask & MOUSE_BUTTON_MASK_LEFT) and touches.size() < 2:
		if e.position.distance_to(press_at) > 10:
			dragging = true
		if dragging:
			follow = null
			yaw -= e.relative.x * 0.3
			pitch = clampf(pitch + e.relative.y * 0.25, 15.0, 80.0)


func _pinch_len() -> float:
	if touches.size() < 2:
		return 0.0
	var v: Array = touches.values()
	return (v[0] as Vector2).distance_to(v[1])


# ---------- building ----------

## March along the tap ray through your plot's grid (shortcut: fixed steps, not a voxel DDA; fine for 12x12x12).
func _tap(at: Vector2) -> void:
	if mine < 0 or ball:
		return
	var p: Dictionary = plots[mine]
	var from := cam.project_ray_origin(at)
	var dir := cam.project_ray_normal(at)
	var prev := Vector3i(-99, -99, -99)
	var t := 0.0
	while t < 160.0:
		var w := from + dir * t
		var c := Vector3i(floori(w.x - p.origin.x), floori(w.y), floori(w.z - p.origin.z))
		var inside := c.x >= 0 and c.x < PLOT and c.z >= 0 and c.z < PLOT
		if inside and (p.vox.has(c) or w.y < 0):
			if tool == "remove":
				if p.vox.has(c):
					_remove_block(p, c)
				return
			var put := prev if p.vox.has(c) else Vector3i(c.x, 0, c.z)
			if put.y < 0 or put.y >= MAX_H or put.x < 0 or put.x >= PLOT or put.z < 0 or put.z >= PLOT:
				_hint("That's as high as a plot goes.")
				return
			_place_block(p, put, tool)
			return
		if w.y < 0:
			break
		prev = c
		t += 0.05
	_hint("Tap your own plot to build. Theirs are theirs.")


func _place_block(p: Dictionary, c: Vector3i, mat: String) -> void:
	if p.vox.has(c):
		return
	var pop := MeshInstance3D.new() # pops in, then joins the plot's block mesh
	pop.mesh = cube
	pop.material_override = mats[mat]
	pop.position = _cell_pos(p, c)
	pop.scale = Vector3.ONE * 0.2
	add_child(pop)
	var tw := pop.create_tween()
	tw.tween_property(pop, "scale", Vector3.ONE, 0.18).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_callback(func() -> void:
		p.vox[c] = mat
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

func _fire() -> void:
	if mine < 0 or ball or plots.size() < 2:
		_hint("Nobody next door to aim at yet.")
		return
	ball_target = next_target
	next_target = (next_target + 1) % plots.size()
	if next_target == mine:
		next_target = (next_target + 1) % plots.size()
	var from := _cell_pos(plots[mine], plots[mine].cannon) + Vector3(0, 1.0, 0)
	var to := _aim_point(plots[ball_target])
	var flight := clampf(from.distance_to(to) / 14.0, 1.4, 2.4)
	ball_v = (to - from) / flight + Vector3(0, 0.5 * GRAV * flight, 0)
	ball = MeshInstance3D.new()
	var s := SphereMesh.new()
	s.radius = 0.45
	s.height = 0.9
	(ball as MeshInstance3D).mesh = s
	(ball as MeshInstance3D).material_override = mats.dark
	ball.position = from
	add_child(ball)
	follow = ball
	trauma = 0.35
	sfx.play("fire")
	_puff(from, Color(0.95, 0.93, 0.88), 14, 3.0)
	_hint("Incoming on %s's place!" % str(plots[ball_target].m.name))


func _aim_point(p: Dictionary) -> Vector3:
	var sum := Vector3.ZERO
	var n := 0
	for c in p.vox:
		if p.vox[c] != "roof":
			sum += _cell_pos(p, c)
			n += 1
	return sum / n if n > 0 else p.origin + Vector3(PLOT / 2.0, 1, PLOT / 2.0)


func _update_ball(delta: float) -> void:
	if not ball:
		return
	ball_v.y -= GRAV * delta
	var next := ball.position + ball_v * delta
	var p: Dictionary = plots[ball_target]
	var c := Vector3i(floori(next.x - p.origin.x), floori(next.y), floori(next.z - p.origin.z))
	if p.vox.has(c) or next.y <= 0.3:
		_explode(p, next)
		return
	ball.position = next
	if randf() < 0.6:
		_puff(ball.position, Color(0.85, 0.85, 0.85, 0.8), 1, 0.4)


func _explode(p: Dictionary, at: Vector3) -> void:
	ball.queue_free()
	ball = null
	var removed := 0
	var r := 2.3
	for c in p.vox.keys():
		var wp := _cell_pos(p, c)
		if wp.distance_to(at) <= r:
			var mat: String = p.vox[c]
			p.vox.erase(c)
			var push: Vector3 = (wp - at).normalized() * randf_range(6, 11) + Vector3(0, randf_range(4, 8), 0)
			_debris(wp, mat, push)
			removed += 1
	removed += _settle(p)
	removed_total += removed
	_rebuild(p)
	trauma = 1.0
	sfx.play("boom")
	sfx.play("glass", -6.0)
	_puff(at, Color(0.35, 0.33, 0.32, 0.9), 30, 6.0)
	_flash(at)
	_hint("BOOM! %d blocks off %s's house." % [removed, str(p.m.name)] if removed > 0 else "Missed! Try again.")
	var tw := create_tween()
	tw.tween_interval(1.6)
	tw.tween_callback(func() -> void:
		follow = null)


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


var debris_n := 0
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
	var up := sin(day * PI) # 0 at the horizon, 1 at noon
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
	var title := _text("CAVE WORLD · FIRST LOOK", 30)
	_place(root, title, Control.PRESET_CENTER_TOP, Vector2(-220, 16), Vector2(440, 40))
	var sub := _text("NOTHING IS SAVED YET", 20, Color("#ffd34d"))
	_place(root, sub, Control.PRESET_CENTER_TOP, Vector2(-220, 52), Vector2(440, 30))
	time_label = _text("", 22)
	time_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	_place(root, time_label, Control.PRESET_TOP_RIGHT, Vector2(-318, 30), Vector2(300, 34))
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
	var fire := _btn("FIRE", Color("#e5383b"), 34)
	fire.custom_minimum_size = Vector2(150, 118)
	fire.add_theme_color_override("font_color", Color.WHITE)
	fire.pressed.connect(_fire)
	bar.add_child(fire)
	_pick_tool("wood")


func _pick_tool(k: String) -> void:
	tool = k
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
	train_t += delta * 5.0
	for i in train.size():
		(train[i] as Node3D).transform = _track_xf(train_t - i * 2.8)
	var now := Time.get_ticks_msec() * 0.001
	for p in plots:
		var m: Node3D = p.mon
		var base: Vector3 = p.origin + (Vector3(PLOT - 2.5, 0, PLOT - 1.6) if p.working else Vector3(PLOT / 2.0, 0, PLOT - 2.4))
		if p.working: # typing: a quick little jiggle
			m.position.y = absf(sin(now * 14.0 + base.x)) * 0.06
			m.scale = Vector3(1.0 + sin(now * 14.0) * 0.03, 1.0, 1.0)
		else: # off work: happy bouncing by the door
			m.scale = Vector3.ONE
			m.position.y = absf(sin(now * 3.0 + base.x)) * 0.35
	for c in get_tree().get_nodes_in_group("cloud"):
		var p3: Vector3 = (c as Node3D).position
		(c as Node3D).position = p3.rotated(Vector3.UP, c.get_meta("spin") * delta)


# ---------- autotest (godot --headless --path . -- --autotest) ----------

func _run_autotest() -> void:
	var p: Dictionary = plots[mine]
	var before: int = p.vox.size()
	p.vox[Vector3i(1, 0, 1)] = "stone"
	p.vox[Vector3i(1, 1, 1)] = "wood"
	assert(p.vox.size() == before + 2)
	await get_tree().create_timer(2.6).timeout # let the intro camera land on your plot
	var spot := _cell_pos(p, Vector3i(9, 0, 9)) - Vector3(0, 0.5, 0)
	var n0: int = p.vox.size()
	_tap(cam.unproject_position(spot))
	await get_tree().create_timer(0.4).timeout
	print("AUTOTEST tap placed=%d at_ground=%s" % [p.vox.size() - n0, p.vox.has(Vector3i(9, 0, 9))])
	assert(p.vox.size() == n0 + 1)
	var t: Dictionary = plots[next_target]
	var tb: int = t.vox.size()
	_fire()
	await get_tree().create_timer(3.5).timeout
	print("AUTOTEST plots=%d my_blocks=%d target=%s blocks %d -> %d removed=%d" % [plots.size(), p.vox.size(), t.m.name, tb, t.vox.size(), removed_total])
	get_tree().quit(0 if removed_total > 0 and t.vox.size() < tb else 1)
