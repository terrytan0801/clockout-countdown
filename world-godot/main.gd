extends Node3D
## Cave World, 3D first look: one floating island per cave. A city in the middle you can blow apart (offices, mall,
## hospital, school, park, hawker centre, cars on the streets), everyone's plot scattered through the suburbs, and the
## farm and harbour out in the countryside. Village buildings the cave hasn't built yet show as blueprints.
## Build with blocks, slabs, stairs and furniture; aim the cannon by hand (turn, raise, hold to charge, mind the
## wind), like an artillery game. Four looks to pick from. The sky follows Singapore time. Nothing is saved yet.

const PLOT := 16          # blocks per side of a home plot
const MAX_H := 16         # build height limit
const R := 150.0          # island radius
const CITY := 48          # city grid half size (cells)
const TRACK := 58.0       # train loop radius
const RING := 44.0        # city ring road radius
const GRAV := 18.0
const DT := 1.0 / 60.0   # shells move in fixed steps so the server can fly the same shot (WORLD in handler.mjs)
const MAX_STEPS := 720
const REFILL := 60.0      # seconds for a crater to fill back in (first look: short, so you can watch it)
const COLORS := {"orange": "#ff6b3d", "red": "#e5484d", "pink": "#e0458b", "violet": "#7a5cff", "indigo": "#4f5bd5",
	"blue": "#2a8fd6", "cyan": "#0e9fb5", "teal": "#0fa37f", "green": "#5f8a1e", "amber": "#c2701b", "gold": "#b8900a", "brown": "#8a5a3c"}
const DEMO := [{"id": "me", "name": "You", "color": "orange", "sh": 9, "sm": 0, "h": 18, "m": 0},
	{"id": "a", "name": "Sukee", "color": "violet", "sh": 9, "sm": 0, "h": 17, "m": 30},
	{"id": "b", "name": "Shunyi", "color": "teal", "sh": 9, "sm": 0, "h": 18, "m": 0},
	{"id": "c", "name": "Winnie", "color": "pink", "sh": 9, "sm": 0, "h": 16, "m": 30},
	{"id": "d", "name": "Lily", "color": "gold", "sh": 9, "sm": 0, "h": 14, "m": 0},
	{"id": "e", "name": "Qitai", "color": "blue", "sh": 9, "sm": 0, "h": 18, "m": 30}]
# plots scattered through the suburbs: [angle in degrees, distance from the middle]; the farm (east) and lake (west) stay clear
const SLOTS := [[95, 80], [68, 96], [122, 94], [285, 82], [148, 82], [312, 97], [232, 84], [257, 100], [202, 96], [42, 86]]
const FARM_AT := Vector3(104, 0, 8)
const LAKE_AT := Vector3(-116, 0, 14)
const FARM_GD := preload("res://farm.gd") # v1.12: the farm's plots (farm.gd)
const TOUR_GD := preload("res://tour.gd") # v1.13: the first-time tour (tour.gd)
const ARMS_GD := preload("res://weapons.gd") # v1.14: the cannon's weapons, and what comes down (weapons.gd)
const SHOTS_PER_DAY := 10
const HOLD := 0.28        # a press longer than this is a hold (breaks blocks), shorter is a tap (places one)
const BREAK := 0.36       # seconds of holding to break one block
const STYLES := ["TOON", "PIXEL", "CLAY", "TOY"]
const BUILD_MATS := [["wood", "WOOD"], ["stone", "STONE"], ["brick", "BRICK"], ["glass", "GLASS"], ["white", "WHITE"],
	["dark", "DARK"], ["roof", "RED"], ["leaf", "LEAF"], ["gold", "GOLD"]]
const SHAPES := ["cube", "slab", "stairs", "fence", "pillar"] # these take the chosen material; furniture has its own colours
const PIECES := [["cube", "BLOCK"], ["slab", "SLAB"], ["stairs", "STAIRS"], ["fence", "FENCE"], ["pillar", "PILLAR"],
	["window", "WINDOW"], ["door", "DOOR"], ["table", "TABLE"], ["chair", "CHAIR"], ["bed", "BED"], ["lamp", "LAMP"],
	["plant", "PLANT"], ["shelf", "SHELF"]]

var mats := {}
var all_mats: Array = []  # [material, base colour, texture kind] so a look can restyle everything
var outline_mat: StandardMaterial3D
var meshes := {}          # piece -> Mesh, plus cached textures
var style := "TOON"
var plots: Array = []     # home plots: {m, origin, size, vox, mm, mon, desk, label, cannon, working}
var city := {}            # the city grid, same shape as a plot
var mine := -1
var my_id := "me"
var built := {}           # village building -> opening time (ms); missing = not built yet
var piece := "cube"
var bmat := "wood"
var rot := 0
var removing := false
var sfx: Sfx
var sun: DirectionalLight3D
var env: Environment
var sky_mat: ProceduralSkyMaterial
var hour_override := -1.0

# HUD
var time_label: Label
var online_label: Label
var hint_label: Label
var build_bar: HBoxContainer
var aim_bar: HBoxContainer
var piece_btn: Button
var mat_btn: Button
var rot_btn: Button
var remove_btn: Button
var view_btn: Button
var style_btn: Button
var fire_btn: Button      # v1.13: the tour points at these three
var back_btn: Button
var help_btn: Button
var angle_label: Label
var wind_label: Label
var power_bar: ProgressBar
var power_mark: ColorRect
var picker: PanelContainer

# camera
var pivot: Node3D
var cam: Camera3D
var yaw := 30.0
var pitch := 55.0
var dist := 230.0
var target := Vector3.ZERO
var trauma := 0.0
var follow: Node3D = null
var cam_t := 0.0          # v1.14: since the camera last changed what it looks at; it eases in
var cam_tw: Tween         # its move in progress: a new one takes over, so two never pull it apart
var touches := {}
var pinch_d := 0.0
var press_at := Vector2.ZERO
var press_t := 0
var dragging := false
var holding := false      # finger or mouse down and still: a long press breaks the block under it, then the next
var hold_t := 0.0
var hold_brk := 0.0
var hold_hit := {}
var hold_broke := false
var crack: MeshInstance3D
var crack_mat: StandardMaterial3D
var hold_ring: HoldRing
var shot_pending := false
var overview := false

# cannon, shells, craters, cars, train
var aiming := false
var away := false         # v1.14: the camera is off watching a shot; then it comes back behind the cannon
var back_in := 0.0        # seconds left to look at what the shot did
var cannon: Node3D
var barrel: Node3D
var c_yaw := 0.0          # radians
var c_elev := 45.0        # degrees
var wind := Vector3.ZERO
var charging := false
var charge_t := 0.0
var power := 0.0
var last_power := 0.6
var guide: MultiMeshInstance3D
var shot := {}            # the aim of the shell in the air: {yaw, elev, power, weapon}
var server_wind := Vector3.ZERO
var shots_left := -1
var online: Array = []
var craters: Array = []
var crater_mesh: Mesh
var debris_n := 0
var debris_box := BoxShape3D.new()
var cars: Array = []      # {node, kind: "ring"|"street", s, speed, lane, axis}
var train: Array = []
var train_t := 0.0
var track_curve: Curve3D
var api_tok := ""        # set when the world came from the real cave: then plots save and refresh
var world_rv := ""
var ticks := 0
var fetching := false
var saving := false
var save_timer: Timer
var nature := {}          # the countryside trees: a grid over the whole island, so shells knock them down
var npcs: Array = []      # townsfolk: {pos, route, loop, i, dir, speed, size, face, t, state, vel, spin, rot, timer, panic, home_face}
var npc_mm := {}          # part -> MultiMesh (all townsfolk are six MultiMeshes, so a dozen draw calls in all)
var autotest := false
var removed_total := 0
var last_hurt := ""       # whose never-saved house the last shell hit locally ("" if none)
var sky_min := -1         # the Singapore minute the sky was last set for
var fps_wait := 4.0       # frame-rate watch (v1.10): seconds to wait, then frames, late frames and time in this window
var fps_n := 0
var fps_slow := 0
var fps_t := 0.0
var fps_stage := 0        # v1.13: 0 as built, 1 capped at 30 fps, 2 no sun shadows, 3 lighter edge smoothing, 4 none
var warm: Array = []      # v1.13: views still to draw once behind the loading screen, [target, dist, pitch, yaw, lit by a blast?, shadows?]
var warm_box: Node3D      # v1.14: what has to be in those views: a blast's light first, then what a shot brings
var hud: Control          # the HUD root, for the parts other scripts add
var fishing               # fishing.gd (v1.11): fishing, the Bag, coins and Mr. Fishfish
var farm                  # farm.gd (v1.12): the farm's six plots and Mr. Veggie
var tour                  # tour.gd (v1.13): the first-time tour
var arms                  # weapons.gd (v1.14): the weapons, shells in the air and falling buildings


func _ready() -> void:
	autotest = "--autotest" in OS.get_cmdline_user_args()
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--hour="):
			hour_override = float(a.substr(7))
	if OS.has_feature("web"):
		var h = JavaScriptBridge.eval("new URLSearchParams(location.search).get('hour')")
		if h != null and str(h) != "":
			hour_override = float(str(h))
		var s = JavaScriptBridge.eval("localStorage.getItem('world.style')||''")
		if s != null and str(s) in STYLES:
			style = str(s)
		# v1.9: phones draw the 3D at 1.5 pixels per CSS pixel instead of 3 (a quarter of the work); the HUD stays sharp
		get_viewport().scaling_3d_scale = clampf(1.5 / maxf(float(str(JavaScriptBridge.eval("window.devicePixelRatio||1"))), 1.0), 0.5, 1.0)
		get_viewport().msaa_3d = Viewport.MSAA_4X # v1.13: smooth edges and unbroken outlines (_watch_fps steps it down if a phone can't keep up)
	sfx = Sfx.new()
	add_child(sfx)
	_make_env()
	_make_mats()
	_make_meshes()
	_make_island()
	_make_track()
	_make_camera()
	_make_hud()
	fishing = preload("res://fishing.gd").new()
	fishing.w = self
	add_child(fishing)
	farm = FARM_GD.new()
	farm.w = self
	add_child(farm)
	tour = TOUR_GD.new()
	tour.w = self
	add_child(tour)
	arms = ARMS_GD.new()
	arms.w = self
	add_child(arms)
	_apply_style(style)
	_update_sky()
	var t := Timer.new()
	t.wait_time = 1.0
	t.autostart = true
	t.timeout.connect(_tick)
	add_child(t)
	save_timer = Timer.new()
	save_timer.one_shot = true
	save_timer.timeout.connect(_save_plot)
	add_child(save_timer)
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
	api_tok = str(tok)
	# v1.9: the app that opened us already has the cave, so skip asking /api/state again, and fetch the plots while building
	var boot = JSON.parse_string(str(JavaScriptBridge.eval("(()=>{try{return JSON.stringify(parent!==window&&parent.caveWorldBoot||null)}catch(e){return 'null'}})()")))
	if boot is Dictionary and boot.get("members") is Array and boot.get("me") != null:
		fishing.read_state(boot)
		_fetch_world() # answered after the build below, which runs in this same frame
		_build_world(boot.members, str(boot.me), boot.built if boot.get("built") is Dictionary else {})
		return
	var req := HTTPRequest.new()
	add_child(req)
	req.request_completed.connect(func(_r: int, code: int, _h: PackedStringArray, body: PackedByteArray) -> void:
		var d = JSON.parse_string(body.get_string_from_utf8()) if code == 200 else null
		if d is Dictionary and d.get("cave") is Dictionary and d.cave.get("members") is Array:
			fishing.read_state({"coins": d.me.get("coins"), "bag": d.me.get("bag"), "bagMax": d.get("bagMax"), "fishfish": d.get("fishfish"), "veggie": d.get("veggie")})
			_build_world(d.cave.members, str(d.me.id), d.cave.get("built", {}) if d.cave.get("built") is Dictionary else {})
			_fetch_world()
		else:
			api_tok = ""
			_build_world(DEMO, "me", {})
		req.queue_free())
	var origin := str(JavaScriptBridge.eval("location.origin"))
	if req.request(origin + "/api/state", ["Authorization: Bearer " + str(tok)]) != OK:
		_build_world(DEMO, "me", {})


func _api(method: int, path: String, body: Variant, done: Callable) -> void:
	var req := HTTPRequest.new()
	add_child(req)
	req.request_completed.connect(func(_r: int, code: int, _h: PackedStringArray, raw: PackedByteArray) -> void:
		req.queue_free()
		done.call(code, JSON.parse_string(raw.get_string_from_utf8()) if raw.size() > 0 else null))
	var origin := str(JavaScriptBridge.eval("location.origin"))
	var hdr := ["Authorization: Bearer " + api_tok, "Content-Type: application/json"]
	if req.request(origin + "/api/" + path, hdr, method, JSON.stringify(body) if body != null else "") != OK:
		req.queue_free()
		done.call(0, null)


## Everyone's saved plots (v1.5). Asked again every few seconds; "same" means nothing changed.
func _fetch_world() -> void:
	if api_tok == "" or fetching:
		return
	fetching = true
	_api(HTTPClient.METHOD_GET, "world" + ("?rv=" + world_rv if world_rv != "" else ""), null, func(code: int, d: Variant) -> void:
		fetching = false
		if code != 200 or not (d is Dictionary):
			return
		_read_extra(d)
		if d.get("same", false):
			return
		var first := world_rv == ""
		world_rv = str(d.get("rv", ""))
		if first and mine >= 0 and not d.get("plots", []).any(func(w) -> bool: return str(w.pid) == my_id):
			_queue_save() # my starter house goes to the server, so cave-mates' shells can hit it too
		var have := {}
		for w in d.get("plots", []):
			have[str(w.pid)] = true
		for i in plots.size(): # houses the server doesn't have yet (never opened Cave World): back to the starter house
			var q: Dictionary = plots[i]
			q.saved = have.has(str(q.m.id))
			if not q.saved and i != mine and q.vox != q.start:
				q.vox = q.start.duplicate()
				_rebuild(q)
		for w in d.get("plots", []):
			for i in plots.size():
				var p: Dictionary = plots[i]
				if str(p.m.id) != str(w.pid) or (i == mine and (save_timer.time_left > 0 or saving)):
					continue # never undo my own unsaved building
				var v := {}
				for c in w.cells:
					v[Vector3i(int(c[0]), int(c[1]), int(c[2]))] = str(c[3])
				if i == mine:
					v.erase(p.cannon)
				if v != p.vox: # v1.10: every answer brings every plot; only rebuild the ones that changed
					p.vox.clear()
					p.vox.merge(v)
					_rebuild(p))


## The server flies the same shot (up to the steps ours burst on, e.g. on a tree) and saves what it broke.
func _send_shot(steps: Array) -> void:
	if api_tok == "" or shot.is_empty():
		return
	var s := shot.duplicate()
	s.steps = steps
	shot = {}
	shot_pending = true
	var aimed_at := last_hurt
	_api(HTTPClient.METHOD_POST, "world/shoot", s, func(code: int, d: Variant) -> void:
		shot_pending = false
		if code != 200 or not (d is Dictionary):
			return
		_read_extra(d)
		if d.get("hits", []).is_empty() and aimed_at != "" and not d.get("limited", false):
			_hint("%s hasn't opened Cave World yet, so their house pops back." % aimed_at)
		if d.get("limited", false):
			_hint("That's %d house hits today. The city and trees still break." % SHOTS_PER_DAY)
		elif d.get("hits", []).size() > 0:
			var h: Dictionary = d.hits[0]
			_hint("%s %d blocks off %s's house. Saved." % ["TIMBER!" if arms.tally.fell >= 8 else "BOOM!", int(h.blocks), str(h.name)])
		world_rv = "" # fetch everyone's plots as the server now has them
		_fetch_world())


func _read_extra(d: Dictionary) -> void:
	if d.get("wind") is Dictionary:
		server_wind = Vector3(float(d.wind.get("x", 0)), 0, float(d.wind.get("z", 0)))
		if aiming and not away and not charging and wind != server_wind:
			wind = server_wind
			_update_wind_label()
	if d.has("shotsLeft"):
		shots_left = int(d.shotsLeft)
	if d.get("online") is Array and d.online != online:
		online = d.online
		_show_online()


func _show_online() -> void:
	var n := 0
	for p in plots:
		var on: bool = str(p.m.id) in online
		p.dot.visible = on
		if on:
			n += 1
	online_label.text = "%d ONLINE" % n if n > 0 else ""


func _queue_save() -> void:
	if api_tok != "":
		save_timer.start(1.2) # a burst of taps saves once


func _save_plot() -> void:
	var cells: Array = []
	var v: Dictionary = plots[mine].vox
	for c in v:
		cells.append([c.x, c.y, c.z, v[c]])
	saving = true
	_api(HTTPClient.METHOD_POST, "world/plot", {"cells": cells}, func(code: int, d: Variant) -> void:
		saving = false
		if code != 200:
			_hint(str(d.get("error", "Couldn't save. Will try again.")) if d is Dictionary else "Couldn't save. Will try again.")
			save_timer.start(5.0))


func _build_world(members: Array, me_id: String, b: Dictionary) -> void:
	my_id = me_id
	built = b
	_make_city()
	_make_farm()
	_make_harbor()
	for i in mini(members.size(), SLOTS.size()): # join order, the same for everyone (the server flies shells on this layout)
		var m: Dictionary = members[i]
		var a := deg_to_rad(float(SLOTS[i][0]))
		var c := Vector3(cos(a), 0, sin(a)) * float(SLOTS[i][1])
		var p := {"m": m, "origin": Vector3(roundf(c.x - PLOT / 2.0), 0, roundf(c.z - PLOT / 2.0)), "size": PLOT, "vox": {}, "mm": {}}
		plots.append(p)
		if str(m.id) == me_id:
			mine = i
		_make_plot_ground(p)
		_house(p, hash(str(m.name)))
		p.start = p.vox.duplicate()
		p.saved = api_tok == "" # demo world: every house is "real"
		_rebuild(p)
		_make_monster(p)
		_path_to_city(p)
	_make_trees()
	_make_npcs()
	if mine >= 0:
		_make_cannon()
	fishing.setup()
	farm.setup()
	if autotest:
		_intro()
		_run_autotest()
	else:
		_warm_up()


## v1.13: before the loading screen lifts, draw the island once from the places you'll go (the city all round, the
## farm, the Lake, your plot) with everything a shot brings in the middle. The browser compiles each kind of surface the
## first time it's drawn close up, which took up to a fifth of a second each time: now that happens while you wait.
## v1.14: every view again in the light of a blast, and two without the sun's shadows (_watch_fps drops them on a slow phone):
## the same surface under other lights is compiled separately.
func _warm_up() -> void:
	var home := _plot_center(mine) if mine >= 0 else Vector3.ZERO
	var views := [[Vector3.ZERO, 70.0, 35.0, 0.0], [home, 36.0, 40.0, 0.0], [Vector3.ZERO, 70.0, 35.0, 90.0], [Vector3.ZERO, 70.0, 35.0, 180.0],
		[Vector3.ZERO, 70.0, 35.0, 270.0], [FARM_AT, 40.0, 40.0, 0.0], [LAKE_AT, 40.0, 35.0, 0.0]]
	for i in views.size():
		for shadows in ([true, false] if i < 2 else [true]):
			for lit in [false, true]:
				warm.append(views[i] + [lit, shadows])
	warm.append([target, dist, pitch, yaw, false, true])
	warm_box = Node3D.new()
	add_child(warm_box)
	var lamp := OmniLight3D.new()
	lamp.omni_range = 70.0
	warm_box.add_child(lamp)
	arms.warm_up(Vector3(0, 7, 0), warm_box)


func _warm_step() -> void:
	var v: Array = warm.pop_front()
	target = v[0]
	dist = v[1]
	pitch = v[2]
	yaw = v[3]
	var lamp: Node3D = warm_box.get_child(0)
	lamp.position = target + Vector3.UP * 8
	lamp.visible = v[4]
	sun.shadow_enabled = v[5]
	if warm.is_empty():
		warm_box.queue_free()
		if tour.due(): # first time here: the tour shows you round instead of the fly to your plot
			tour.start()
		else:
			_intro()
		if OS.has_feature("web"): # shell.html lifts the loading screen now
			JavaScriptBridge.eval("window.cwWarm=1;window.cwWarmed&&window.cwWarmed()")


func _grids() -> Array: # plots and the city first: the trees' grid covers the whole island
	var g: Array = plots.duplicate()
	if not city.is_empty():
		g.append(city)
	if not nature.is_empty():
		g.append(nature)
	return g


# ---------- materials, looks and piece meshes ----------

func _mat(col: String, kind := "plain", rough := 0.85, alpha := 1.0) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = Color(col)
	m.albedo_color.a = alpha
	m.roughness = rough
	if alpha < 1.0:
		m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	var e := [m, col, kind]
	all_mats.append(e)
	_restyle(e)
	return m


func _make_mats() -> void:
	outline_mat = StandardMaterial3D.new()
	outline_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	outline_mat.cull_mode = BaseMaterial3D.CULL_FRONT
	outline_mat.grow = true
	outline_mat.albedo_color = Color("#2b1d10")
	mats = {"wood": _mat("#c8894a", "wood"), "stone": _mat("#a9b0b8", "stone"), "glass": _mat("#aee3fb", "glass", 0.2, 0.55),
		"roof": _mat("#e5484d", "roof"), "brick": _mat("#c0603f", "brick"), "leaf": _mat("#4fae5a", "leaf"), "grass": _mat("#79c66a", "grass"),
		"dirt": _mat("#7a4f2a", "dirt"), "rock": _mat("#5e4632", "stone"), "plot": _mat("#8fd27c", "grass"), "pave": _mat("#a39d92", "stone"),
		"road": _mat("#55524e"), "path": _mat("#d6b27a", "dirt"), "tie": _mat("#6b4a2b", "wood"), "rail": _mat("#9aa3ad", "plain", 0.4),
		"mrt": _mat("#009645", "plain", 0.5), "white": _mat("#f4f1ea"), "dark": _mat("#2f3238"),
		"water": _mat("#2a86c8", "plain", 0.1, 0.9), "trunk": _mat("#7a4a1f", "wood"), "cinema": _mat("#5b3a8c"),
		"travel": _mat("#0e9fb5"), "gold": _mat("#ffd34d", "plain", 0.4), "crater": _mat("#4a3018", "dirt"),
		"pine": _mat("#2f8a3e", "leaf"), "mouth": _mat("#2a2420"), "stem": _mat("#f4ece0"), "pink": _mat("#ff7eb6"), "yellow": _mat("#ffcf4a", "brick"), "park": _mat("#5fbf5a", "grass"), "mark": _mat("#ffffff")}
	var tones := ["#f4a261", "#8ecae6", "#e76f51", "#a98fe0", "#7fc46f", "#5fa8d3"]
	for i in tones.size():
		mats["o%d" % i] = _mat(tones[i], "brick")
	(mats.mouth as StandardMaterial3D).cull_mode = BaseMaterial3D.CULL_DISABLED
	var glow := _mat("#fff1b8") # lamps: they light up at dusk
	glow.emission_enabled = true
	glow.emission = Color("#ffcf6a")
	mats.glow = glow
	var ghost := StandardMaterial3D.new() # blueprint of a village building the cave hasn't built yet
	ghost.albedo_color = Color(0.45, 0.72, 1.0, 0.33)
	ghost.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	ghost.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mats.ghost = ghost


## The four looks. TOON: flat colour, dark outlines. PIXEL: little block textures, Minecraft-like.
## CLAY: soft matte pastels, no outlines. TOY: bright shiny plastic.
func _apply_style(s: String) -> void:
	style = s
	outline_mat.grow_amount = 0.035 if s == "TOON" else 0.02
	for e in all_mats:
		_restyle(e)
	if style_btn:
		style_btn.text = "LOOK: " + s
	env.ambient_light_color = Color("#ffe9d6") if s == "CLAY" else Color("#b8d4f0")


func _restyle(e: Array) -> void:
	var m: StandardMaterial3D = e[0]
	var base := Color(e[1])
	var a := m.albedo_color.a
	var col := base
	m.albedo_texture = null
	m.uv1_triplanar = false
	m.uv1_world_triplanar = false
	m.metallic_specular = 0.5
	m.next_pass = null
	match style:
		"TOON":
			m.roughness = 0.85
			m.next_pass = outline_mat
		"PIXEL":
			m.roughness = 1.0
			m.albedo_texture = _tex(e[2])
			m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_NEAREST
			m.uv1_triplanar = true
			m.uv1_world_triplanar = true
		"CLAY":
			col = Color.from_hsv(base.h, base.s * 0.72, minf(1.0, base.v * 1.06)).lerp(Color("#fff4e6"), 0.12)
			m.roughness = 1.0
			m.metallic_specular = 0.1
		"TOY":
			col = Color.from_hsv(base.h, minf(1.0, base.s * 1.2), minf(1.0, base.v * 1.05))
			m.roughness = 0.22
			m.metallic_specular = 0.9
			m.next_pass = outline_mat
	if m.vertex_color_use_as_albedo:
		col = Color.WHITE
	col.a = a
	m.albedo_color = col


## 16x16 greyscale patterns multiplied over each material's colour in the PIXEL look.
func _tex(kind: String) -> ImageTexture:
	var key := "tex_" + kind
	if meshes.has(key):
		return meshes[key]
	var img := Image.create(16, 16, false, Image.FORMAT_RGBA8)
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(kind)
	for y in 16:
		for x in 16:
			var v := rng.randf_range(0.88, 1.0)
			match kind:
				"wood":
					v = 0.92 + 0.08 * sin(x * 0.9) - (0.22 if y % 4 == 3 else 0.0) - (0.18 if (x + (y / 4) * 7) % 16 == 0 else 0.0)
				"brick", "roof":
					var shift := 8 if (y / 4) % 2 else 0
					v = 0.72 if y % 4 == 3 or (x + shift) % 8 == 0 else rng.randf_range(0.9, 1.0)
				"stone":
					v = rng.randf_range(0.75, 1.0) - (0.2 if (x * 7 + y * 3) % 23 == 0 else 0.0)
				"leaf":
					v = rng.randf_range(0.6, 1.0)
				"grass":
					v = rng.randf_range(0.82, 1.0) + (0.1 if rng.randf() < 0.06 else 0.0)
				"dirt":
					v = rng.randf_range(0.7, 1.0)
				"glass":
					v = 0.75 if x == 0 or y == 0 or x == 15 or y == 15 else (1.0 if x == y + 2 or x == y + 3 else 0.92)
			img.set_pixel(x, y, Color(v, v, v, 1))
	var t := ImageTexture.create_from_image(img)
	meshes[key] = t
	return t


## Each piece fills one cell; parts are boxes [size, offset from the cell centre, material or "" for the chosen one].
func _make_meshes() -> void:
	var parts := {
		"slab": [[Vector3(1, 0.5, 1), Vector3(0, -0.25, 0), ""]],
		"stairs": [[Vector3(1, 0.5, 1), Vector3(0, -0.25, 0), ""], [Vector3(1, 0.5, 0.5), Vector3(0, 0.25, -0.25), ""]],
		"fence": [[Vector3(0.2, 1, 0.2), Vector3.ZERO, ""], [Vector3(1, 0.14, 0.1), Vector3(0, 0.22, 0), ""], [Vector3(1, 0.14, 0.1), Vector3(0, -0.18, 0), ""]],
		"pillar": [[Vector3(0.42, 1, 0.42), Vector3.ZERO, ""]],
		"window": [[Vector3(1, 0.12, 0.16), Vector3(0, 0.44, 0), "white"], [Vector3(1, 0.12, 0.16), Vector3(0, -0.44, 0), "white"],
			[Vector3(0.12, 1, 0.16), Vector3(0.44, 0, 0), "white"], [Vector3(0.12, 1, 0.16), Vector3(-0.44, 0, 0), "white"],
			[Vector3(0.08, 0.8, 0.1), Vector3.ZERO, "white"], [Vector3(0.8, 0.8, 0.06), Vector3.ZERO, "glass"]],
		"door": [[Vector3(0.9, 1, 0.14), Vector3.ZERO, "wood"], [Vector3(0.7, 0.06, 0.16), Vector3(0, 0.2, 0), "trunk"],
			[Vector3(0.1, 0.1, 0.1), Vector3(0.3, -0.05, 0.1), "gold"]],
		"table": [[Vector3(1, 0.1, 1), Vector3(0, 0.05, 0), "wood"], [Vector3(0.1, 0.55, 0.1), Vector3(0.4, -0.27, 0.4), "trunk"],
			[Vector3(0.1, 0.55, 0.1), Vector3(-0.4, -0.27, 0.4), "trunk"], [Vector3(0.1, 0.55, 0.1), Vector3(0.4, -0.27, -0.4), "trunk"],
			[Vector3(0.1, 0.55, 0.1), Vector3(-0.4, -0.27, -0.4), "trunk"]],
		"chair": [[Vector3(0.6, 0.1, 0.6), Vector3(0, -0.1, 0), "wood"], [Vector3(0.6, 0.6, 0.1), Vector3(0, 0.2, -0.25), "wood"],
			[Vector3(0.08, 0.4, 0.08), Vector3(0.25, -0.3, 0.25), "trunk"], [Vector3(0.08, 0.4, 0.08), Vector3(-0.25, -0.3, 0.25), "trunk"],
			[Vector3(0.08, 0.4, 0.08), Vector3(0.25, -0.3, -0.25), "trunk"], [Vector3(0.08, 0.4, 0.08), Vector3(-0.25, -0.3, -0.25), "trunk"]],
		"bed": [[Vector3(1, 0.3, 1), Vector3(0, -0.35, 0), "wood"], [Vector3(0.92, 0.16, 0.92), Vector3(0, -0.12, 0), "white"],
			[Vector3(0.94, 0.07, 0.6), Vector3(0, -0.03, 0.16), "roof"], [Vector3(0.6, 0.12, 0.24), Vector3(0, -0.02, -0.3), "white"],
			[Vector3(1, 0.5, 0.1), Vector3(0, -0.1, -0.46), "wood"]],
		"lamp": [[Vector3(0.5, 0.08, 0.5), Vector3(0, -0.46, 0), "dark"], [Vector3(0.12, 0.8, 0.12), Vector3(0, -0.05, 0), "dark"],
			[Vector3(0.38, 0.32, 0.38), Vector3(0, 0.32, 0), "glow"]],
		"plant": [[Vector3(0.46, 0.4, 0.46), Vector3(0, -0.3, 0), "brick"], [Vector3(0.56, 0.46, 0.56), Vector3(0, 0.12, 0), "leaf"],
			[Vector3(0.2, 0.2, 0.2), Vector3(0.12, 0.42, 0.05), "pink"], [Vector3(0.16, 0.16, 0.16), Vector3(-0.14, 0.38, -0.1), "gold"]],
		"shelf": [[Vector3(1, 1, 0.45), Vector3(0, 0, -0.27), "wood"], [Vector3(0.85, 0.25, 0.08), Vector3(-0.05, 0.25, -0.02), "roof"],
			[Vector3(0.6, 0.25, 0.08), Vector3(0.12, -0.12, -0.02), "travel"], [Vector3(0.75, 0.22, 0.08), Vector3(0, -0.38, -0.02), "gold"]]}
	var b := BoxMesh.new()
	b.size = Vector3.ONE
	meshes.cube = b
	for k in parts:
		var am := ArrayMesh.new()
		var by: Dictionary = {}
		for part in parts[k]:
			by.get_or_add(part[2], []).append(part)
		for mk in by:
			var st := SurfaceTool.new()
			st.begin(Mesh.PRIMITIVE_TRIANGLES)
			for part in by[mk]:
				var bm := BoxMesh.new()
				bm.size = part[0]
				st.append_from(bm, 0, Transform3D(Basis(), part[1]))
			var si := am.get_surface_count()
			st.commit(am)
			if mk != "":
				am.surface_set_material(si, mats[mk])
		meshes[k] = am


func _parse(v: String) -> Array: # a cell holds "mat" (a plain block) or "piece/mat/rot"
	if v.find("/") < 0:
		return ["cube", v, 0]
	var a := v.split("/")
	return [a[0], a[1], int(a[2])]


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
	l.pixel_size = 0.016
	l.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	l.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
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
	var top := 0.0
	for c in n.get_children():
		if c is MeshInstance3D:
			if not open:
				(c as MeshInstance3D).material_override = mats.ghost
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
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS # v1.9: 4 splits drew the island 4 extra times a frame; 2 halves the frame time
	sun.directional_shadow_max_distance = 120.0 # v1.13: was 160; shadows past 120 m are specks, and fewer casters means ~20% fewer draw calls up close
	add_child(sun)


func _make_island() -> void:
	_cyl(R, R, 1.0, Vector3(0, -0.5, 0), "grass", self, 22)
	_cyl(R - 0.3, R - 2, 5.0, Vector3(0, -3.5, 0), "dirt", self, 22)
	var rock := _cyl(R - 3, 8.0, 50.0, Vector3(0, -31, 0), "rock", self, 10)
	rock.rotation.y = 0.3
	var ground := StaticBody3D.new() # debris and knocked cars land on the grass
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
	for i in 14: # clouds drifting below and around
		var c := MeshInstance3D.new()
		var s := SphereMesh.new()
		s.radius = rng.randf_range(9, 16)
		s.height = s.radius * 1.1
		s.radial_segments = 16 # v1.13: the default 64x32 drew 4,224 triangles a cloud
		s.rings = 8
		c.mesh = s
		c.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		var cm := StandardMaterial3D.new()
		cm.albedo_color = Color(1, 1, 1, 0.92)
		cm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		cm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		c.material_override = cm
		var a := rng.randf() * TAU
		c.position = Vector3(cos(a), 0, sin(a)) * rng.randf_range(180, 250) + Vector3(0, rng.randf_range(-60, 20), 0)
		c.scale = Vector3(1.8, 0.6, 1.2)
		c.set_meta("spin", rng.randf_range(0.006, 0.015))
		c.add_to_group("cloud")
		add_child(c)


# ---------- the city: a grid of breakable blocks, like a plot with no owner ----------

func _make_city() -> void:
	city = {"m": {"name": "the city", "id": ""}, "origin": Vector3(-CITY, 0, -CITY), "size": CITY * 2, "vox": {}, "mm": {}}
	# ground: ring road, pavement, two avenues crossing at a roundabout, lane marks
	_cyl(RING + 3, RING + 3, 0.1, Vector3(0, 0.05, 0), "road", self, 40)
	_cyl(RING - 3, RING - 3, 0.12, Vector3(0, 0.07, 0), "pave", self, 40)
	_box(Vector3((RING - 3) * 2, 0.06, 7), Vector3(0, 0.15, 0), "road")
	_box(Vector3(7, 0.06, (RING - 3) * 2), Vector3(0, 0.15, 0), "road")
	var xs: Array = []
	for i in range(-39, 40, 4):
		if absi(i) > 6:
			xs.append(Transform3D(Basis().scaled(Vector3(1.6, 0.04, 0.2)), Vector3(i, 0.2, 0)))
			xs.append(Transform3D(Basis().scaled(Vector3(0.2, 0.04, 1.6)), Vector3(0, 0.2, i)))
	for i in 72:
		var a := i * TAU / 72
		xs.append(Transform3D(Basis(Vector3.UP, -a).scaled(Vector3(0.2, 0.04, 1.6)), Vector3(cos(a), 0, sin(a)) * RING + Vector3(0, 0.12, 0)))
	var marks := MultiMesh.new()
	marks.transform_format = MultiMesh.TRANSFORM_3D
	marks.mesh = meshes.cube
	marks.instance_count = xs.size()
	for i in xs.size():
		marks.set_instance_transform(i, xs[i])
	var mi := MultiMeshInstance3D.new()
	mi.multimesh = marks
	mi.material_override = mats.mark
	add_child(mi)
	_cyl(5, 5.5, 0.8, Vector3(0, 0.4, 0), "stone") # the roundabout fountain
	_cyl(4, 4, 0.2, Vector3(0, 0.85, 0), "water")
	_cyl(0.7, 0.9, 3, Vector3(0, 1.9, 0), "stone")
	var v: Dictionary = city.vox
	var taken: Array = [] # footprints [x0, z0, x1, z1] in metres, with a gap around each
	var lot := func(x0: int, z0: int, w: int, d: int) -> void:
		taken.append([x0 - 1, z0 - 1, x0 + w + 1, z0 + d + 1])
	_mall(v, -26, -28)
	lot.call(-26, -28, 15, 11)
	_hospital(v, 16, -30)
	lot.call(16, -30, 11, 11)
	_school(v, 18, 18)
	lot.call(18, 8, 12, 18)
	_park(v, -28, 8)
	lot.call(-28, 8, 20, 20)
	_hawker(v, 6, 27)
	lot.call(6, 27, 13, 9)
	_village("cinema", "CINEMA", Vector3(-24, 0, -12), func(n: Node3D) -> void:
		_box(Vector3(14, 8, 10), Vector3(0, 4, 0), "cinema", n)
		_box(Vector3(12, 1.6, 0.6), Vector3(0, 6.2, 5.2), "gold", n)
		for x in [-4, 0, 4]:
			_box(Vector3(2.4, 3.2, 0.3), Vector3(x, 2.6, 5.1), "white", n)
		_box(Vector3(3, 2.6, 0.4), Vector3(0, 1.3, 5.1), "dark", n))
	lot.call(-31, -17, 14, 10)
	_village("planner", "TRAVEL", Vector3(14, 0, -12), func(n: Node3D) -> void:
		_box(Vector3(9, 6, 7), Vector3(0, 3, 0), "travel", n)
		_box(Vector3(7, 2.2, 0.3), Vector3(0, 3, 3.6), "glass", n)
		_cyl(1.6, 1.0, 2.2, Vector3(0, 9, 0), "roof", n) # a hot-air balloon on the roof
		_box(Vector3(0.9, 0.7, 0.9), Vector3(0, 7.3, 0), "wood", n))
	lot.call(9, -16, 10, 8)
	_village("weather", "WEATHER", Vector3(12, 0, 12), func(n: Node3D) -> void:
		for c in [Vector3(-1, 0, -1), Vector3(1, 0, -1), Vector3(-1, 0, 1), Vector3(1, 0, 1)]:
			_box(Vector3(0.35, 14, 0.35), c + Vector3(0, 7, 0), "white", n)
		_box(Vector3(3, 0.4, 3), Vector3(0, 14, 0), "stone", n)
		var dome := MeshInstance3D.new()
		var s := SphereMesh.new()
		s.radius = 1.4
		s.height = 2.8
		s.radial_segments = 24
		s.rings = 12
		dome.mesh = s
		dome.material_override = mats.white
		dome.position = Vector3(0, 15.4, 0)
		n.add_child(dome))
	lot.call(10, 10, 4, 4)
	# offices fill the rest of the blocks
	var rng := RandomNumberGenerator.new()
	rng.seed = 11
	for i in 1500: # random tries; each office that fits keeps a one-metre alley around it
		var w := rng.randi_range(3, 6)
		var d := rng.randi_range(3, 6)
		var x0 := rng.randi_range(-40, 34)
		var z0 := rng.randi_range(-40, 34)
		if Vector2(x0 + w / 2.0, z0 + d / 2.0).length() > RING - 5 or (x0 < 5 and x0 + w > -5) or (z0 < 5 and z0 + d > -5):
			continue
		var clear := true
		for t in taken:
			if x0 + w > t[0] and x0 < t[2] and z0 + d > t[1] and z0 < t[3]:
				clear = false
				break
		if clear:
			taken.append([x0 - 1, z0 - 1, x0 + w + 1, z0 + d + 1])
			var near := 1.0 - Vector2(x0, z0).length() / RING # taller towards the middle
			_office(v, x0, z0, w, d, rng.randi_range(4, 6) + int(near * rng.randi_range(4, 14)), "o%d" % (rng.randi() % 6))
	for i in range(-36, 37, 8): # street lamps along the avenues
		if absi(i) > 6:
			v[_cv(i, 4.5)] = "lamp/x/0"
			v[_cv(4.5, i)] = "lamp/x/0"
	_rebuild(city)
	_make_cars()


func _cv(x: float, z: float, y := 0) -> Vector3i: # metres -> city cell
	return Vector3i(floori(x + CITY), y, floori(z + CITY))


func _office(v: Dictionary, x0: int, z0: int, w: int, d: int, h: int, mat: String) -> void:
	for y in h:
		for x in w:
			for z in d:
				var ex := x == 0 or x == w - 1
				var ez := z == 0 or z == d - 1
				if not (ex or ez):
					continue
				if y < 2 and z == d - 1 and x == w / 2:
					continue # the entrance
				v[_cv(x0 + x, z0 + z, y)] = "glass" if y % 3 == 1 and not (ex and ez) else mat
	for x in w:
		for z in d:
			v[_cv(x0 + x, z0 + z, h)] = "dark"


func _mall(v: Dictionary, x0: int, z0: int) -> void:
	_office(v, x0, z0, 15, 10, 7, "white")
	for x in range(1, 14): # a glass shopfront
		for y in 6:
			if y < 2 and x >= 6 and x <= 8:
				v.erase(_cv(x0 + x, z0 + 9, y))
			else:
				v[_cv(x0 + x, z0 + 9, y)] = "glass"
	for x in 15:
		v[_cv(x0 + x, z0 + 10, 6)] = "slab/gold/0" # an awning
	_sign("MALL", Vector3(x0 + 7.5, 10.5, z0 + 5))


func _hospital(v: Dictionary, x0: int, z0: int) -> void:
	_office(v, x0, z0, 11, 11, 9, "white")
	for c in [Vector2i(5, 4), Vector2i(5, 5), Vector2i(5, 6), Vector2i(4, 5), Vector2i(6, 5)]: # red cross on the front
		v[_cv(x0 + c.x, z0 + 10, c.y)] = "roof"
	_sign("HOSPITAL", Vector3(x0 + 5.5, 12.5, z0 + 5.5))


func _school(v: Dictionary, x0: int, z0: int) -> void:
	_office(v, x0, z0, 12, 8, 6, "yellow")
	_box(Vector3(12, 0.08, 9), Vector3(x0 + 6, 0.2, z0 - 5.5), "park") # the field
	_box(Vector3(0.2, 2.4, 2.4), Vector3(x0 + 0.5, 1.4, z0 - 5.5), "white")
	_box(Vector3(0.2, 2.4, 2.4), Vector3(x0 + 11.5, 1.4, z0 - 5.5), "white")
	_sign("SCHOOL", Vector3(x0 + 6, 9.5, z0 + 4))


func _park(v: Dictionary, x0: int, z0: int) -> void:
	_box(Vector3(20, 0.1, 20), Vector3(x0 + 10, 0.2, z0 + 10), "park")
	_cyl(4, 4, 0.1, Vector3(x0 + 13, 0.28, z0 + 12), "water", self, 14)
	for t in [Vector2i(3, 3), Vector2i(4, 15), Vector2i(16, 4), Vector2i(8, 7), Vector2i(17, 17)]: # trees you can knock over
		for y in 3:
			v[_cv(x0 + t.x, z0 + t.y, y)] = "trunk"
		for dx in range(-1, 2):
			for dz in range(-1, 2):
				for y in range(3, 5):
					v[_cv(x0 + t.x + dx, z0 + t.y + dz, y)] = "leaf"
		v[_cv(x0 + t.x, z0 + t.y, 5)] = "leaf"
	for b in [Vector2i(6, 12), Vector2i(8, 12), Vector2i(10, 3)]: # benches
		v[_cv(x0 + b.x, z0 + b.y)] = "slab/wood/0"
	v[_cv(x0 + 7, z0 + 14)] = "lamp/x/0"
	_sign("PARK", Vector3(x0 + 10, 7, z0 + 10))


func _hawker(v: Dictionary, x0: int, z0: int) -> void:
	for x in range(0, 13, 4):
		for z in [0, 8]:
			for y in 4:
				v[_cv(x0 + x, z0 + z, y)] = "pillar/stone/0"
	for x in 13:
		for z in 9:
			v[_cv(x0 + x, z0 + z, 4)] = "roof"
	for t in [Vector2i(3, 3), Vector2i(7, 3), Vector2i(3, 6), Vector2i(7, 6), Vector2i(10, 4)]:
		v[_cv(x0 + t.x, z0 + t.y)] = "table/x/0"
		v[_cv(x0 + t.x - 1, z0 + t.y)] = "chair/x/3"
		v[_cv(x0 + t.x + 1, z0 + t.y)] = "chair/x/1"
	_sign("HAWKER CENTRE", Vector3(x0 + 6.5, 7.5, z0 + 4.5))


# ---------- cars ----------

func _make_car(col: String) -> Node3D:
	var car := Node3D.new()
	_box(Vector3(1.8, 0.7, 3.6), Vector3(0, 0.65, 0), "white", car).material_override = _mat(col, "plain", 0.4)
	_box(Vector3(1.6, 0.6, 1.9), Vector3(0, 1.3, -0.2), "glass", car)
	for w in [Vector3(0.95, 0.35, 1.1), Vector3(-0.95, 0.35, 1.1), Vector3(0.95, 0.35, -1.1), Vector3(-0.95, 0.35, -1.1)]:
		_box(Vector3(0.3, 0.7, 0.7), w, "dark", car)
	add_child(car)
	return car


func _make_cars() -> void:
	var cols := ["#e63946", "#ffd166", "#06d6a0", "#118ab2", "#f4f1ea", "#ff8fab", "#8338ec", "#fb8500"]
	for i in 6:
		cars.append({"node": _make_car(cols[i % cols.size()]), "kind": "ring", "s": i * TAU / 6, "speed": 7.0 + i % 3, "lane": 1 if i % 2 else -1, "axis": 0})
	for i in 4:
		cars.append({"node": _make_car(cols[(i + 3) % cols.size()]), "kind": "street", "s": -30.0 + i * 17, "speed": 8.0, "lane": 1 if i % 2 else -1, "axis": i % 2})


func _update_cars(delta: float) -> void:
	for c in cars:
		var n: Node3D = c.node
		if c.kind == "ring":
			var r: float = RING + 1.4 * c.lane
			c.s = fposmod(c.s + c.speed / r * delta * c.lane, TAU)
			n.position = Vector3(cos(c.s), 0, sin(c.s)) * r
			n.rotation.y = -c.s
		else:
			c.s += c.speed * delta * c.lane
			if absf(c.s) > 40:
				c.s = -signf(c.s) * 40
			if absf(c.s) < 6: # hop over the roundabout
				c.s += 12.0 * c.lane
			var off: float = 1.7 * c.lane
			n.position = Vector3(c.s, 0, off) if c.axis == 0 else Vector3(-off, 0, c.s)
			n.rotation.y = PI / 2 if c.axis == 0 else 0.0


## A shell near a car sends it tumbling; a new one drives in later.
func _knock_cars(at: Vector3, r: float) -> int:
	var hit := 0
	for c in cars.duplicate():
		var n: Node3D = c.node
		if n.position.distance_to(at) > r + 2.5:
			continue
		hit += 1
		cars.erase(c)
		var rb := RigidBody3D.new()
		var cs := CollisionShape3D.new()
		var bs := BoxShape3D.new()
		bs.size = Vector3(1.8, 1.4, 3.6)
		cs.shape = bs
		cs.position = Vector3(0, 0.7, 0)
		rb.add_child(cs)
		rb.transform = n.transform
		remove_child(n)
		n.transform = Transform3D()
		rb.add_child(n)
		add_child(rb)
		rb.linear_velocity = (rb.position - at).normalized() * 9 + Vector3(0, 10, 0)
		rb.angular_velocity = Vector3(randf_range(-5, 5), randf_range(-3, 3), randf_range(-5, 5))
		var tw := rb.create_tween()
		tw.tween_interval(5.0)
		tw.tween_property(rb, "scale", Vector3.ZERO, 0.5)
		tw.tween_callback(rb.queue_free)
		var again := create_tween()
		again.tween_interval(10.0)
		again.tween_callback(func() -> void:
			c.node = _make_car(["#e63946", "#ffd166", "#06d6a0", "#118ab2"][randi() % 4])
			cars.append(c))
	return hit


# ---------- farm, harbour, trees ----------

func _make_farm() -> void:
	_village("farm", "FARM", FARM_AT, func(n: Node3D) -> void:
		for c in FARM_GD.PLOTS: # v1.12: the cave's six plots, ridged; farm.gd grows the crops on them
			_box(Vector3(FARM_GD.SIZE.x, 0.16, FARM_GD.SIZE.y), c + Vector3(0, 0.08, 0), "dirt", n)
			for z in FARM_GD.ROWS:
				_box(Vector3(FARM_GD.SIZE.x - 1.0, 0.14, 1.1), c + Vector3(0, 0.23, z), "crater", n)
		_box(Vector3(9, 7, 8), Vector3(25, 3.5, 0), "roof", n) # barn
		_box(Vector3(9.6, 1.2, 8.6), Vector3(25, 7.4, 0), "white", n)
		_box(Vector3(3, 3.8, 0.3), Vector3(25, 1.9, 4.1), "white", n)
		_cyl(2, 2, 12, Vector3(25, 6, 9), "stone", n)
		_cyl(0.1, 2.2, 1.8, Vector3(25, 12.9, 9), "roof", n))


func _make_harbor() -> void:
	_cyl(22, 22, 0.12, LAKE_AT + Vector3(0, 0.06, 0), "water", self, 24)
	_box(Vector3(2.2, 0.3, 8.8), LAKE_AT + Vector3(-6, 0.45, 20.4), "wood") # v1.11: the Lake's fishing dock (fishing.gd)
	for z in [17.0, 20.6, 24.2]:
		for sx in [-1.0, 1.0]:
			_box(Vector3(0.3, 1.0, 0.3), LAKE_AT + Vector3(-6 + sx * 1.0, 0.1, z), "trunk")
	_sign("THE LAKE · TAP TO FISH", LAKE_AT + Vector3(-6, 4.2, 27))
	_village("harbor", "HARBOR", LAKE_AT + Vector3(19, 0, 0), func(n: Node3D) -> void:
		_box(Vector3(10, 0.4, 2.2), Vector3(-7, 0.5, 0), "wood", n) # the pier
		for x in [-3, -7, -11]:
			_box(Vector3(0.4, 1.4, 0.4), Vector3(x, 0.2, 1.2), "trunk", n)
		_box(Vector3(3.4, 0.8, 1.6), Vector3(-10, 0.45, 3.2), "brick", n) # a little boat
		_box(Vector3(5, 3.6, 4), Vector3(3, 1.8, 0), "wood", n) # the fishing shack
		_box(Vector3(5.6, 0.6, 4.6), Vector3(3, 3.9, 0), "roof", n))


func _make_trees() -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = 23
	var spots: Array = []
	var tries := 0
	while spots.size() < 230 and tries < 6000:
		tries += 1
		var a := rng.randf() * TAU
		var d := sqrt(rng.randf_range(pow(RING + 6, 2), pow(R - 5, 2)))
		var p := Vector3(cos(a) * d, 0, sin(a) * d)
		if absf(p.length() - TRACK) < 3.5 or p.distance_to(LAKE_AT) < 26 or (absf(p.x - FARM_AT.x - 8) < 32 and absf(p.z - FARM_AT.z) < 20):
			continue
		var clear := true
		for pl in plots:
			var o: Vector3 = pl.origin
			if p.x > o.x - 3 and p.x < o.x + PLOT + 3 and p.z > o.z - 3 and p.z < o.z + PLOT + 3:
				clear = false
		if clear:
			spots.append(p)
	nature = {"m": {"name": "the trees", "id": ""}, "origin": Vector3(-R, 0, -R), "size": int(R * 2), "vox": {}, "mm": {}}
	for p in spots: # trunk, a leafy crown, a tuft on top; some big, some small
		var o := Vector3i(floori(p.x + R), 0, floori(p.z + R))
		var h := rng.randi_range(2, 4)
		var cr := 2 if rng.randf() < 0.35 else 1
		var leaf := "leaf" if rng.randf() < 0.6 else "pine"
		for y in h:
			nature.vox[o + Vector3i(0, y, 0)] = "trunk"
		for dx in range(-cr, cr + 1):
			for dz in range(-cr, cr + 1):
				for dy in cr + 1:
					if absi(dx) + absi(dz) <= cr * 2 - dy:
						nature.vox[o + Vector3i(dx, h + dy, dz)] = leaf
		nature.vox[o + Vector3i(0, h + cr + 1, 0)] = leaf
	_rebuild(nature)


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
	l.position = c + Vector3(0, 14, 0)
	add_child(l)
	p.label = l
	var dot := _label3d("ONLINE", 56, Color("#6dff8a")) # no "●": the font lacks it, and the web build has no system font to fall back on
	dot.position = c + Vector3(0, 12.6, 0)
	dot.visible = false
	add_child(dot)
	p.dot = dot


func _path_to_city(p: Dictionary) -> void:
	var c: Vector3 = p.origin + Vector3(PLOT / 2.0, 0, PLOT / 2.0)
	var dir := -c.normalized()
	var a := c + dir * (PLOT / 2.0 + 0.5)
	var b := -dir * (RING + 3)
	var path := _box(Vector3(2.8, 0.05, a.distance_to(b)), (a + b) / 2 + Vector3(0, 0.04, 0), "path")
	path.rotation.y = atan2(dir.x, dir.z)


## Everyone's home looks different: one of six styles, sized and coloured from their name, with a door, windows
## and a few bits of furniture outside. (Later: you build your own and it's saved.)
func _house(p: Dictionary, seed_v: int) -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = seed_v
	var v: Dictionary = p.vox
	var ox := rng.randi_range(2, 5)
	var oz := rng.randi_range(1, 3)
	var wall: String = ["wood", "brick", "stone", "white"][rng.randi() % 4]
	match absi(seed_v) % 6:
		0: # cottage with a stepped roof
			_shell(v, Vector3i(ox, 0, oz), 7, 6, 3, wall, true)
			_stepped_roof(v, Vector3i(ox, 3, oz), 7, 6, "roof")
		1: # tall tower with a glass top
			_shell(v, Vector3i(ox + 1, 0, oz + 1), 5, 5, 9, "stone", true)
			_shell(v, Vector3i(ox + 1, 9, oz + 1), 5, 5, 2, "glass", false)
			_slab(v, Vector3i(ox + 1, 11, oz + 1), 5, 5, "roof")
		2: # wide bungalow with a flat roof and a hedge
			_shell(v, Vector3i(ox - 1, 0, oz), 10, 6, 3, wall, true)
			_slab(v, Vector3i(ox - 1, 3, oz), 10, 6, "slab/dark/0")
			for x in range(1, PLOT - 1, 2):
				v[Vector3i(x, 0, PLOT - 2)] = "leaf"
		3: # two floors and a balcony with a railing
			_shell(v, Vector3i(ox, 0, oz), 7, 6, 3, wall, true)
			_slab(v, Vector3i(ox, 3, oz), 7, 8, "wood")
			_shell(v, Vector3i(ox, 4, oz), 7, 6, 3, wall, false)
			for x in 7:
				v[Vector3i(ox + x, 4, oz + 7)] = "fence/wood/0"
			_stepped_roof(v, Vector3i(ox, 7, oz), 7, 6, "roof")
		4: # A-frame cabin with stair-step sides
			for y in 5:
				for x in range(y, 9 - y):
					for z in 7:
						if z == 0 or z == 6 or x == y or x == 8 - y:
							var edge := x == y or x == 8 - y
							v[Vector3i(ox - 1 + x, y, oz + z)] = ("stairs/roof/%d" % (3 if x == y else 1)) if edge else "wood"
			v[Vector3i(ox + 3, 0, oz + 6)] = "door/x/0"
			v.erase(Vector3i(ox + 3, 1, oz + 6))
			v[Vector3i(ox + 3, 2, oz + 6)] = "window/x/0"
		5: # glass greenhouse home
			_shell(v, Vector3i(ox, 0, oz), 8, 7, 4, "glass", true)
			for x in 8:
				for z in 7:
					if (x == 0 or z == 0 or x == 7 or z == 6) and v.has(Vector3i(ox + x, 0, oz + z)) and v[Vector3i(ox + x, 0, oz + z)] == "glass":
						v[Vector3i(ox + x, 0, oz + z)] = "white"
			_slab(v, Vector3i(ox, 4, oz), 8, 7, "glass")
			for x in range(1, 7, 2):
				v[Vector3i(ox + x, 0, oz + 3)] = "plant/x/0"
	v[Vector3i(PLOT - 2, 0, PLOT - 5)] = "lamp/x/0" # a lamp, a table and a chair outside
	v[Vector3i(PLOT - 5, 0, PLOT - 6)] = "table/x/0"
	v[Vector3i(PLOT - 4, 0, PLOT - 6)] = "chair/x/1"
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
				if door and z == d - 1 and x == w / 2 and y < 2:
					if y == 0:
						v[o + Vector3i(x, y, z)] = "door/x/0"
					continue
				var m := "stone" if ex and ez and mat != "glass" else mat
				if y == 1 and not ex and ez and (x == 1 or x == w - 2) and mat != "glass":
					m = "window/x/0"
				v[o + Vector3i(x, y, z)] = m


func _slab(v: Dictionary, o: Vector3i, w: int, d: int, mat: String) -> void:
	for x in w:
		for z in d:
			v[o + Vector3i(x, 0, z)] = mat


## A roof that steps in, with stairs on the edges facing outwards.
func _stepped_roof(v: Dictionary, o: Vector3i, w: int, d: int, mat: String) -> void:
	for layer in 3:
		for x in range(layer, w - layer):
			for z in range(layer, d - layer):
				var inner := x > layer and x < w - 1 - layer and z > layer and z < d - 1 - layer
				if layer < 2 and inner:
					continue
				var r := 2 if z == layer else (0 if z == d - 1 - layer else (3 if x == layer else 1))
				v[o + Vector3i(x, layer, z)] = ("stairs/%s/%d" % [mat, r]) if layer < 2 else mat


## One pass over the cells, one MultiMesh per piece+material: {"piece/mat": MultiMesh}. <at> is where cell (0, 0, 0)'s corner goes;
## <spots> gets each cell's place in its MultiMesh.
func _batch(vox: Dictionary, at: Vector3, spots := {}) -> Dictionary:
	var groups := {}
	for cell in vox:
		var pr := _parse(vox[cell])
		groups.get_or_add(pr[0] + "/" + pr[1], []).append([cell, pr[2]])
	for key in groups:
		var list: Array = groups[key]
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.mesh = meshes.get(key.get_slice("/", 0), meshes.cube)
		mm.instance_count = list.size()
		for i in list.size():
			var c: Vector3i = list[i][0]
			spots[c] = i
			mm.set_instance_transform(i, Transform3D(Basis(Vector3.UP, list[i][1] * PI / 2), at + Vector3(c) + Vector3.ONE * 0.5))
		groups[key] = mm
	return groups


func _rebuild(p: Dictionary) -> void:
	p.spots = {}
	var groups := _batch(p.vox, p.origin, p.spots)
	for key in p.mm:
		if not groups.has(key):
			p.mm[key].multimesh = null
	for key in groups:
		if not p.mm.has(key):
			var mmi := MultiMeshInstance3D.new()
			if key.get_slice("/", 0) in SHAPES:
				mmi.material_override = mats.get(key.get_slice("/", 1), mats.wood)
			add_child(mmi)
			p.mm[key] = mmi
		p.mm[key].multimesh = groups[key]


## v1.14: takes one block out of sight without building the whole grid again (the city has 5,500), so a blast doesn't stutter.
func _hide(p: Dictionary, c: Vector3i) -> void:
	var pr := _parse(p.vox[c])
	var mmi: MultiMeshInstance3D = p.mm.get(pr[0] + "/" + pr[1])
	if mmi and mmi.multimesh and p.spots.has(c):
		mmi.multimesh.set_instance_transform(p.spots[c], Transform3D(Basis.from_scale(Vector3.ZERO), _cell_pos(p, c)))


func _cell_pos(p: Dictionary, c: Vector3i) -> Vector3:
	return p.origin + Vector3(c.x + 0.5, c.y + 0.5, c.z + 0.5)


func _grid_at(w: Vector3) -> Dictionary:
	for g in _grids():
		var o: Vector3 = g.origin
		if w.x >= o.x and w.x < o.x + g.size and w.z >= o.z and w.z < o.z + g.size:
			return g
	return {}


func _cell_of(p: Dictionary, w: Vector3) -> Vector3i:
	return Vector3i(floori(w.x - p.origin.x), floori(w.y), floori(w.z - p.origin.z))


## A round monster in the owner's colour: at a desk typing while they work, bouncing by the door once they're off.
func _make_monster(p: Dictionary) -> void:
	var col := Color(COLORS.get(str(p.m.get("color", "orange")), "#ff6b3d"))
	var root := Node3D.new()
	p.eyes = _monster_parts(root, int(p.m.get("monster", absi(hash(str(p.m.id))))) % 10, col)
	root.scale = Vector3.ONE * 1.7
	add_child(root)
	p.mon = root
	p.desk = _box(Vector3(1.4, 0.7, 0.7), Vector3.ZERO, "wood")
	_box(Vector3(0.7, 0.05, 0.45), Vector3(0, 0.38, 0), "dark", p.desk)
	_place_monster(p)


## Each person's own monster from the app (public/monsters.js, same order: Jelly, Cyclo, Noodle, Spike, Bun, Tako, Mush,
## Chomp, Fluff, Dino), built from round parts. Sizes come from the SVG (MK metres a unit, SVG y 92 is the feet), facing +z.
## Returns the eye nodes (one per eye height) so they can blink.
func _monster_parts(root: Node3D, kind: int, col: Color) -> Array:
	var body := _mat(col.to_html(false), "plain", 0.6)
	var light := _mat(col.lerp(Color.WHITE, 0.45).to_html(false), "plain", 0.6) # cheeks, belly, inner ears
	var parts := Node3D.new()
	var eyes := {}
	var W: Material = mats.white
	var D: Material = mats.mouth
	match kind:
		0: # Jelly: a dome on a skirt with a wobbly hem
			var c := Vector3(0, 0.551, 0)
			var h := Vector3(0.435, 0.435, 0.36)
			var sk := Vector3(0, 0.3, 0)
			var skh := Vector3(0.435, 99.0, 0.36)
			_mp(parts, "sph", body, _xf(c, h * 2))
			_mp(parts, "cyl", body, _xf(sk, Vector3(0.87, 0.5, 0.72)))
			for i in 7:
				var a := TAU * i / 7.0
				_mp(parts, "sph_lo", body, _xf(Vector3(cos(a) * 0.36, 0.07, sin(a) * 0.3), Vector3(0.26, 0.16, 0.26)))
			for sd in [-1.0, 1.0]:
				_eye(eyes, _surf(c, h, sd * 0.145, 0.609), 0.116, 0.058)
				_on(parts, "sph_lo", light, _surf(sk, skh, sd * 0.2755, 0.435), Vector3(0.116, 0.08, 0.03))
			_on(parts, _arc(0.163, 0.022, 106), D, _surf(sk, skh, 0, 0.326), Vector3.ONE)
		1: # Cyclo: one big eye, two horns, fangs, little legs
			var c := Vector3(0, 0.537, 0)
			var h := Vector3(0.377, 0.3915, 0.31)
			_mp(parts, "box3.5", body, _xf(c, h * 2))
			for sd in [-1.0, 1.0]:
				_mp(parts, "box3", body, _xf(Vector3(sd * 0.16, 0.12, 0), Vector3(0.145, 0.25, 0.16)))
				_mp(parts, "cone", body, _xf(Vector3(sd * 0.2465, 1.0, 0), Vector3(0.17, 0.3, 0.15), Vector3(0, 0, -sd * 32)))
				_on(parts, "cone_dn", W, _surf(c, h, sd * 0.058, 0.27, 3.5), Vector3(0.06, 0.07, 0.04), 0.01)
			_eye(eyes, _surf(c, h, 0, 0.609, 3.5), 0.174, 0.08)
			_on(parts, _arc(0.276, 0.022, 71), D, _surf(c, h, 0, 0.297, 3.5), Vector3.ONE)
		2: # Noodle: a tall capsule, black oval eyes with a glint, an "o" mouth
			var c := Vector3(0, 0.5945, 0)
			var h := Vector3(0.29, 99.0, 0.25)
			_mp(parts, "caps", body, _xf(c, Vector3(0.58, 0.565, 0.5)))
			for sd in [-1.0, 1.0]:
				_eye(eyes, _surf(c, h, sd * 0.116, 0.783), 0.0, 0.058, 1.5, true)
				_on(parts, "sph_lo", light, _surf(c, h, sd * 0.203, 0.6235), Vector3(0.1, 0.07, 0.03))
			_on(parts, "sph_lo", D, _surf(c, h, 0, 0.551), Vector3(0.116, 0.145, 0.05))
		3: # Spike: a ball with spikes round its edge (and down its back), three eyes
			var c := Vector3(0, 0.58, 0)
			var h := Vector3(0.377, 0.377, 0.34)
			_mp(parts, "sph", body, _xf(c, h * 2))
			for i in 10:
				var a := PI * i / 5.0 - PI / 2
				_spike(parts, body, c, Vector3(cos(a), -sin(a), 0), 0.377, 0.2, 0.2)
			for i in 6:
				var a := TAU * i / 6.0 + 0.3
				_spike(parts, body, c, Vector3(cos(a) * 0.6, sin(a) * 0.6, -0.8).normalized(), 0.34, 0.18, 0.18)
			for sd in [-1.0, 1.0]:
				_eye(eyes, _surf(c, h, sd * 0.145, 0.609), 0.087, 0.0435)
			_eye(eyes, _surf(c, h, 0, 0.7685), 0.0725, 0.036)
			_on(parts, _arc(0.176, 0.022, 82), D, _surf(c, h, 0, 0.39), Vector3.ONE)
		4: # Bun: a round bunny with long ears, a nose and a "w" mouth
			var c := Vector3(0, 0.4205, 0)
			var h := Vector3(0.3915, 0.3625, 0.33)
			_mp(parts, "sph", body, _xf(c, h * 2))
			for sd in [-1.0, 1.0]:
				var ear := Transform3D(Basis(Vector3.BACK, deg_to_rad(-sd * 10.0)), Vector3(sd * 0.174, 0.986, 0))
				_mp(parts, "sph", body, ear * _xf(Vector3.ZERO, Vector3(0.2175, 0.493, 0.14)))
				_mp(parts, "sph_lo", light, ear * _xf(Vector3(0, -0.015, 0.055), Vector3(0.0986, 0.319, 0.04)))
				_eye(eyes, _surf(c, h, sd * 0.1305, 0.5365), 0.087, 0.0435)
				_on(parts, "sph_lo", light, _surf(c, h, sd * 0.2465, 0.4205), Vector3(0.1, 0.07, 0.03))
				_on(parts, _arc(0.0354, 0.0174, 134), D, _surf(c, h, sd * 0.0326, 0.3625), Vector3.ONE)
			_on(parts, "cone_dn", D, _surf(c, h, 0, 0.428), Vector3(0.07, 0.04, 0.035), 0.01)
		5: # Tako: a round head on six legs
			var c := Vector3(0, 0.689, 0)
			var h := Vector3(0.4205, 0.326, 0.35)
			_mp(parts, "sph", body, _xf(c, h * 2))
			for i in 6:
				var d := Vector3(cos(TAU * i / 6.0 + PI / 6), 0, sin(TAU * i / 6.0 + PI / 6))
				_mp(parts, "caps", body, Transform3D(_up_to((Vector3(0, 0.42, 0) - d * 0.1).normalized()) * Basis.from_scale(Vector3(0.11, 0.22, 0.11)),
					d * Vector3(0.22, 0, 0.18) + d * 0.05 + Vector3(0, 0.25, 0)))
			for sd in [-1.0, 1.0]:
				_eye(eyes, _surf(c, h, sd * 0.145, 0.6815), 0.1015, 0.05)
				_on(parts, "sph_lo", light, _surf(c, h, sd * 0.29, 0.5655), Vector3(0.1, 0.07, 0.03))
			_on(parts, "sph_lo", D, _surf(c, h, 0, 0.5075), Vector3(0.087, 0.104, 0.04))
		6: # Mush: a cream stem with the face, a spotted cap
			var c := Vector3(0, 0.406, 0)
			var h := Vector3(0.232, 0.377, 0.21)
			var cc := Vector3(0, 0.6525, 0)
			var ch := Vector3(0.522, 0.537, 0.45)
			_mp(parts, "box2.6", mats.stem, _xf(c, h * 2))
			_mp(parts, "hemi", body, _xf(cc, Vector3(1.044, 1.074, 0.9)))
			for sp in [[31, 31, 5.0], [52, 20, 6.0], [70, 33, 4.5], [45, 38, 3.4]]:
				var p2 := _sv(sp[0], sp[1])
				var at := _surf(cc, ch, p2.x, p2.y)
				var sc := Vector3(sp[2] * 2 * MK, sp[2] * 2 * MK, sp[2] * MK * 0.6)
				_on(parts, "sph_lo", W, at, sc)
				_on(parts, "sph_lo", W, [Vector3(-at[0].x, at[0].y, -at[0].z), Vector3(-at[1].x, at[1].y, -at[1].z)], sc) # and round the back
			for sd in [-1.0, 1.0]:
				_eye(eyes, _surf(c, h, sd * 0.087, 0.551, 2.6), 0.0, 0.0464)
				_on(parts, "sph_lo", light, _surf(c, h, sd * 0.152, 0.471, 2.6), Vector3(0.075, 0.055, 0.025))
			_on(parts, _arc(0.0634, 0.0174, 106), D, _surf(c, h, 0, 0.446, 2.6), Vector3.ONE)
		7: # Chomp: a box with a big toothy mouth
			var c := Vector3(0, 0.5655, 0)
			var h := Vector3(0.406, 0.4495, 0.35)
			_mp(parts, "box4.5", body, _xf(c, h * 2))
			for sd in [-1.0, 1.0]:
				_mp(parts, "box3", body, _xf(Vector3(sd * 0.181, 0.1, 0), Vector3(0.16, 0.2, 0.17)))
				_eye(eyes, _surf(c, h, sd * 0.174, 0.7975, 4.5), 0.109, 0.05)
				_on(parts, "cone", W, _surf(c, h, sd * 0.123, 0.36, 4.5), Vector3(0.072, 0.08, 0.03), 0.03)
			_on(parts, "box4", D, _surf(c, h, 0, 0.471, 4.5), Vector3(0.58, 0.3045, 0.05))
			for x in [-0.196, -0.065, 0.065, 0.196]:
				_on(parts, "cone_dn", W, _surf(c, h, x, 0.585, 4.5), Vector3(0.072, 0.087, 0.03), 0.03)
		8: # Fluff: a cloud of puffs on little legs
			for b in [[31, 57, 15, 0.0], [69, 57, 15, 0.0], [40, 45, 16, 0.0], [60, 45, 16, 0.0], [50, 38, 17, 0.0], [50, 61, 18, 0.0],
					[38, 52, 15, -0.15], [62, 52, 15, -0.15], [50, 44, 15, -0.13]]:
				var p2 := _sv(b[0], b[1])
				_mp(parts, "sph", body, _xf(Vector3(p2.x, p2.y, b[3]), Vector3.ONE * b[2] * 2 * MK))
			var fc := Vector3(0, 0.55, 0.06)
			var fh := Vector3(0.24, 0.24, 0.24)
			_mp(parts, "sph", body, _xf(fc, fh * 2))
			for sd in [-1.0, 1.0]:
				_mp(parts, "box3", body, _xf(Vector3(sd * 0.116, 0.11, 0), Vector3(0.116, 0.22, 0.13)))
				_eye(eyes, _surf(fc, fh, sd * 0.1015, 0.5945), 0.08, 0.04)
				_on(parts, "sph_lo", light, _surf(Vector3(sd * 0.2755, 0.5075, 0), Vector3.ONE * 0.2175, sd * 0.2175, 0.5075), Vector3(0.093, 0.065, 0.03))
			_on(parts, _arc(0.079, 0.018, 94), D, _surf(fc, fh, 0, 0.446), Vector3.ONE)
		_: # 9 Dino: a tall rounded body, a pale belly, spikes on top and down the back, a tail
			var c := Vector3(0, 0.522, 0)
			var h := Vector3(0.319, 0.464, 0.28)
			_mp(parts, "box2.6", body, _xf(c, h * 2))
			_on(parts, "sph", light, _surf(c, h, 0, 0.2755, 2.6), Vector3(0.377, 0.348, 0.06))
			for sp in [[-0.145, 1.03, 0.22], [0.0, 1.06, 0.25], [0.145, 1.03, 0.22]]:
				_mp(parts, "cone", body, _xf(Vector3(sp[0], sp[1], -0.02), Vector3(0.14, sp[2], 0.09)))
			for sp in [[0.86, -0.2, 0.2], [0.66, -0.27, 0.18], [0.44, -0.29, 0.16]]:
				_mp(parts, "cone", body, Transform3D(_up_to(Vector3(0, 0.5, -1).normalized()) * Basis.from_scale(Vector3(0.12, sp[2], 0.07)), Vector3(0, sp[0], sp[1])))
			_mp(parts, "cone", body, Transform3D(_up_to(Vector3(0, 0.35, -1).normalized()) * Basis.from_scale(Vector3(0.2, 0.5, 0.2)), Vector3(0, 0.28, -0.42)))
			for sd in [-1.0, 1.0]:
				_mp(parts, "box3", body, _xf(Vector3(sd * 0.16, 0.1, 0), Vector3(0.174, 0.2, 0.18)))
				_eye(eyes, _surf(c, h, sd * 0.116, 0.7105, 2.6), 0.094, 0.046)
				_on(parts, "sph_lo", D, _surf(c, h, sd * 0.0435, 0.58, 2.6), Vector3(0.035, 0.035, 0.02))
			_on(parts, _arc(0.21, 0.022, 87), D, _surf(c, h, 0, 0.4495, 2.6), Vector3.ONE)
			_on(parts, "cone_dn", W, _surf(c, h, -0.065, 0.434, 2.6), Vector3(0.045, 0.05, 0.03), 0.01)
	root.add_child(_bake(parts))
	var blink: Array = []
	for y in eyes:
		var e := _bake(eyes[y])
		e.position.y = y
		root.add_child(e)
		blink.append(e)
	return blink


const MK := 0.0145


func _sv(x: float, y: float) -> Vector2: # a point of monsters.js's 100x100 box, in metres
	return Vector2((x - 50.0) * MK, (92.0 - y) * MK)


## Unit-sized round parts ("box3" etc. are rounded boxes, see _blob), scaled where they're used.
func _umesh(key: String) -> Mesh:
	if meshes.has(key):
		return meshes[key]
	var m: Mesh
	if key.begins_with("box"):
		m = _blob(float(key.substr(3)))
	elif key in ["sph", "sph_lo", "sph_xs", "hemi"]: # sph_xs (v1.13): leaves, eyes and other small bits
		var sp := SphereMesh.new()
		sp.radius = 0.5
		sp.height = 0.5 if key == "hemi" else 1.0
		sp.is_hemisphere = key == "hemi"
		sp.radial_segments = {"sph_lo": 12, "sph_xs": 8}.get(key, 24)
		sp.rings = {"sph_lo": 6, "sph_xs": 4}.get(key, 12)
		m = sp
	elif key in ["caps", "caps_lo"]: # caps_lo (v1.13): townsfolk's arms and legs
		var cp := CapsuleMesh.new()
		cp.radius = 0.5
		cp.height = 2.0
		cp.radial_segments = 8 if key == "caps_lo" else 16
		cp.rings = 1 if key == "caps_lo" else 4
		m = cp
	else: # cyl, cone (point up), cone_dn (point down)
		var cy := CylinderMesh.new()
		cy.top_radius = 0.0 if key == "cone" else 0.5
		cy.bottom_radius = 0.0 if key == "cone_dn" else 0.5
		cy.height = 1.0
		cy.radial_segments = 16
		cy.rings = 1
		m = cy
	meshes[key] = m
	return m


## A unit box with rounded edges: a sphere pushed out toward a cube (k 2 = sphere, bigger = squarer).
func _blob(k: float) -> ArrayMesh:
	var sp := SphereMesh.new()
	sp.radius = 0.5
	sp.height = 1.0
	sp.radial_segments = 24
	sp.rings = 12
	var arr := sp.get_mesh_arrays()
	var vs: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
	var ns: PackedVector3Array = arr[Mesh.ARRAY_NORMAL]
	for i in vs.size():
		var d := vs[i].normalized()
		var p := d / pow(pow(absf(d.x), k) + pow(absf(d.y), k) + pow(absf(d.z), k), 1.0 / k)
		vs[i] = p * 0.5
		ns[i] = Vector3(signf(p.x) * pow(absf(p.x), k - 1.0), signf(p.y) * pow(absf(p.y), k - 1.0), signf(p.z) * pow(absf(p.z), k - 1.0)).normalized()
	arr[Mesh.ARRAY_VERTEX] = vs
	arr[Mesh.ARRAY_NORMAL] = ns
	arr[Mesh.ARRAY_TANGENT] = null
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	return m


## A smile: a thin tube along the bottom of a circle (radius r, opening deg degrees), its lowest point at the origin.
func _arc(r: float, t: float, deg: float) -> ArrayMesh:
	var key := "arc%.4f/%.4f/%d" % [r, t, int(deg)]
	if meshes.has(key):
		return meshes[key]
	var rows: Array = []
	for i in 11:
		var a := deg_to_rad(-90.0 - deg / 2.0 + deg * i / 10.0)
		var out := Vector3(cos(a), sin(a), 0)
		var row: Array = []
		for j in 6:
			var n := out * cos(TAU * j / 6.0) + Vector3.BACK * sin(TAU * j / 6.0)
			row.append([out * r + Vector3(0, r, 0) + n * t, n])
		rows.append(row)
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for i in 10:
		for j in 6:
			for q in [[i, j], [i + 1, j], [i + 1, (j + 1) % 6], [i, j], [i + 1, (j + 1) % 6], [i, (j + 1) % 6]]:
				st.set_normal(rows[q[0]][q[1]][1])
				st.add_vertex(rows[q[0]][q[1]][0])
	var m := st.commit()
	meshes[key] = m
	return m


func _xf(pos: Vector3, sc: Vector3, rot := Vector3.ZERO) -> Transform3D:
	return Transform3D(Basis.from_euler(rot * PI / 180.0) * Basis.from_scale(sc), pos)


func _up_to(d: Vector3) -> Basis: # turns +y to point along d
	var axis := Vector3.UP.cross(d)
	if axis.length() < 0.0001:
		return Basis() if d.y > 0 else Basis(Vector3.RIGHT, PI)
	return Basis(axis.normalized(), Vector3.UP.angle_to(d))


func _mp(dst: Node3D, mesh: Variant, m: Material, xf: Transform3D) -> void:
	var mi := MeshInstance3D.new()
	mi.mesh = _umesh(mesh) if mesh is String else mesh
	mi.material_override = m
	mi.transform = xf
	dst.add_child(mi)


## Where (x, y) on the front of a round part lies (centre c, half-sizes h, roundness k as in _blob): [point, outward normal].
func _surf(c: Vector3, h: Vector3, x: float, y: float, k := 2.0) -> Array:
	var dx := absf(x - c.x) / h.x
	var dy := absf(y - c.y) / h.y
	var dz := pow(maxf(0.0, 1.0 - pow(dx, k) - pow(dy, k)), 1.0 / k)
	var n := Vector3(signf(x - c.x) * pow(dx, k - 1.0) / h.x, signf(y - c.y) * pow(dy, k - 1.0) / h.y, pow(dz, k - 1.0) / h.z).normalized()
	return [Vector3(x, y, c.z + h.z * dz), n]


func _on(dst: Node3D, mesh: Variant, m: Material, at: Array, sc: Vector3, out := 0.0) -> void: # a part stuck on a _surf point
	var n: Vector3 = at[1]
	_mp(dst, mesh, m, Transform3D(Basis.looking_at(-n, Vector3.UP) * Basis.from_scale(sc), at[0] + n * out))


func _spike(dst: Node3D, m: Material, c: Vector3, d: Vector3, from: float, length: float, width: float) -> void:
	_mp(dst, "cone", m, Transform3D(_up_to(d) * Basis.from_scale(Vector3(width, length, width)), c + d * (from - 0.04 + length / 2.0)))


## An eye on a _surf point: white with a pupil, or just the pupil (r = 0). Eyes at one height share a node, so it can blink.
func _eye(eyes: Dictionary, at: Array, r: float, pr: float, sy := 1.0, glint := false) -> void:
	var y := snappedf((at[0] as Vector3).y, 0.01)
	if not eyes.has(y):
		eyes[y] = Node3D.new()
	var n: Vector3 = at[1]
	var b := Basis.looking_at(-n, Vector3.UP)
	var o: Vector3 = (at[0] as Vector3) - Vector3(0, y, 0)
	if r > 0:
		_mp(eyes[y], "sph_lo", mats.white, Transform3D(b * Basis.from_scale(Vector3(r * 2, r * 2, r)), o))
	var po := o + n * (r * 0.42 if r > 0 else 0.0)
	_mp(eyes[y], "sph_lo", mats.dark, Transform3D(b * Basis.from_scale(Vector3(pr * 2, pr * 2 * sy, pr)), po))
	if glint:
		_mp(eyes[y], "sph_lo", mats.white, Transform3D(b * Basis.from_scale(Vector3.ONE * pr * 0.7), po + n * pr * 0.45 + b.x * pr * 0.3 + b.y * pr * 0.55 * sy))


## Bakes the parts under src into one mesh with a surface per material, so a monster is a few draw calls, not ~30.
func _bake(src: Node3D) -> MeshInstance3D:
	var by := {} # material -> [vertices, normals, indices]
	for c in src.get_children():
		var mi := c as MeshInstance3D
		var a := mi.mesh.surface_get_arrays(0)
		var g: Array = by.get_or_add(mi.material_override, [PackedVector3Array(), PackedVector3Array(), PackedInt32Array()])
		var vs: PackedVector3Array = g[0]
		var ns: PackedVector3Array = g[1]
		var ix: PackedInt32Array = g[2]
		var base := vs.size()
		var nb := mi.transform.basis.inverse().transposed() # normals stay right under a squashed scale
		for v in a[Mesh.ARRAY_VERTEX]:
			vs.append(mi.transform * v)
		for n in a[Mesh.ARRAY_NORMAL]:
			ns.append((nb * n).normalized())
		if a[Mesh.ARRAY_INDEX] == null:
			for i in (a[Mesh.ARRAY_VERTEX] as PackedVector3Array).size():
				ix.append(base + i)
		else:
			for i in a[Mesh.ARRAY_INDEX]:
				ix.append(base + i)
		g[0] = vs
		g[1] = ns
		g[2] = ix
	var am := ArrayMesh.new()
	for m in by:
		var arr := []
		arr.resize(Mesh.ARRAY_MAX)
		arr[Mesh.ARRAY_VERTEX] = by[m][0]
		arr[Mesh.ARRAY_NORMAL] = by[m][1]
		arr[Mesh.ARRAY_INDEX] = by[m][2]
		am.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
		am.surface_set_material(am.get_surface_count() - 1, m)
	src.free()
	var out := MeshInstance3D.new()
	out.mesh = am
	return out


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


# ---------- townsfolk: little people walking about (they go flying when a shell lands near them) ----------

const NPC_SKIN := ["#f6d3b3", "#e8b48e", "#c98e62", "#9c6644", "#f1c7a1"]
const NPC_TOP := ["#e5484d", "#2a8fd6", "#f2c94c", "#27ae60", "#9b51e0", "#f2994a", "#ffffff", "#56ccf2", "#ef6c9c"]
const NPC_LEGS := ["#3b4a6b", "#2f3238", "#6b4a2b", "#4f5bd5", "#5e6b73"]


func _make_npcs() -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = 23
	var ring := PackedVector3Array() # the grass between the ring road and the railway
	for i in 48:
		ring.append(Vector3(cos(TAU * i / 48.0), 0, sin(TAU * i / 48.0)) * (RING + 5.5))
	for k in 6:
		_npc(rng, ring, true, {"i": rng.randi() % 48, "dir": 1 if k % 2 == 0 else -1})
	var arms := [Vector3(0, 0, 1), Vector3(0, 0, -1), Vector3(1, 0, 0), Vector3(-1, 0, 0)]
	for k in 6: # down the avenues: from the roundabout out to the ring road and back
		var d: Vector3 = arms[k % 4]
		var side := Vector3(d.z, 0, -d.x) * (4.4 if k < 4 else -4.4)
		_npc(rng, PackedVector3Array([d * 8 + side, d * 38 + side]), false, {"i": rng.randi() % 2})
	var park := PackedVector3Array() # kids running round the park pond
	for i in 12:
		park.append(Vector3(-15, 0, 20) + Vector3(cos(TAU * i / 12.0), 0, sin(TAU * i / 12.0)) * 6.5)
	for k in 3:
		_npc(rng, park, true, {"i": k * 4, "size": 0.68, "speed": rng.randf_range(2.4, 3.0), "hat": Color(NPC_TOP[rng.randi() % NPC_TOP.size()])})
	for p in plots: # someone walking each path between a home and the city
		var c: Vector3 = p.origin + Vector3(PLOT / 2.0, 0, PLOT / 2.0)
		var d := -c.normalized()
		_npc(rng, PackedVector3Array([c + d * (PLOT / 2.0 + 1.0), -d * (RING + 3.5)]), false, {"i": rng.randi() % 2})
	if built.has("farm"):
		for f in [Vector3(-9, 0, -7), Vector3(9, 0, 7)]:
			var z := rng.randi_range(0, 6) * 1.4 - 4.2
			_npc(rng, PackedVector3Array([FARM_AT + f + Vector3(-7, 0, z), FARM_AT + f + Vector3(7, 0, z)]), false,
				{"speed": 0.8, "hat": Color("#e9c46a"), "top": Color("#5b8bd0")})
	if built.has("harbor"): # a fisher at the end of the pier, rod out
		var spot := LAKE_AT + Vector3(7.8, 0.7, 0.6) # beside the end of the pier, where you stand to fish at sea
		var n := _npc(rng, PackedVector3Array([spot]), false, {"home_face": -PI / 2, "hat": Color("#e9c46a")})
		var rod := Node3D.new()
		rod.position = spot
		add_child(rod)
		var pole := _cyl(0.03, 0.05, 3.2, Vector3(-1.1, 1.6, 0), "trunk", rod, 6)
		pole.rotation.z = deg_to_rad(55)
		_cyl(0.14, 0.14, 0.12, Vector3(-3.6, -0.6, 0), "roof", rod, 8) # the float
		n.rod = rod
	var stn := Vector3(0, 1.0, -TRACK - 3.2) # people waiting at Cave Station
	for x in [-5.0, -0.2, 3.8]:
		_npc(rng, PackedVector3Array([stn + Vector3(x, 0, 0.6)]), false, {"home_face": rng.randf_range(-0.4, 0.4)})
	for t in [Vector3(11.5, 0, 32.0), Vector3(15.5, 0, 33.6)]: # and at the hawker centre
		_npc(rng, PackedVector3Array([t]), false, {"home_face": rng.randf() * TAU})
	var hat := Node3D.new() # a brimmed hat, baked into one mesh
	_mp(hat, "cyl", mats.white, _xf(Vector3.ZERO, Vector3(0.62, 0.04, 0.62)))
	_mp(hat, "cyl", mats.white, _xf(Vector3(0, 0.1, 0), Vector3(0.36, 0.2, 0.36)))
	var hat_mesh: Mesh = _bake(hat).mesh
	var tint := _mat("#ffffff") # each person's colours come from their MultiMesh instance
	tint.vertex_color_use_as_albedo = true
	var n0 := npcs.size()
	for part in [["body", _umesh("box3"), 1], ["head", _umesh("sph_lo"), 1], ["leg", _umesh("caps_lo"), 2], ["arm", _umesh("caps_lo"), 2],
			["hat", hat_mesh, 1], ["eye", _umesh("sph_xs"), 2]]: # v1.13: low-poly parts; 29 people were 107k triangles
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_colors = part[0] != "eye"
		mm.mesh = part[1]
		mm.instance_count = n0 * part[2]
		var mi := MultiMeshInstance3D.new()
		mi.multimesh = mm
		mi.material_override = mats.dark if part[0] == "eye" else tint
		mi.custom_aabb = AABB(Vector3(-R - 60, -20, -R - 60), Vector3(R * 2 + 120, 80, R * 2 + 120))
		if part[0] == "eye":
			mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(mi)
		npc_mm[part[0]] = mm
	for i in n0:
		var n: Dictionary = npcs[i]
		npc_mm.body.set_instance_color(i, n.top)
		npc_mm.head.set_instance_color(i, n.skin)
		npc_mm.hat.set_instance_color(i, n.hat)
		for k in 2:
			npc_mm.leg.set_instance_color(i * 2 + k, n.legs)
			npc_mm.arm.set_instance_color(i * 2 + k, n.top)
		_npc_draw(i, n)


func _npc(rng: RandomNumberGenerator, route: PackedVector3Array, loop: bool, o: Dictionary) -> Dictionary:
	var i: int = o.get("i", 0)
	var n := {"route": route, "loop": loop, "i": i, "dir": o.get("dir", 1), "speed": o.get("speed", rng.randf_range(1.1, 1.7)),
		"size": o.get("size", rng.randf_range(0.92, 1.08)), "face": o.get("home_face", rng.randf() * TAU), "home_face": o.get("home_face", 0.0),
		"t": rng.randf() * TAU, "state": "walk" if route.size() > 1 else "idle", "vel": Vector3.ZERO, "spin": Vector3.ZERO, "rot": Vector3.ZERO,
		"timer": 0.0, "panic": 0.0, "top": o.get("top", Color(NPC_TOP[rng.randi() % NPC_TOP.size()])),
		"skin": Color(NPC_SKIN[rng.randi() % NPC_SKIN.size()]), "legs": Color(NPC_LEGS[rng.randi() % NPC_LEGS.size()]),
		"hat": o.get("hat", Color(NPC_TOP[rng.randi() % NPC_TOP.size()]) if rng.randf() < 0.3 else Color(0, 0, 0, 0))}
	# start somewhere along the way to the first stop
	var prev: Vector3 = route[posmod(i - n.dir, route.size())] if route.size() > 1 else route[0]
	n.pos = prev.lerp(route[i], rng.randf()) if route.size() > 1 else route[0]
	npcs.append(n)
	return n


func _update_npcs(delta: float) -> void:
	for i in npcs.size():
		var n: Dictionary = npcs[i]
		match n.state:
			"walk":
				var tgt: Vector3 = n.route[n.i]
				var to := Vector3(tgt.x - n.pos.x, 0, tgt.z - n.pos.z)
				var sp: float = n.speed * (2.6 if n.panic > 0 else 1.0)
				n.panic = maxf(0.0, n.panic - delta)
				if to.length() < 0.35:
					if n.route.size() == 1:
						n.state = "idle"
					elif n.loop:
						n.i = posmod(n.i + n.dir, n.route.size())
					else:
						if n.i + n.dir < 0 or n.i + n.dir >= n.route.size():
							n.dir = -n.dir
						n.i += n.dir
				else:
					n.pos += to.normalized() * minf(sp * delta, to.length())
					n.pos.y = move_toward(n.pos.y, tgt.y, delta * 2.0)
					n.face = lerp_angle(n.face, atan2(to.x, to.z), minf(1.0, delta * 8.0))
					n.t += sp * delta * 4.2
			"idle":
				n.face = lerp_angle(n.face, n.home_face, minf(1.0, delta * 4.0))
				n.t += delta * 1.5
				n.panic = maxf(0.0, n.panic - delta)
			"fly":
				n.vel.y -= GRAV * delta
				n.pos += n.vel * delta
				n.rot += n.spin * delta
				if n.pos.y <= 0.0 and n.vel.y < 0:
					n.pos.y = 0.0
					n.state = "down"
					n.timer = 2.4
					n.rot = Vector3(-PI / 2, n.rot.y, 0)
					_puff(n.pos, Color(0.8, 0.72, 0.6, 0.8), 6, 1.5)
			"down":
				n.timer -= delta
				if n.timer <= 0:
					n.state = "walk"
					n.rot = Vector3.ZERO
		if n.has("rod"):
			(n.rod as Node3D).visible = n.state == "idle"
		_npc_draw(i, n)


func _npc_draw(i: int, n: Dictionary) -> void:
	var walking: bool = n.state == "walk"
	var swing := sin(n.t) * 0.7 if walking else 0.0
	var bob := absf(sin(n.t)) * 0.05 if walking else 0.0
	var up := 2.6 if n.panic > 0 else 0.0 # arms up when running from a blast
	var root := Transform3D(Basis.from_euler(Vector3(n.rot.x, n.face + n.rot.y, n.rot.z)) * Basis.from_scale(Vector3.ONE * n.size), n.pos + Vector3(0, bob, 0))
	if n.state == "idle":
		root = root * Transform3D(Basis(Vector3.BACK, sin(n.t) * 0.04), Vector3.ZERO)
	npc_mm.body.set_instance_transform(i, root * _xf(Vector3(0, 0.62, 0), Vector3(0.46, 0.52, 0.3)))
	npc_mm.head.set_instance_transform(i, root * _xf(Vector3(0, 1.12, 0), Vector3.ONE * 0.46))
	npc_mm.hat.set_instance_transform(i, root * _xf(Vector3(0, 1.34, 0), Vector3.ONE if (n.hat as Color).a > 0 else Vector3.ZERO))
	for k in 2:
		var sx := -0.12 if k == 0 else 0.12
		var sw := swing if k == 0 else -swing
		npc_mm.leg.set_instance_transform(i * 2 + k, root * Transform3D(Basis(Vector3.RIGHT, sw), Vector3(sx, 0.42, 0)) * _xf(Vector3(0, -0.2, 0), Vector3(0.16, 0.21, 0.16)))
		npc_mm.arm.set_instance_transform(i * 2 + k, root * Transform3D(Basis(Vector3.RIGHT, -sw * 0.8 - up) * Basis(Vector3.BACK, sx * 1.2), Vector3(sx * 2.4, 0.84, 0))
			* _xf(Vector3(0, -0.18, 0), Vector3(0.12, 0.19, 0.12)))
		npc_mm.eye.set_instance_transform(i * 2 + k, root * _xf(Vector3(sx * 0.8, 1.16, 0.21), Vector3(0.07, 0.09, 0.04)))


## Townsfolk near a blast go flying (and get back up); the rest of the neighbourhood runs for a bit.
func _knock_npcs(at: Vector3, r: float) -> int:
	var flung := 0
	for n in npcs:
		var d := Vector2(n.pos.x - at.x, n.pos.z - at.z).length()
		if d < r + 2.5 and n.state != "fly":
			var away := Vector3(n.pos.x - at.x, 0, n.pos.z - at.z).normalized() if d > 0.1 else Vector3.RIGHT
			n.vel = away * randf_range(5, 9) + Vector3(0, randf_range(7, 11), 0)
			n.spin = Vector3(randf_range(-9, 9), randf_range(-6, 6), randf_range(-9, 9))
			n.state = "fly"
			flung += 1
		elif d < 24.0:
			n.panic = 3.5
	return flung


# ---------- train ----------

func _make_track() -> void:
	track_curve = Curve3D.new()
	for i in 65:
		var a := i * TAU / 64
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
	var st := Node3D.new() # the MRT station, north of the city on the loop
	st.position = Vector3(0, 0, -TRACK - 3.2)
	add_child(st)
	_box(Vector3(16, 1, 4), Vector3(0, 0.5, 0), "stone", st)
	for x in [-6.5, -2, 2, 6.5]:
		_box(Vector3(0.4, 3, 0.4), Vector3(x, 2.5, 1), "white", st)
	_box(Vector3(17, 0.5, 5), Vector3(0, 4.2, 0.5), "mrt", st)
	_sign("CAVE STATION", Vector3(0, 6.5, 0), st)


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
	cam.far = 900
	pivot.add_child(cam)
	cam.current = true


func _fly(to: Vector3, d: float, p: float, secs := 1.6, y := INF) -> void:
	_zoom(d, p, secs)
	cam_tw.tween_property(self, "target", to, secs)
	if y != INF:
		cam_tw.tween_property(self, "yaw", y, secs)


func _zoom(d: float, p: float, secs := 0.7) -> void: # only the distance and the tilt; _update_camera follows a shot or the cannon
	if cam_tw:
		cam_tw.kill()
	cam_t = 0.0
	cam_tw = create_tween().set_parallel().set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_IN_OUT)
	cam_tw.tween_property(self, "dist", d, secs)
	cam_tw.tween_property(self, "pitch", p, secs)


func _intro() -> void:
	if mine >= 0:
		_fly(_plot_center(mine), 36.0, 40.0, 3.0)


func _plot_center(i: int) -> Vector3:
	return plots[i].origin + Vector3(PLOT / 2.0, 1.5, PLOT / 2.0)


func _toggle_view() -> void:
	if fishing.on:
		fishing.close(false)
	farm.close(false)
	if aiming:
		_cancel_aim()
	overview = not overview
	follow = null
	if overview:
		_fly(Vector3.ZERO, 250.0, 58.0)
	elif mine >= 0:
		_fly(_plot_center(mine), 36.0, 40.0)
	view_btn.text = "MY PLOT" if overview else "MAP"
	sfx.play("click")


func _next_style() -> void:
	var s: String = STYLES[(STYLES.find(style) + 1) % STYLES.size()]
	_apply_style(s)
	if OS.has_feature("web"):
		JavaScriptBridge.eval("localStorage.setItem('world.style','%s')" % s)
	sfx.play("click")
	_hint("Look: %s. Tap again for the next one." % s)


func _update_camera(delta: float) -> void:
	cam_t += delta
	var k := 1.0 - exp(-minf(cam_t * 18.0, 9.0) * delta)
	if aiming and not away: # behind the cannon, turning with it
		target = target.lerp(cannon.position + Vector3(0, 3, 0), k)
		yaw += wrapf(rad_to_deg(c_yaw) - yaw, -180.0, 180.0) * k
	elif follow and is_instance_valid(follow):
		target = target.lerp(follow.global_position, k)
	pivot.position = target
	pivot.rotation_degrees = Vector3(-pitch, yaw, 0)
	cam.position = Vector3(0, 0, dist)
	trauma = maxf(0.0, trauma - delta * 1.6)
	var s := trauma * trauma
	cam.h_offset = (randf() * 2 - 1) * s * 0.9
	cam.v_offset = (randf() * 2 - 1) * s * 0.9


func _unhandled_input(e: InputEvent) -> void:
	if fishing.on:
		fishing.input(e)
		return
	if e is InputEventKey and aiming and not e.echo:
		if e.pressed and e.keycode >= KEY_1 and e.keycode <= KEY_6:
			arms.pick(arms.WEAPONS.keys()[e.keycode - KEY_1])
		elif e.keycode == KEY_SPACE:
			_charge_start() if e.pressed else _charge_end()
		elif e.pressed and e.keycode in [KEY_LEFT, KEY_RIGHT]:
			_turn_cannon(-2.0 if e.keycode == KEY_RIGHT else 2.0, 0.0)
		elif e.pressed and e.keycode in [KEY_UP, KEY_DOWN]:
			_turn_cannon(0.0, 1.0 if e.keycode == KEY_UP else -1.0)
		return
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
				dist = clampf(dist * pinch_d / maxf(d2, 1.0), 10.0, 260.0)
			pinch_d = d2
			dragging = true
		return
	if e is InputEventMouseButton:
		if e.button_index == MOUSE_BUTTON_WHEEL_UP and e.pressed:
			dist = clampf(dist * 0.9, 10.0, 260.0)
		elif e.button_index == MOUSE_BUTTON_WHEEL_DOWN and e.pressed:
			dist = clampf(dist * 1.1, 10.0, 260.0)
		elif e.button_index == MOUSE_BUTTON_LEFT:
			if e.pressed:
				if away and arms.parts.is_empty(): # seen enough: straight back to the cannon
					_aim_view()
				press_at = e.position
				press_t = Time.get_ticks_msec()
				dragging = false
				holding = not aiming
				hold_t = 0.0
				hold_hit = {}
				hold_broke = false
			else: # a quick tap places; a hold has been breaking blocks
				var tap := holding and not dragging and not hold_broke and hold_t < HOLD
				_end_hold()
				if tap and not aiming and touches.size() < 2:
					_tap(e.position)
		elif e.button_index == MOUSE_BUTTON_RIGHT and e.pressed and not aiming: # with a mouse, right click breaks at once
			var hit := _pick(e.position)
			if _is_mine(hit):
				_remove_block(plots[mine], hit.cell)
	elif e is InputEventMouseMotion and (e.button_mask & MOUSE_BUTTON_MASK_LEFT) and touches.size() < 2:
		if e.position.distance_to(press_at) > 12:
			dragging = true
		if dragging:
			follow = null
			if aiming and not away: # sideways turns the cannon, up and down raises the barrel
				_turn_cannon(-e.relative.x * 0.25, -e.relative.y * 0.18)
			else:
				yaw -= e.relative.x * 0.3
				pitch = clampf(pitch + e.relative.y * 0.25, 15.0, 82.0)


func _is_mine(hit: Dictionary) -> bool: # a block (not the grass) on my own plot, but not my cannon
	return not hit.is_empty() and mine >= 0 and not hit.ground and is_same(hit.grid, plots[mine]) and hit.cell != plots[mine].cannon


## Holding still on a block of your plot cracks it, then it pops; keep holding and the one behind it goes next.
func _update_hold(delta: float) -> void:
	if dragging or aiming or touches.size() >= 2 or picker.visible:
		_end_hold()
		return
	hold_t += delta
	if hold_t < HOLD:
		return
	if hold_hit.is_empty():
		var hit := _pick(press_at)
		if not _is_mine(hit):
			if not hold_broke and not hit.is_empty() and not hit.ground:
				_hint("Hold a block on your own plot to break it.")
			_end_hold()
			return
		hold_hit = hit
		hold_brk = 0.0
		crack.position = hit.at
		crack.visible = true
	hold_brk += delta
	var k := clampf(hold_brk / BREAK, 0.0, 1.0)
	crack.scale = Vector3.ONE * (1.03 + sin(hold_brk * 70.0) * 0.02 * k) # shudders harder as it cracks
	crack_mat.albedo_color.a = 0.2 + 0.75 * k
	hold_ring.k = k
	hold_ring.position = press_at
	hold_ring.visible = true
	hold_ring.queue_redraw()
	if hold_brk >= BREAK:
		_remove_block(plots[mine], hold_hit.cell)
		Input.vibrate_handheld(25)
		hold_broke = true
		hold_hit = {}
		crack.visible = false


func _end_hold() -> void:
	holding = false
	hold_hit = {}
	if crack:
		crack.visible = false
		hold_ring.visible = false


## The ring that fills under your finger while a block cracks.
class HoldRing extends Control:
	var k := 0.0

	func _draw() -> void:
		draw_arc(Vector2.ZERO, 54, 0, TAU, 48, Color(0.16, 0.1, 0.04, 0.45), 12, true)
		draw_arc(Vector2.ZERO, 54, -PI / 2, -PI / 2 + TAU * k, 48, Color("#ffd34d"), 12, true)


func _make_crack() -> void:
	crack_mat = StandardMaterial3D.new()
	crack_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	crack_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	crack_mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_NEAREST
	crack_mat.uv1_triplanar = true
	crack_mat.uv1_offset = Vector3(0.5, 0.5, 0.5)
	var img := Image.create(16, 16, false, Image.FORMAT_RGBA8) # pixel cracks running out from the middle
	var rng := RandomNumberGenerator.new()
	rng.seed = 5
	for b in 7:
		var p := Vector2(7.5, 7.5)
		var d := Vector2.RIGHT.rotated(b * TAU / 7.0 + rng.randf_range(-0.3, 0.3))
		for st in 10:
			img.set_pixel(clampi(int(p.x), 0, 15), clampi(int(p.y), 0, 15), Color(0.1, 0.06, 0.03, 1))
			p += d
			d = d.rotated(rng.randf_range(-0.6, 0.6))
	crack_mat.albedo_texture = ImageTexture.create_from_image(img)
	crack = MeshInstance3D.new()
	crack.mesh = meshes.cube
	crack.material_override = crack_mat
	crack.visible = false
	add_child(crack)


func _pinch_len() -> float:
	if touches.size() < 2:
		return 0.0
	var v: Array = touches.values()
	return (v[0] as Vector2).distance_to(v[1])


## What a tap ray hits first: a piece on any grid, or the ground. Returns {at, grid, cell, prev, ground}.
## shortcut: fixed small steps instead of a voxel DDA; fine at this size, swap if grids get much bigger.
func _pick(at: Vector2) -> Dictionary:
	var from := cam.project_ray_origin(at)
	var dir := cam.project_ray_normal(at)
	var prev := Vector3i(-99, -99, -99)
	var prev_g: Dictionary = {}
	var t := 0.0
	while t < 600.0:
		var w := from + dir * t
		var g := _grid_at(w)
		if not g.is_empty():
			var c := _cell_of(g, w)
			if g.vox.has(c):
				return {"at": _cell_pos(g, c), "grid": g, "cell": c, "prev": prev if is_same(prev_g, g) else Vector3i(-99, -99, -99), "ground": false}
			prev = c
			prev_g = g
		else:
			prev_g = {}
		if w.y <= 0.0:
			return {"at": Vector3(w.x, 0, w.z), "grid": g, "cell": _cell_of(g, Vector3(w.x, 0, w.z)) if not g.is_empty() else Vector3i.ZERO, "prev": prev, "ground": true}
		t += 0.05 if t < 40 else 0.15
	return {}


func _tap(at: Vector2) -> void:
	if not arms.parts.is_empty():
		return
	var hit := _pick(at)
	if farm.tapped(at, hit) or fishing.tapped(at, hit):
		return
	if hit.is_empty():
		return
	if mine < 0 or not is_same(hit.grid, plots[mine]):
		_hint("Tap your own plot to build. The city and theirs are for blowing up.")
		return
	var p: Dictionary = plots[mine]
	if removing:
		if not hit.ground:
			_remove_block(p, hit.cell)
		return
	var put: Vector3i = hit.cell if hit.ground else hit.prev
	if put.y < 0 or put.y >= MAX_H or put.x < 0 or put.x >= PLOT or put.z < 0 or put.z >= PLOT:
		_hint("That's as high as a plot goes.")
		return
	if put != p.cannon:
		_place_block(p, put)


# ---------- building ----------

func _place_block(p: Dictionary, c: Vector3i) -> void:
	if p.vox.has(c):
		return
	var shaped := piece in SHAPES
	p.vox[c] = bmat if piece == "cube" else "%s/%s/%d" % [piece, bmat if shaped else "x", rot]
	var pop := MeshInstance3D.new() # pops in, then joins the plot's meshes
	pop.mesh = meshes[piece]
	if shaped:
		pop.material_override = mats[bmat]
	pop.position = _cell_pos(p, c)
	pop.rotation.y = rot * PI / 2
	pop.scale = Vector3.ONE * 0.2
	add_child(pop)
	var tw := pop.create_tween()
	tw.tween_property(pop, "scale", Vector3.ONE, 0.18).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_callback(func() -> void:
		_rebuild(p)
		pop.queue_free())
	_queue_save()
	var m := bmat if shaped else "wood"
	sfx.play("stone" if m in ["stone", "brick", "dark"] else ("glass" if m == "glass" else "wood"), -6.0)


func _remove_block(p: Dictionary, c: Vector3i) -> void:
	var pr := _parse(p.vox[c])
	p.vox.erase(c)
	_debris(_cell_pos(p, c), pr[1], Vector3.UP * 3)
	_settle(p)
	_rebuild(p)
	_queue_save()
	var m: String = pr[1]
	sfx.play("stone" if m in ["stone", "brick", "dark"] else ("glass" if m == "glass" else "wood"), -4.0)


# ---------- the cannon: aim by hand, hold to charge, mind the wind ----------

func _make_cannon() -> void:
	var p: Dictionary = plots[mine]
	p.vox.erase(p.cannon)
	cannon = Node3D.new()
	cannon.position = _cell_pos(p, p.cannon) - Vector3(0, 0.5, 0)
	add_child(cannon)
	_box(Vector3(1.6, 0.6, 1.6), Vector3(0, 0.3, 0), "wood", cannon)
	for side in [-1, 1]:
		_cyl(0.5, 0.5, 0.3, Vector3(side * 0.9, 0.5, 0), "trunk", cannon, 10).rotation.z = PI / 2
	barrel = Node3D.new()
	barrel.position = Vector3(0, 1.0, 0)
	barrel.rotation_order = EULER_ORDER_YXZ
	cannon.add_child(barrel)
	_cyl(0.32, 0.42, 2.2, Vector3(0, 0, -0.8), "dark", barrel, 12).rotation.x = PI / 2
	guide = MultiMeshInstance3D.new()
	var dm := MultiMesh.new()
	dm.transform_format = MultiMesh.TRANSFORM_3D
	var ds := SphereMesh.new()
	ds.radius = 0.18
	ds.height = 0.36
	ds.radial_segments = 8 # v1.13: 12 default spheres were 50k triangles while aiming
	ds.rings = 4
	dm.mesh = ds
	dm.instance_count = 12
	guide.multimesh = dm
	guide.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var wm := StandardMaterial3D.new()
	wm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	wm.albedo_color = Color.WHITE
	guide.material_override = wm
	guide.visible = false
	add_child(guide)
	var best := INF # start out facing the nearest neighbour
	for i in plots.size():
		var d := _plot_center(i).distance_to(cannon.position)
		if i != mine and d < best:
			best = d
			var to := _plot_center(i) - cannon.position
			c_yaw = atan2(-to.x, -to.z)
	_pose_cannon()


func _dir() -> Vector3:
	var e := deg_to_rad(c_elev)
	return Vector3(-sin(c_yaw) * cos(e), sin(e), -cos(c_yaw) * cos(e))


func _muzzle() -> Vector3:
	return cannon.position + Vector3(0, 1.0, 0) + _dir() * 1.9


func _pose_cannon() -> void:
	barrel.rotation = Vector3(deg_to_rad(c_elev), c_yaw, 0)
	angle_label.text = "ANGLE %d°" % roundi(c_elev)
	_draw_guide()


func _turn_cannon(d_yaw_deg: float, d_elev: float) -> void:
	if away:
		return
	yaw += d_yaw_deg
	c_yaw += deg_to_rad(d_yaw_deg)
	c_elev = clampf(c_elev + d_elev, 5.0, 80.0)
	_pose_cannon()


## Only the first stretch of the arc, at last shot's power: enough to judge, not enough to give it away.
func _draw_guide() -> void:
	if not guide:
		return
	var v: Vector3 = _dir() * arms.speed(last_power)
	var from := _muzzle()
	var mm := guide.multimesh
	for i in mm.instance_count:
		var t := 0.09 * (i + 1)
		var drop: float = maxf(0.0, t - arms.burn_time(last_power)) # a rocket doesn't fall while it burns
		mm.set_instance_transform(i, Transform3D(Basis(), from + v * t + wind * 0.5 * t * t + Vector3(0, -GRAV * 0.5 * drop * drop, 0)))
	guide.visible = aiming and not away


func _fire_pressed() -> void: # FIRE in build mode: step behind the cannon and aim
	if not arms.parts.is_empty() or mine < 0:
		return
	aiming = true
	removing = false
	remove_btn.modulate = Color.WHITE
	_aim_view()
	_hint("Pick a weapon · drag to aim · hold FIRE" + (" · %d house hits left today" % shots_left if shots_left >= 0 else ""))
	sfx.play("click")


## Behind the cannon, ready to fire: from the FIRE button, and again by itself after every shot (v1.14).
func _aim_view() -> void:
	away = false
	wind = server_wind if api_tok != "" else Vector3(randf_range(-1, 1), 0, randf_range(-1, 1)).normalized() * randf_range(0.0, 5.0)
	build_bar.visible = false
	aim_bar.visible = true
	arms.rack.visible = true
	follow = null
	overview = false
	view_btn.text = "MAP"
	_zoom(16.0, 16.0)
	_pose_cannon()
	_update_wind_label()


func _update_wind_label() -> void:
	var fwd := Vector2(-sin(c_yaw), -cos(c_yaw))
	var w2 := Vector2(wind.x, wind.z)
	if w2.length() < 0.2:
		wind_label.text = "NO WIND"
		return
	var cross := fwd.x * w2.y - fwd.y * w2.x # > 0: blowing to the cannon's right
	var along := fwd.dot(w2)
	var word := ("WIND >>" if cross > 0 else "WIND <<") if absf(cross) > absf(along) else ("TAILWIND" if along > 0 else "HEADWIND")
	wind_label.text = "%s %.1f" % [word, w2.length()]


func _cancel_aim() -> void:
	aiming = false
	away = false
	charging = false
	guide.visible = false
	aim_bar.visible = false
	arms.rack.visible = false
	build_bar.visible = true
	_hint("Drag to look around · tap your plot to build")


func _charge_start() -> void:
	if not aiming or away:
		return
	if shot_pending: # the last shell's result (and the next wind) isn't back yet
		_hint("Reloading… one second.")
		return
	charging = true
	charge_t = 0.0


func _charge_end() -> void:
	if charging:
		charging = false
		_shoot(power)


func _shoot(pw: float) -> void:
	last_power = pw
	last_hurt = ""
	power_mark.position.x = power_bar.size.x * pw - 3
	shot = {"yaw": c_yaw, "elev": c_elev, "power": pw, "weapon": arms.kind}
	var from := _muzzle()
	away = true
	guide.visible = false
	aim_bar.visible = false
	arms.rack.visible = false
	follow = arms.launch(from, pw)
	_zoom(34.0, 30.0)
	trauma = 0.4
	sfx.play("fire")
	_puff(from, Color(0.95, 0.93, 0.88), 14, 3.0)
	var kick := barrel.create_tween() # recoil
	kick.tween_property(barrel, "position:z", 0.6, 0.06)
	kick.tween_property(barrel, "position:z", 0.0, 0.35).set_trans(Tween.TRANS_ELASTIC).set_ease(Tween.EASE_OUT)
	_hint("Incoming!")


## A scorched hole with dirt thrown up around it, k times a shell's. Grass fills it back in over REFILL seconds.
func _crater(at: Vector3, k := 1.0) -> void:
	if not crater_mesh: # v1.14: one shared mesh, now that a cluster shell leaves five of these
		var src := Node3D.new()
		_cyl(2.4, 1.2, 0.5, Vector3(0, -0.1, 0), "crater", src, 12)
		for i in 9:
			var a := i * TAU / 9 + randf_range(-0.2, 0.2)
			var b := _box(Vector3.ONE * randf_range(0.5, 0.9), Vector3(cos(a) * 2.6, 0.2, sin(a) * 2.6), "dirt", src)
			b.rotation = Vector3(randf(), randf(), randf())
		var baked := _bake(src)
		crater_mesh = baked.mesh
		baked.free()
	var n := MeshInstance3D.new()
	n.mesh = crater_mesh
	n.position = at
	n.rotation.y = randf() * TAU
	n.scale = Vector3.ONE * k
	add_child(n)
	craters.append(n)
	var tw := n.create_tween()
	tw.tween_property(n, "scale", Vector3(0.05, 0.05, 0.05), REFILL).set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_IN)
	tw.tween_callback(func() -> void:
		craters.erase(n)
		n.queue_free())


## Building by hand is gentle: only blocks no longer joined to the ground at all fall. (A blast is not: weapons.gd collapse.)
func _settle(p: Dictionary) -> void:
	var held: Dictionary = arms.joined(p.vox.keys().filter(func(c: Vector3i) -> bool: return c.y == 0), p.vox)
	for c in p.vox.keys():
		if not held.has(c):
			_debris(_cell_pos(p, c), _parse(p.vox[c])[1], Vector3(randf_range(-1, 1), 0, randf_range(-1, 1)))
			p.vox.erase(c)


func _debris(at: Vector3, mat: String, v: Vector3) -> void:
	if debris_n > 80: # shortcut: caps flying blocks for phones; past that they just vanish
		return
	debris_n += 1
	var rb := RigidBody3D.new()
	var mi := MeshInstance3D.new()
	mi.mesh = meshes.cube
	mi.material_override = mats.get(mat, mats.wood)
	mi.scale = Vector3.ONE * 0.92
	rb.add_child(mi)
	var cs := CollisionShape3D.new()
	debris_box.size = Vector3.ONE * 0.9
	cs.shape = debris_box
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
	s.radial_segments = 8 # v1.13: each puff was a 4,224-triangle sphere, times every particle
	s.rings = 4
	cp.mesh = s
	cp.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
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


func _flash(at: Vector3, col := Color("#ffd34d"), k := 1.0) -> void:
	var l := OmniLight3D.new()
	l.light_color = col
	l.light_energy = 8.0
	l.omni_range = 12.0 * k
	l.position = at + Vector3(0, 1, 0)
	add_child(l)
	var fb := MeshInstance3D.new()
	var s := SphereMesh.new()
	s.radius = 1.0
	s.height = 2.0
	s.radial_segments = 16
	s.rings = 8
	fb.mesh = s
	fb.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.albedo_color = Color(col.lightened(0.15), 0.9)
	fb.material_override = m
	fb.position = at
	add_child(fb)
	var tw := create_tween().set_parallel()
	tw.tween_property(l, "light_energy", 0.0, 0.45)
	tw.tween_property(fb, "scale", Vector3.ONE * 3.2 * k, 0.3)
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
	if int(t.hour) * 60 + int(t.minute) == sky_min:
		return # v1.10: setting the sky re-renders its reflections; once a minute is plenty (it was every second)
	sky_min = int(t.hour) * 60 + int(t.minute)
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
	mats.glow.emission_energy_multiplier = 0.2 if is_day and dusk < 0.3 else 2.5 # lamps come on at dusk
	var hh: int = int(t.hour) % 12
	if hh == 0:
		hh = 12
	time_label.text = "SINGAPORE %d:%02d %s" % [hh, t.minute, "AM" if t.hour < 12 else "PM"]


func _tick() -> void:
	_update_sky()
	ticks += 1
	fishing.tick()
	farm.tick()
	if ticks % 8 == 0:
		_fetch_world()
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
	hud = root
	var back := _btn("2D HOME", Color("#ffd34d"), 20) # the Home tab opens this world; this goes to the old 2D home
	_place(root, back, Control.PRESET_TOP_LEFT, Vector2(18, 18), Vector2(132, 64))
	back.pressed.connect(_close)
	back_btn = back
	_place(root, _text("CAVE WORLD · FIRST LOOK", 30), Control.PRESET_CENTER_TOP, Vector2(-220, 16), Vector2(440, 40))
	_place(root, _text("EVERYTHING YOU DO SAVES", 20, Color("#ffd34d")), Control.PRESET_CENTER_TOP, Vector2(-220, 52), Vector2(440, 30))
	view_btn = _btn("MAP", Color("#cfeefb"), 24)
	_place(root, view_btn, Control.PRESET_TOP_RIGHT, Vector2(-158, 18), Vector2(140, 64))
	view_btn.pressed.connect(_toggle_view)
	help_btn = _btn("?", Color("#cfeefb"), 30) # v1.13: plays the tour again
	_place(root, help_btn, Control.PRESET_TOP_LEFT, Vector2(18, 222), Vector2(72, 60))
	help_btn.pressed.connect(func() -> void: tour.start())
	style_btn = _btn("LOOK: TOON", Color("#ffffff"), 20)
	_place(root, style_btn, Control.PRESET_TOP_RIGHT, Vector2(-198, 92), Vector2(180, 56))
	style_btn.pressed.connect(_next_style)
	time_label = _text("", 22)
	time_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	_place(root, time_label, Control.PRESET_TOP_RIGHT, Vector2(-318, 156), Vector2(300, 34))
	online_label = _text("", 22, Color("#6dff8a"))
	online_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	_place(root, online_label, Control.PRESET_TOP_RIGHT, Vector2(-318, 188), Vector2(300, 34))
	hint_label = _text("Drag to look · tap to build · hold to break", 24)
	_place(root, hint_label, Control.PRESET_CENTER_BOTTOM, Vector2(-340, -190), Vector2(680, 40))
	# build mode: piece, material, turn, remove, fire
	build_bar = HBoxContainer.new()
	build_bar.add_theme_constant_override("separation", 8)
	build_bar.alignment = BoxContainer.ALIGNMENT_CENTER
	_place(root, build_bar, Control.PRESET_CENTER_BOTTOM, Vector2(-355, -140), Vector2(710, 118))
	piece_btn = _btn("BLOCK", Color("#ffffff"), 22)
	piece_btn.custom_minimum_size = Vector2(130, 104)
	piece_btn.pressed.connect(_open_picker.bind("piece"))
	build_bar.add_child(piece_btn)
	mat_btn = _btn("WOOD", Color("#c8894a"), 22)
	mat_btn.custom_minimum_size = Vector2(124, 104)
	mat_btn.pressed.connect(_open_picker.bind("mat"))
	build_bar.add_child(mat_btn)
	rot_btn = _btn("TURN\n0°", Color("#e8e0ff"), 20)
	rot_btn.custom_minimum_size = Vector2(96, 104)
	rot_btn.pressed.connect(func() -> void:
		rot = (rot + 1) % 4
		rot_btn.text = "TURN\n%d°" % (rot * 90)
		sfx.play("click"))
	build_bar.add_child(rot_btn)
	remove_btn = _btn("REMOVE", Color("#ffffff"), 20)
	remove_btn.custom_minimum_size = Vector2(112, 104)
	remove_btn.pressed.connect(func() -> void:
		removing = not removing
		remove_btn.modulate = Color(1, 0.6, 0.6) if removing else Color.WHITE
		_hint("Tap a piece on your plot to take it away." if removing else "Tap to build · hold to break.")
		sfx.play("click"))
	build_bar.add_child(remove_btn)
	var fire := _btn("FIRE", Color("#e5383b"), 32)
	fire.custom_minimum_size = Vector2(150, 118)
	_white_text(fire)
	fire.pressed.connect(_fire_pressed)
	build_bar.add_child(fire)
	fire_btn = fire
	# aim mode: cancel, angle and wind over the power bar, hold to charge
	aim_bar = HBoxContainer.new()
	aim_bar.add_theme_constant_override("separation", 10)
	aim_bar.alignment = BoxContainer.ALIGNMENT_CENTER
	_place(root, aim_bar, Control.PRESET_CENTER_BOTTOM, Vector2(-355, -150), Vector2(710, 128))
	var x := _btn("X", Color.WHITE, 30)
	x.custom_minimum_size = Vector2(84, 96)
	x.pressed.connect(_cancel_aim)
	aim_bar.add_child(x)
	var info := VBoxContainer.new()
	info.custom_minimum_size = Vector2(300, 110)
	info.alignment = BoxContainer.ALIGNMENT_CENTER
	angle_label = _text("ANGLE 45°", 30)
	wind_label = _text("NO WIND", 24, Color("#cfeefb"))
	info.add_child(angle_label)
	info.add_child(wind_label)
	power_bar = ProgressBar.new()
	power_bar.custom_minimum_size = Vector2(300, 30)
	power_bar.show_percentage = false
	power_bar.max_value = 1.0
	power_bar.step = 0.0
	var bg := StyleBoxFlat.new()
	bg.bg_color = Color(0.16, 0.1, 0.04, 0.85)
	bg.border_color = Color("#3d2410")
	bg.set_border_width_all(4)
	bg.set_corner_radius_all(14)
	var fg := StyleBoxFlat.new()
	fg.bg_color = Color("#ff8a3d")
	fg.set_corner_radius_all(12)
	power_bar.add_theme_stylebox_override("background", bg)
	power_bar.add_theme_stylebox_override("fill", fg)
	power_mark = ColorRect.new() # where your last shot's power was
	power_mark.color = Color.WHITE
	power_mark.size = Vector2(6, 30)
	power_mark.position = Vector2(300 * last_power - 3, 0)
	power_mark.mouse_filter = Control.MOUSE_FILTER_IGNORE
	power_bar.add_child(power_mark)
	info.add_child(power_bar)
	aim_bar.add_child(info)
	var hold := _btn("HOLD\nFIRE", Color("#e5383b"), 28)
	hold.custom_minimum_size = Vector2(170, 124)
	_white_text(hold)
	hold.button_down.connect(_charge_start)
	hold.button_up.connect(_charge_end)
	aim_bar.add_child(hold)
	aim_bar.visible = false
	picker = PanelContainer.new() # the grid of pieces or materials
	var ps := StyleBoxFlat.new()
	ps.bg_color = Color(0.16, 0.1, 0.04, 0.94)
	ps.border_color = Color("#3d2410")
	ps.set_border_width_all(5)
	ps.set_corner_radius_all(24)
	ps.set_content_margin_all(18)
	picker.add_theme_stylebox_override("panel", ps)
	_place(root, picker, Control.PRESET_CENTER, Vector2(-330, -260), Vector2(660, 400))
	picker.visible = false
	hold_ring = HoldRing.new()
	hold_ring.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hold_ring.visible = false
	root.add_child(hold_ring)
	_make_crack()


func _open_picker(kind: String) -> void:
	for c in picker.get_children():
		c.queue_free()
	var grid := GridContainer.new()
	grid.columns = 4
	grid.add_theme_constant_override("h_separation", 10)
	grid.add_theme_constant_override("v_separation", 10)
	picker.add_child(grid)
	for it in (PIECES if kind == "piece" else BUILD_MATS):
		var col := Color.WHITE
		if kind == "mat":
			col = Color(mats[it[0]].albedo_color, 1.0)
		var b := _btn(it[1], col, 20)
		b.custom_minimum_size = Vector2(144, 70)
		if kind == "piece" and not (it[0] in SHAPES):
			b.add_theme_color_override("font_color", Color("#9a5a1f"))
		b.pressed.connect(func() -> void:
			if kind == "piece":
				piece = it[0]
				piece_btn.text = it[1]
			else:
				bmat = it[0]
				mat_btn.text = it[1]
				for st in ["normal", "hover", "pressed"]:
					var sb: StyleBoxFlat = mat_btn.get_theme_stylebox(st).duplicate()
					sb.bg_color = col if st != "pressed" else col.darkened(0.12)
					mat_btn.add_theme_stylebox_override(st, sb)
			mat_btn.modulate = Color.WHITE if piece in SHAPES else Color(1, 1, 1, 0.45)
			removing = false
			remove_btn.modulate = Color.WHITE
			picker.visible = false
			sfx.play("click")
			_hint("Tap your plot to build." if piece in SHAPES else "Furniture comes in its own colours. Tap your plot."))
		grid.add_child(b)
	picker.visible = true
	sfx.play("click")


func _white_text(b: Button) -> void:
	for k in ["font_color", "font_pressed_color", "font_hover_color"]:
		b.add_theme_color_override(k, Color.WHITE)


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

## v1.10: a phone that can't keep up with 60 fps runs at a steady 30 instead of stuttering between the two.
## v1.13: one that can't keep up with 30 either loses the sun's shadows, then half the edge smoothing, then the rest.
func _watch_fps(delta: float, force := false) -> void:
	if fps_stage >= 4 or not (OS.has_feature("web") or force):
		return
	if fps_wait > 0.0: # the first seconds build the world and compile shaders; each step gets a moment to settle
		fps_wait -= delta
		return
	fps_t += delta
	fps_n += 1
	if delta > (0.022 if fps_stage == 0 else 0.045): # a frame that missed the screen's refresh (at 30 fps: missed two)
		fps_slow += 1
	if fps_t >= 5.0:
		if fps_slow * 4 > fps_n: # more than a quarter of the frames came late
			fps_stage += 1
			match fps_stage:
				1:
					Engine.max_fps = 30
				2:
					sun.shadow_enabled = false
				3:
					get_viewport().msaa_3d = Viewport.MSAA_2X
				_:
					get_viewport().msaa_3d = Viewport.MSAA_DISABLED
			fps_wait = 2.0
		fps_t = 0.0
		fps_n = 0
		fps_slow = 0


func _process(delta: float) -> void:
	if not warm.is_empty():
		_warm_step()
	_watch_fps(delta)
	if holding:
		_update_hold(delta)
	if charging: # power swings up and down while you hold
		charge_t += delta
		power = pingpong(charge_t / 1.3, 1.0)
		power_bar.value = power
	if aiming:
		_update_wind_label()
	arms.fly(delta)
	if away and arms.parts.is_empty() and arms.falls.is_empty(): # it has landed and nothing is still coming down
		back_in -= delta
		if back_in <= 0.0 and not Input.is_mouse_button_pressed(MOUSE_BUTTON_LEFT): # a finger down is still looking round
			_aim_view()
	_update_camera(delta)
	_update_cars(delta)
	_update_npcs(delta)
	train_t += delta * 8.0
	for i in train.size():
		(train[i] as Node3D).transform = _track_xf(train_t - i * 2.8)
	var now := Time.get_ticks_msec() * 0.001
	for p in plots:
		var m: Node3D = p.mon
		var base := _monster_spot(p)
		if p.working: # typing: a quick little jiggle
			m.position.y = absf(sin(now * 14.0 + base.x)) * 0.06
			m.scale = Vector3(1.7 + sin(now * 14.0) * 0.05, 1.7, 1.7)
		else: # off work: happy bouncing by the door, squashing as it lands
			var hop := absf(sin(now * 3.0 + base.x))
			var sq := pow(1.0 - hop, 6.0)
			m.position.y = hop * 0.35
			m.scale = Vector3(1.0 + 0.12 * sq, 1.0 - 0.16 * sq + 0.05 * hop, 1.0 + 0.12 * sq) * 1.7
		var shut := fmod(now + base.z * 0.37, 3.7) < 0.13 # blink every few seconds
		for e in p.eyes:
			(e as Node3D).scale.y = 0.12 if shut else 1.0
	for c in get_tree().get_nodes_in_group("cloud"):
		var n3 := c as Node3D
		n3.position = n3.position.rotated(Vector3.UP, n3.get_meta("spin") * delta)


# ---------- autotest (godot --headless --path . -- --autotest) ----------

## Turns the cannon at a point (45°, no wind) and returns the power that lands there.
func _aim_at(to: Vector3) -> float:
	var flat := Vector2(to.x - cannon.position.x, to.z - cannon.position.z)
	c_yaw = atan2(-flat.x, -flat.y)
	c_elev = 45.0
	_pose_cannon()
	var v := sqrt(flat.length() * GRAV)
	return clampf((v - arms.speed(0.0)) / (arms.speed(1.0) - arms.speed(0.0)), 0.0, 1.0)


func _run_autotest() -> void:
	var p: Dictionary = plots[mine]
	await get_tree().create_timer(3.4).timeout # let the intro camera land on your plot
	piece = "chair"
	var n0: int = p.vox.size()
	_tap(cam.unproject_position(_cell_pos(p, Vector3i(13, 0, 13)) - Vector3(0, 0.5, 0)))
	await get_tree().create_timer(0.4).timeout
	print("AUTOTEST tap placed=%d (%s)" % [p.vox.size() - n0, str(p.vox.get(Vector3i(13, 0, 13), "-"))])
	assert(p.vox.size() == n0 + 1)
	# hold to break: the chair cracks, then pops
	press_at = cam.unproject_position(_cell_pos(p, Vector3i(13, 0, 13)))
	holding = true
	hold_t = 0.0
	hold_broke = false
	dragging = false
	await get_tree().create_timer(1.0).timeout
	var broke := hold_broke
	_end_hold()
	print("AUTOTEST hold broke=%s chair=%s" % [str(broke), str(p.vox.get(Vector3i(13, 0, 13), "-"))])
	assert(broke and not p.vox.has(Vector3i(13, 0, 13)))
	var kinds := 0 # every monster builds, with eyes that can blink
	for k in 10:
		var r3 := Node3D.new()
		var blink := _monster_parts(r3, k, Color.ORANGE)
		kinds += 1 if blink.size() > 0 and r3.get_child_count() > 1 else 0
		r3.free()
	print("AUTOTEST monsters=%d" % kinds)
	assert(kinds == 10)
	var first: Dictionary = npcs[0]
	var flung := _knock_npcs(first.pos, 2.6)
	print("AUTOTEST npcs=%d flung=%d state=%s" % [npcs.size(), flung, first.state])
	assert(npcs.size() > 10 and flung >= 1)
	for s in STYLES:
		_apply_style(s)
	_apply_style("TOON")
	var next: Dictionary = plots[(mine + 1) % plots.size()]
	var ground := cannon.position + Vector3(0, 0, -30 if cannon.position.z > 0 else 30).rotated(Vector3.UP, 0.6)
	var any: Vector3i = city.vox.keys()[city.vox.size() / 2]
	var tree := Vector3.ZERO # the nearest trunk
	for c in nature.vox:
		var wp := _cell_pos(nature, c)
		if c.y == 0 and nature.vox[c] == "trunk" and (tree == Vector3.ZERO or wp.distance_to(cannon.position) < tree.distance_to(cannon.position)):
			tree = wp
	for sh in [["house", next, _plot_center((mine + 1) % plots.size()) - Vector3(0, 1.5, 0)],
			["city", city, _cell_pos(city, Vector3i(any.x, 0, any.z))], ["tree", nature, tree + Vector3(0, 1, 0)], ["grass", null, Vector3(ground.x, 0, ground.z)]]:
		_fire_pressed()
		wind = Vector3.ZERO
		var before: int = sh[1].vox.size() if sh[1] != null else 0
		_shoot(_aim_at(sh[2]))
		await get_tree().create_timer(5.0).timeout
		print("AUTOTEST shot at %s: blocks %d -> %d, craters=%d" % [sh[0], before, sh[1].vox.size() if sh[1] != null else 0, craters.size()])
	print("AUTOTEST after a shot aiming=%s away=%s rack=%s from_cannon=%.1f" % [aiming, away, arms.rack.visible, target.distance_to(cannon.position)])
	var back_ok: bool = aiming and not away and arms.rack.visible and aim_bar.visible and target.distance_to(cannon.position) < 4.0
	# v1.14, parity with the server: every weapon over bare ground from plot 0, through the real flight code, then what a hit
	# brings down on two plain buildings. test/world.test.mjs holds flyShell and blastPlot to these same numbers.
	var keep := [plots, city, nature]
	plots = []
	city = {}
	nature = {}
	c_yaw = 0.7
	c_elev = 25.0
	var lands: Array = []
	for k in arms.WEAPONS:
		_aim_view()
		wind = Vector3(1.5, 0, -2.0)
		arms.pick(k)
		_shoot(0.25)
		while not arms.parts.is_empty():
			arms._step()
		for b in arms.tally.at.size():
			lands.append("%s %d@%.2f,%.2f" % [k, arms.steps[b], arms.tally.at[b].x, arms.tally.at[b].z])
	plots = keep[0]
	city = keep[1]
	nature = keep[2]
	print("AUTOTEST parity lands: %s" % " | ".join(lands))
	var falls: Array = []
	for b in [["tower", Vector3i(5, 12, 5), "stone", Vector3(2.5, 1.5, 4.9)], ["hut", Vector3i(8, 5, 7), "wood", Vector3(4, 1.5, 6.9)]]:
		var hi: Vector3i = b[1] - Vector3i.ONE
		for k in arms.WEAPONS:
			var g := {"origin": Vector3.ZERO, "size": PLOT, "vox": {}}
			for x in b[1].x:
				for y in b[1].y:
					for z in b[1].z:
						if x == 0 or z == 0 or x == hi.x or z == hi.z or (y == hi.y and b[0] == "hut"):
							g.vox[Vector3i(x, y, z)] = b[2]
			arms.kind = k
			var gone: Dictionary = arms.struck(g, b[3], arms.WEAPONS[k].blast)
			falls.append("%s/%s %d+%d" % [b[0], k, gone.size(), arms.collapse(g.vox, gone).size()])
	print("AUTOTEST parity falls: %s" % " | ".join(falls))
	print("AUTOTEST origins=%s" % str(plots.map(func(q: Dictionary) -> String: return "%d,%d" % [int(q.origin.x), int(q.origin.z)])))
	print("AUTOTEST plots=%d city_blocks=%d removed=%d cars=%d" % [plots.size(), city.vox.size(), removed_total, cars.size()])
	fps_wait = 0.0 # the frame-rate watch: 60 fps frames keep it uncapped, then late frames switch it to 30
	for i in 400:
		_watch_fps(1.0 / 60.0, true)
	var fps_fast := Engine.max_fps
	for i in 200:
		_watch_fps(0.034, true)
	var fps_capped := Engine.max_fps
	for i in 200: # v1.13: still slow at 30 fps: the shadows go
		_watch_fps(0.06, true)
	print("AUTOTEST fps cap after fast=%d after slow=%d shadows_after_slower=%s" % [fps_fast, fps_capped, sun.shadow_enabled])
	var fps_ok := fps_fast == 0 and fps_capped == 30 and not sun.shadow_enabled
	Engine.max_fps = 0
	sun.shadow_enabled = true
	fps_stage = 0
	# fishing (v1.11), against the demo world's pretend server: wait for the bite, hook it, reel it in, sell it
	fishing.open("pond")
	fishing.fish = {"kind": "koi", "size": 50, "hard": 3}
	fishing.bob_land = LAKE_AT + Vector3(-6, 0.14, 7)
	fishing._start_wait()
	fishing._bite()
	seed(3) # the fish's dashes are random: the same ones every run, so a lucky escape can't fail the check
	fishing._press()
	var steps := 0
	while fishing.state == "reel" and steps < 3000: # chase the fish with the green band
		fishing.hold = fishing.z + fishing.zw * 0.5 < fishing.pos
		fishing._reel_step(1.0 / 60.0)
		steps += 1
	await get_tree().create_timer(1.0).timeout # the catch waits for its splash
	var caught: int = fishing.bag.size()
	var c0: int = fishing.coins
	fishing._sell(fishing._plain_ids(), null)
	print("AUTOTEST fishing reel=%.1fs state=%s caught=%d sold_for=%d bag_after=%d" % [steps / 60.0, fishing.state, caught, fishing.coins - c0, fishing.bag.size()])
	var fish_ok: bool = caught == 1 and fishing.coins > c0 and fishing.bag.is_empty() and fishing.state == "idle"
	fishing.close(false)
	# the farm (v1.12), on the demo world's pretend farm: plant a radish in the empty plot, water it, let it ripen, pick it
	# and the ripe one next to it, sell both to Mr. Veggie
	var btn := Button.new()
	farm.open(2)
	var coins0: int = fishing.coins
	farm._act("plant", {"plot": 2, "kind": "radish"}, btn)
	var planted: bool = farm.crops[2] != null and fishing.coins == coins0 - 10
	farm._act("water", {"plot": 2}, btn)
	farm.demo[2].ripeAt = farm._local() - 1.0
	farm.load_farm()
	var ripe: bool = farm.looks[2] == "radish/ripe/0"
	farm._act("harvest", {"plot": 2}, btn)
	farm._act("harvest", {"plot": 3}, btn)
	var picked: int = fishing.bag.size()
	var c1: int = fishing.coins
	fishing._sell(fishing.bag.map(func(f: Dictionary) -> String: return str(f.id)), null, true)
	print("AUTOTEST farm planted=%s ripe=%s picked=%d empty_after=%s sold_for=%d bag_after=%d" % [planted, ripe, picked, farm.crops[2] == null, fishing.coins - c1, fishing.bag.size()])
	var farm_ok: bool = planted and ripe and picked == 2 and farm.crops[2] == null and fishing.coins > c1 and fishing.bag.is_empty()
	farm.close(false)
	# the tour (v1.13): every step shows, its buttons get a ring, and NEXT through the end closes it
	tour.start()
	var t_steps: int = tour.steps.size()
	var t_rings := 0
	var t_shown := 0
	while tour.root:
		t_shown += 1
		t_rings += tour.rings.size()
		tour._next()
	print("AUTOTEST tour steps=%d shown=%d rings=%d closed=%s" % [t_steps, t_shown, t_rings, tour.root == null])
	var tour_ok: bool = t_steps == 7 and t_shown == 7 and t_rings >= 6
	get_tree().quit(0 if removed_total > 0 and craters.size() >= 1 and back_ok and lands.size() == 10 and fps_ok and fish_ok and farm_ok and tour_ok else 1)
