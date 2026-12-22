## Fishing in the 3D world (v1.11): the app's fishing game (public/index.html, "fishing (v45)") played from the Lake's
## dock or, once the cave has built the harbor, from the end of its pier (sea fish there). Same server calls: fish/cast
## picks what's on the line, fish/land keeps it, fish/sell sells to Mr. Fishfish. Also the Bag, coins and Mr. Fishfish.
extends Node

const LAKE := Vector3(-116, 0, 14) # main.gd's LAKE_AT
const SPOTS := {"pond": [Vector3(-6, 0.6, 16.6), Vector3(0, 0, -1)], "sea": [Vector3(7.6, 0.7, -0.6), Vector3(-1, 0, 0)]}
const TIERS := [["JUNK", "#9aa0a8"], ["COMMON", "#5fbf6a"], ["UNCOMMON", "#4d9be8"], ["RARE", "#a77bff"], ["EPIC", "#ff8a3d"], ["SUPER RARE", "#ff4d6d"]]
const DEMO_FISH := [["carp", 30, 60, 1], ["koi", 30, 70, 2], ["puffer", 15, 35, 2], ["catfish", 40, 90, 3], ["boot", 25, 30, 1], ["golden", 20, 40, 5]]
const FISH_SHAPE := '<path d="M76 30 L96 14 L92 30 L96 46Z" fill="%s"/><ellipse cx="46" cy="30" rx="34" ry="16" fill="%s"/>'
const COIN_SVG := '<circle cx="10" cy="10" r="9" fill="#f2c94c" stroke="#b07d12" stroke-width="2"/><path d="M6 14V6.5l4 5 4-5V14" fill="none" stroke="#8a5d00" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>'
const STAR := '<path d="M10 1.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L10 14.9l-5.2 2.7 1-5.8L1.5 7.7l5.9-.9z" fill="#ffd34d" stroke="#8a5d00" stroke-width="1.6" stroke-linejoin="round"/>'
const ROD := 2.8
const TRACK_W := 600.0

var w                       # the world (main.gd)
var on := false             # fishing right now
var spot := "pond"
var state := "idle"         # idle, casting, wait, bite, reel, landing, over (bag full)
var gen := 0                # bumped at every step, so a timer left from an earlier step does nothing
var fish := {}              # on the line, from fish/cast: {kind, size, hard}
var bag: Array = []         # fish and crops, as /api/state has them: {id, kind, size, worth, crop?}
var bag_max := 24
var coins := 0
var ff := {}                # Mr. Fishfish's visit: {from, until, wants, allDay}
var veg := {}               # Mr. Veggie's (v1.12, farm.gd): the same shape
var art = null              # pictures from the app: {fish: {kind: [name, a, legend, svg]}, ff, crops: {kind: [name, svg]}}
var texs := {}
var refreshing := false
var refreshed_at := 0.0

# the scene: my monster with a rod at the water's edge, the float, the line, a fish's shadow, splash rings
var props: Node3D
var mon: Node3D
var rod: Node3D
var rod_e := 45.0           # the rod's angle above level, degrees
var bob: Node3D
var bob_t := -1.0           # time the float has been flying (-1 when it isn't)
var bob_from := Vector3.ZERO
var bob_land := Vector3.ZERO
var bob_dip := 0.0
var cast_ok := false        # the server has said what's on the line
var landed := false         # and the float is in the water
var line: ImmediateMesh
var line_mat: StandardMaterial3D
var shadow: MeshInstance3D
var shadow_mat: StandardMaterial3D
var alert: Label3D
var leap: Sprite3D
var drops: CPUParticles3D
var rings: Array = []
var ring_i := 0
var ring_t := 0.0
var lurk := {}              # the shadow swimming up to the float while you wait: {t, dur, from}
var reach := 9.0            # how far out the float landed
var fpos := Vector3.ZERO    # where the fish is while you reel
var at := Vector3.ZERO      # where I stand
var face := Vector3.FORWARD
var side := Vector3.RIGHT
# reeling, the same numbers as the 2D game: the fish (pos) darts about, you hold to push the green band (z, width zw)
var pos := 0.5
var goal := 0.5
var next_t := 0.0
var zw := 0.3
var z := 0.0
var vz := 0.0
var prog := 0.3
var hold := false
var tt := 0.0
var tick_t := 0.0
var ffn: Node3D             # Mr. Fishfish

# HUD
var ui: Control
var say: Label
var sub: Label
var bag_line: Label
var main_btn: Button
var meter: Control
var zone: Panel
var zone_on: StyleBoxFlat
var zone_off: StyleBoxFlat
var pip: TextureRect
var prog_bar: ProgressBar
var card: PanelContainer
var c_tier: Label
var c_new: Label
var c_img: TextureRect
var c_name: Label
var c_size: Label
var c_sub: Label
var confetti: CPUParticles2D
var flash: ColorRect
var toast: Label
var coin_pill: PanelContainer
var coin_label: Label
var bag_btn: Button
var bag_panel: PanelContainer
var bag_title: Label
var bag_note: Label
var bag_rows: VBoxContainer
var sell_all: Button
var sell_crops: Button


func _ready() -> void:
	var hud: Control = w.hud
	coin_pill = PanelContainer.new() # coins and the BAG, under 2D HOME
	coin_pill.add_theme_stylebox_override("panel", _style(Color(0.16, 0.1, 0.04, 0.85), 18, 8))
	var cr := HBoxContainer.new()
	cr.add_theme_constant_override("separation", 8)
	coin_pill.add_child(cr)
	var ci := TextureRect.new()
	ci.texture = _svg(COIN_SVG, 20, 20, 2.0)
	ci.custom_minimum_size = Vector2(34, 34)
	ci.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	ci.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	cr.add_child(ci)
	coin_label = w._text("0", 26, Color("#ffd34d"))
	cr.add_child(coin_label)
	coin_pill.mouse_filter = Control.MOUSE_FILTER_IGNORE
	w._place(hud, coin_pill, Control.PRESET_TOP_LEFT, Vector2(18, 92), Vector2(132, 50))
	bag_btn = w._btn("BAG", Color("#ffe7b0"), 22)
	w._place(hud, bag_btn, Control.PRESET_TOP_LEFT, Vector2(18, 152), Vector2(132, 60))
	bag_btn.pressed.connect(open_bag)
	toast = w._text("", 26)
	toast.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	toast.modulate.a = 0.0
	w._place(hud, toast, Control.PRESET_CENTER_TOP, Vector2(-330, 240), Vector2(660, 80))
	_make_ui(hud)
	_make_mats()


# ---------- data ----------

## What the app knows about me: {coins, bag, bagMax, fishfish}, from window.caveWorldBoot or /api/state.
func read_state(b: Dictionary) -> void:
	if b.get("coins") != null:
		coins = int(b.coins)
	if b.get("bag") is Array:
		bag = b.bag
	if b.get("bagMax") != null:
		bag_max = int(b.bagMax)
	if b.get("fishfish") is Dictionary:
		ff = b.fishfish
	if b.get("veggie") is Dictionary:
		veg = b.veggie
	_counts()


## Once the world is built: Mr. Fishfish, at the Lake or (with a harbor) at the harbor.
func setup() -> void:
	if w.api_tok == "": # the demo world: he's always about
		ff = {"from": 0.0, "until": 9.0e15, "wants": "koi", "allDay": true}
		veg = {"from": 0.0, "until": 9.0e15, "wants": "tomato", "allDay": true}
		coins = 120
	if ffn == null:
		_make_ff()
	ffn.position = LAKE + (Vector3(25.5, 0, 4.0) if w.built.has("harbor") else Vector3(-9.8, 0, 25.4))
	ffn.set_meta("y", ffn.position.y)
	ffn.visible = _ff_here()
	_counts()


func tick() -> void:
	if ffn:
		ffn.visible = _ff_here()
	if w.api_tok != "" and (_ff_stale() or _veg_stale()) and _now() - refreshed_at > 60000.0:
		_refresh_state(_render_bag)


func _now() -> float:
	return Time.get_unix_time_from_system() * 1000.0


func _ff_here() -> bool:
	return ff.has("from") and _now() >= float(ff.from) and _now() < float(ff.until)


func _ff_stale() -> bool:
	return ff.is_empty() or _now() >= float(ff.until)


func _veg_here() -> bool:
	return veg.has("from") and _now() >= float(veg.from) and _now() < float(veg.until)


func _veg_stale() -> bool:
	return veg.is_empty() or _now() >= float(veg.until)


func _refresh_state(done := Callable()) -> void:
	if refreshing or w.api_tok == "":
		return
	refreshing = true
	refreshed_at = _now()
	w._api(HTTPClient.METHOD_GET, "state", null, func(code: int, d: Variant) -> void:
		refreshing = false
		if code == 200 and d is Dictionary and d.get("me") is Dictionary:
			read_state({"coins": d.me.get("coins"), "bag": d.me.get("bag"), "bagMax": d.get("bagMax"), "fishfish": d.get("fishfish"), "veggie": d.get("veggie")})
			if done.is_valid():
				done.call())


## The server, or in the demo world (no account) a pretend one.
func _call(path: String, body: Dictionary, done: Callable) -> void:
	if w.api_tok != "":
		w._api(HTTPClient.METHOD_POST, path, body, done)
		return
	match path:
		"fish/cast":
			var f: Array = DEMO_FISH[randi() % DEMO_FISH.size()]
			done.call(200, {"kind": f[0], "size": randi_range(f[1], f[2]), "hard": f[3]})
		"fish/land":
			if body.get("ok", false):
				done.call(200, {"kept": true, "fish": {"id": str(Time.get_ticks_usec()), "kind": fish.kind, "size": fish.size, "worth": 6 + int(fish.hard) * 14}})
			else:
				done.call(200, {"kept": false})
		"fish/sell", "farm/sell":
			var won := 0
			for f in bag:
				if str(f.id) in body.ids:
					won += int(f.worth)
			done.call(200, {"sold": body.ids.size(), "won": won})


## The fish pictures come from the app that opened us (public/cave-home.js, public/village.js), so they match the 2D ones.
func _art() -> Dictionary:
	if art == null:
		art = {}
		if OS.has_feature("web"):
			var s = JavaScriptBridge.eval("(()=>{try{const C=parent.CAVE_HOME,V=parent.VILLAGE;return JSON.stringify({fish:Object.fromEntries(Object.entries(C.FISH).map(([k,f])=>[k,[f.name,f.a||'a',f.legend?1:0,f.svg]])),ff:C.FISHFISH,crops:V?Object.fromEntries(Object.entries(V.CROPS).map(([k,c])=>[k,[c.name,c.produce]])):{}})}catch(e){return 'null'}})()")
			var d = JSON.parse_string(str(s)) if s != null else null
			if d is Dictionary:
				art = d
	return art


func _svg(body: String, vw: int, vh: int, sc: float) -> Texture2D:
	var img := Image.new()
	if img.load_svg_from_string('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" height="%d">%s</svg>' % [vw, vh, vw, vh, body], sc) != OK or img.is_empty():
		return null
	return ImageTexture.create_from_image(img)


func _ftex(kind: String) -> Texture2D:
	if texs.has(kind):
		return texs[kind]
	var a := _art()
	var t: Texture2D = null
	if a.get("fish", {}).has(kind):
		t = _svg(str(a.fish[kind][3]), 100, 60, 3.0)
	elif a.get("crops", {}).has(kind):
		t = _svg(str(a.crops[kind][1]), 100, 60, 3.0)
	if t == null: # opened on its own, without the app's pictures: a plain fish
		t = _svg(FISH_SHAPE % ["#7f9c8a", "#7f9c8a"], 100, 60, 3.0)
	texs[kind] = t
	return t


func _fname(kind: String) -> String:
	var a := _art()
	if a.get("fish", {}).has(kind):
		return str(a.fish[kind][0])
	if a.get("crops", {}).has(kind):
		return str(a.crops[kind][0])
	return kind.capitalize()


func _legend(kind: String) -> bool:
	var a := _art()
	return a.get("fish", {}).has(kind) and int(a.fish[kind][2]) == 1


func _tier(kind: String, hard: int) -> Array:
	if kind == "boot":
		return TIERS[0]
	if _legend(kind):
		return ["LEGENDARY!", "#ffb703"]
	return TIERS[clampi(hard, 1, 5)]


## First catch of a kind (the same list as the 2D game's, in localStorage).
func _is_new(kind: String) -> bool:
	if not OS.has_feature("web"):
		return false
	var dex = JSON.parse_string(str(JavaScriptBridge.eval("localStorage.getItem('clockout.dex')||'[]'")))
	if not (dex is Array):
		dex = []
	if kind in dex:
		return false
	dex.append(kind)
	JavaScriptBridge.eval("localStorage.setItem('clockout.dex',%s)" % JSON.stringify(JSON.stringify(dex)))
	return true


# ---------- fishing ----------

func open(sp: String) -> void:
	if on:
		close(false)
	if w.aiming:
		w._cancel_aim()
	w.farm.close(false) # e.g. GO FISHING from the Bag over a farm card
	spot = sp
	on = true
	w.overview = false # tapped from the MAP view: the way back is my plot
	w.view_btn.text = "MAP"
	var s: Array = SPOTS[sp]
	at = LAKE + s[0]
	face = s[1]
	side = face.cross(Vector3.UP)
	if props == null:
		_make_scene()
	props.visible = true
	mon.position = at
	mon.rotation = Vector3(0, atan2(face.x, face.z), 0) # the model faces +z
	rod.position = at + side * 0.5 + Vector3(0, 0.75, 0)
	rod_e = 45.0
	_dangle()
	w.build_bar.visible = false
	w.picker.visible = false
	w.hint_label.visible = false
	if bag_panel:
		bag_panel.visible = false
	ui.visible = true
	w.follow = null
	var y0: float = w.yaw
	var yaw_to := rad_to_deg(atan2(-face.x, -face.z)) + 18.0 # the camera behind me and a little to one side, over the water
	w._fly(at + face * 5.5 - side * 1.6 + Vector3(0, 0.6, 0), 16.5, 26.0, 1.2, y0 + wrapf(yaw_to - y0, -180.0, 180.0))
	w.sfx.play("click")
	_idle("Cast your line into the sea." if sp == "sea" else "Cast your line into the lake.")


func close(fly_home := true) -> void:
	if not on:
		return
	if state in ["wait", "bite", "reel"]: # walked away: it swims off
		_call("fish/land", {"ok": false}, func(_c: int, _d: Variant) -> void: pass)
	gen += 1
	on = false
	state = "idle"
	hold = false
	props.visible = false
	ui.visible = false
	w.build_bar.visible = true
	w.hint_label.visible = true
	if fly_home and w.mine >= 0:
		w._fly(w._plot_center(w.mine), 36.0, 40.0)


## Taps from the world (main.gd _tap): Mr. Fishfish, the Lake, the harbor. True if it was one of them.
func tapped(px: Vector2, hit: Dictionary) -> bool:
	if ffn and ffn.visible and not w.cam.is_position_behind(ffn.global_position):
		if w.cam.unproject_position(ffn.global_position + Vector3(0, 1.3, 0)).distance_to(px) < 90.0:
			open_bag()
			return true
	if hit.is_empty() or not hit.ground:
		return false
	var d := Vector2(hit.at.x - LAKE.x, hit.at.z - LAKE.z)
	if w.built.has("harbor") and d.x > 4.0 and d.x < 28.0 and absf(d.y) < 6.0:
		open("sea")
		return true
	if d.length() < 22.0:
		open("pond")
		return true
	return false


## Presses that reach the world while fishing (main.gd _unhandled_input). While a fish is on its way the whole screen is
## the button; casting still needs the button.
func input(e: InputEvent) -> void:
	var down := false
	var up := false
	if e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT:
		down = e.pressed
		up = not e.pressed
	elif e is InputEventKey and e.keycode in [KEY_SPACE, KEY_ENTER] and not e.echo:
		down = e.pressed
		up = not e.pressed
		if down and state in ["idle"]:
			_press()
			return
	if down and state in ["wait", "bite", "reel"]:
		_press()
	elif up:
		hold = false


func _press() -> void:
	match state:
		"idle":
			_cast()
		"wait":
			_lost("Too early! You scared it off.")
		"bite":
			_hook()
		"reel":
			hold = true


func _idle(text: String) -> void:
	state = "over" if bag.size() >= bag_max else "idle"
	meter.visible = false
	card.visible = false
	main_btn.visible = state == "idle"
	main_btn.disabled = false
	main_btn.text = "CAST"
	_tint(main_btn, Color("#7ee0a1"))
	if state == "over":
		_say("Your bag is full.", "Tap BAG to sell to Mr. Fishfish, or put fish in an aquarium.")
	else:
		_say(text, "")
	_counts()


func _say(t: String, s: String) -> void:
	say.text = t
	sub.text = s
	say.pivot_offset = say.size / 2.0
	say.scale = Vector2(1.12, 1.12)
	create_tween().tween_property(say, "scale", Vector2.ONE, 0.18)


func _cast() -> void:
	if bag.size() >= bag_max:
		_idle("")
		return
	gen += 1
	var g := gen
	state = "casting"
	cast_ok = false
	landed = false
	card.visible = false
	main_btn.disabled = true
	_say("Casting...", "")
	# the rod swings back over my head, then whips forward and lets the float fly
	var tw := create_tween()
	tw.tween_property(self, "rod_e", 112.0, 0.2).set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_OUT)
	tw.tween_callback(w.sfx.play.bind("whoosh"))
	tw.tween_property(self, "rod_e", 24.0, 0.13).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_IN)
	tw.tween_callback(func() -> void:
		if g != gen:
			return
		reach = randf_range(7.0, 11.5)
		bob_from = bob.position
		bob_land = at + face * reach + side * randf_range(-2.5, 2.5)
		bob_land.y = 0.14
		bob_t = 0.0)
	tw.tween_property(self, "rod_e", 40.0, 0.5).set_trans(Tween.TRANS_ELASTIC).set_ease(Tween.EASE_OUT)
	_call("fish/cast", {"spot": spot}, func(code: int, d: Variant) -> void:
		if g != gen:
			return
		if code != 200 or not (d is Dictionary) or not d.has("kind"):
			_failed(d.error if d is Dictionary and d.has("error") else "The line tangled. Try again.")
			return
		fish = d
		cast_ok = true
		if landed:
			_start_wait())


func _float_landed() -> void:
	_ring(bob_land, 1.0)
	w.sfx.play("plop")
	landed = true
	if cast_ok and state == "casting":
		_start_wait()
	elif state == "casting":
		_say("...", "")


func _start_wait() -> void:
	gen += 1
	var g := gen
	state = "wait"
	bob.visible = true
	bob.position = bob_land
	main_btn.disabled = false
	main_btn.text = "HOOK!"
	_tint(main_btn, Color("#ff7a5c"))
	_say("Wait for a bite... don't pull too early!", "Tap anywhere when the float dips.")
	var wait_s := randf_range(1.8, 5.3)
	var from_side := -1.0 if randf() < 0.5 else 1.0
	lurk = {"t": 0.0, "dur": wait_s, "from": bob_land + side * from_side * 6.0 + face * 2.5}
	shadow.visible = true
	shadow_mat.albedo_color.a = 0.0
	shadow.scale = Vector3(1.0, 1.0, 1.0) * (0.8 + 0.12 * float(fish.get("hard", 1)))
	# a nibble or two first: the float twitches, but it isn't the bite yet
	for i in 1 + randi() % 2:
		get_tree().create_timer(wait_s * (0.35 + 0.25 * i) + randf() * 0.3).timeout.connect(func() -> void:
			if g != gen or state != "wait":
				return
			_dip(0.07, 0.25)
			_ring(bob.position, 0.6)
			w.sfx.play("reel", -6.0)
			Input.vibrate_handheld(12))
	get_tree().create_timer(wait_s).timeout.connect(func() -> void:
		if g == gen and state == "wait":
			_bite())


func _bite() -> void:
	gen += 1
	var g := gen
	state = "bite"
	_say("HOOK IT!", "")
	alert.visible = true
	alert.position = bob.position + Vector3(0, 1.4, 0)
	alert.scale = Vector3.ONE * 0.2
	create_tween().tween_property(alert, "scale", Vector3.ONE, 0.25).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	shadow_mat.albedo_color.a = 0.8
	shadow.position = bob.position + Vector3(0, -0.01, 0)
	_dip(0.24, 0.12)
	_ring(bob.position, 1.4)
	w.sfx.play("bite")
	w.trauma = maxf(w.trauma, 0.12)
	Input.vibrate_handheld(220)
	get_tree().create_timer(maxf(0.6, 1.35 - 0.12 * float(fish.get("hard", 1)))).timeout.connect(func() -> void:
		if g == gen and state == "bite":
			_lost("Too slow... it got away."))


func _hook() -> void:
	gen += 1
	var g := gen
	state = "reel"
	var h := float(fish.get("hard", 1))
	pos = clampf(0.5 + (bob_land - at).dot(side) / 7.2, 0.06, 0.94)
	goal = pos
	next_t = 0.0
	zw = 0.32 - 0.034 * h
	z = maxf(0.0, pos - 0.15)
	vz = 0.0
	prog = 0.3
	hold = false
	tt = 0.0
	alert.visible = false
	bob.visible = false
	meter.visible = true
	main_btn.text = "HOLD TO REEL"
	_tint(main_btn, Color("#ffd34d"))
	_say("HOOKED!", "Hold to slide the green over the fish. Let go and it slides back.")
	_ring(bob_land, 1.6)
	w.trauma = maxf(w.trauma, 0.35)
	w.sfx.play("splash", -4.0)
	Input.vibrate_handheld(60)
	get_tree().create_timer(0.7).timeout.connect(func() -> void:
		if g == gen and state == "reel":
			say.text = "Keep the fish in the green!")


func _reel_step(dt: float) -> void:
	var h := float(fish.get("hard", 1))
	tt += dt
	next_t -= dt
	if next_t <= 0.0:
		var was := goal
		goal = 0.06 + randf() * 0.88
		next_t = 0.35 + randf() * (1.35 - 0.17 * h)
		if absf(goal - was) > 0.4:
			w.trauma = maxf(w.trauma, 0.1)
	var sp := 0.26 + 0.17 * h
	var d := goal - pos
	pos += signf(d) * minf(absf(d), sp * dt)
	vz += (2.7 if hold else -2.3) * dt
	vz *= 0.985
	z += vz * dt
	if z < 0.0:
		z = 0.0
		vz = maxf(0.0, -vz * 0.3)
	if z > 1.0 - zw:
		z = 1.0 - zw
		vz = minf(0.0, -vz * 0.3)
	var inside := pos >= z and pos <= z + zw
	prog += dt * (0.3 if inside else -(0.15 + 0.02 * h))
	zone.position.x = z * TRACK_W
	zone.size.x = zw * TRACK_W
	zone.add_theme_stylebox_override("panel", zone_on if inside else zone_off)
	pip.position.x = pos * TRACK_W - pip.size.x / 2.0
	prog_bar.value = clampf(prog, 0.0, 1.0)
	# in the water: the fish thrashes from side to side and comes closer as the bar fills
	fpos = at + face * lerpf(reach, 2.8, clampf(prog, 0.0, 1.0)) + side * lerpf(-3.6, 3.6, pos)
	fpos.y = 0.14
	shadow.position = fpos + Vector3(0, -0.01, 0)
	shadow.rotation.y = atan2(side.x, side.z) if d > 0.0 else atan2(-side.x, -side.z)
	ring_t -= dt
	if ring_t <= 0.0:
		ring_t = 0.18 + randf() * 0.12
		_ring(fpos + Vector3(randf_range(-0.3, 0.3), 0, randf_range(-0.3, 0.3)), 0.7 + 0.15 * h)
	rod_e = (30.0 if hold else 44.0) + sin(tt * 19.0) * (2.5 if inside else 6.0)
	mon.rotation.x = -0.14 if hold else 0.0
	if hold:
		tick_t -= dt
		if tick_t <= 0.0:
			tick_t = 0.11
			w.sfx.play("reel", -8.0)
	if prog >= 1.0:
		_won()
	elif prog <= 0.0:
		_lost("The line went slack... it got away.")


func _won() -> void:
	gen += 1
	var g := gen
	state = "landing"
	hold = false
	mon.rotation.x = 0.0
	meter.visible = false
	main_btn.disabled = true
	shadow.visible = false
	var kind := str(fish.kind)
	var h := int(fish.get("hard", 1))
	_splash(fpos, kind)
	Input.vibrate_handheld(320 if _legend(kind) else 160)
	var got := {}
	var waited := [false]
	var show := func() -> void:
		if g != gen or not waited[0] or got.is_empty():
			return
		if got.has("error"):
			_failed(str(got.error))
			return
		var info: Dictionary = got.fish
		var wow := "" if _legend(kind) else "WOW! " if h >= 5 else "Whoa! " if h >= 4 else ""
		var a := _art()
		var the: bool = a.get("fish", {}).has(kind) and str(a.fish[kind][1]) == "THE"
		_result(kind, "An old boot..." if kind == "boot" else "%s%s%s!" % [wow, "THE " if the else "", _fname(kind)],
			"It's in your bag. Mr. Fishfish gives a coin for it." if kind == "boot" else "Worth %d coins · in your bag" % int(info.get("worth", 0)),
			_tier(kind, h), _is_new(kind), 0 if kind == "boot" else int(fish.size))
	_call("fish/land", {"ok": true}, func(code: int, d: Variant) -> void:
		if g != gen:
			return
		if code == 200 and d is Dictionary and d.get("kept", false):
			bag.append(d.fish)
			got.fish = d.fish
		else:
			got.error = d.error if d is Dictionary and d.has("error") else "The line snapped! Try again."
		show.call())
	get_tree().create_timer(0.8).timeout.connect(func() -> void:
		waited[0] = true
		show.call())


func _lost(msg: String) -> void:
	if not state in ["wait", "bite", "reel"]:
		return
	gen += 1
	state = "landing"
	hold = false
	_call("fish/land", {"ok": false}, func(_c: int, _d: Variant) -> void: pass)
	w.sfx.play("lose")
	_missed(msg)


func _failed(msg: String) -> void:
	gen += 1
	state = "landing"
	_missed(msg)


## No fish: the words where the hints go, and CAST AGAIN.
func _missed(msg: String) -> void:
	_dangle()
	meter.visible = false
	mon.rotation.x = 0.0
	_idle(msg)
	if state == "idle":
		main_btn.text = "CAST AGAIN"


## The card after a catch.
func _result(kind: String, title: String, text: String, tier: Array, is_new: bool, cm: int) -> void:
	_dangle()
	meter.visible = false
	mon.rotation.x = 0.0
	c_img.texture = _ftex(kind)
	c_tier.text = "  %s  " % tier[0]
	c_tier.add_theme_stylebox_override("normal", _style(Color(tier[1]), 16, 6))
	c_new.visible = is_new
	c_name.text = title
	c_sub.text = text
	c_size.visible = cm > 0
	if cm > 0:
		c_size.text = "0 cm"
		var tw := create_tween()
		tw.tween_interval(0.45)
		tw.tween_method(func(v: float) -> void: c_size.text = ("%d cm!" if cm >= 100 else "%d cm") % int(v), 0.0, float(cm), 0.7).set_ease(Tween.EASE_OUT).set_trans(Tween.TRANS_CUBIC)
	card.visible = true
	card.pivot_offset = card.size / 2.0
	card.scale = Vector2(0.6, 0.6)
	card.modulate.a = 0.0
	var pop := create_tween().set_parallel()
	pop.tween_property(card, "scale", Vector2.ONE, 0.32).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	pop.tween_property(card, "modulate:a", 1.0, 0.15)
	if _legend(kind) or int(fish.get("hard", 1)) >= 3:
		confetti.position = Vector2(ui.size.x / 2.0, ui.size.y * 0.3)
		confetti.amount = 90 if _legend(kind) else 30 + 14 * (int(fish.hard) - 3)
		confetti.restart()
		confetti.emitting = true
	_idle("")
	card.visible = true
	if state == "idle":
		main_btn.text = "CAST AGAIN"
		say.text = ""


# ---------- the scene ----------

func _make_mats() -> void:
	line_mat = StandardMaterial3D.new()
	line_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	line_mat.albedo_color = Color("#2b2620")
	shadow_mat = _flat_mat(_radial([Color(0.02, 0.05, 0.1, 0.75), Color(0.02, 0.05, 0.1, 0.0)], [0.0, 1.0]))


func _flat_mat(t: Texture2D) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.cull_mode = BaseMaterial3D.CULL_DISABLED
	m.albedo_texture = t
	return m


func _radial(cols: Array, offs: Array) -> GradientTexture2D:
	var g := Gradient.new()
	g.offsets = PackedFloat32Array(offs)
	g.colors = PackedColorArray(cols)
	var t := GradientTexture2D.new()
	t.gradient = g
	t.fill = GradientTexture2D.FILL_RADIAL
	t.fill_from = Vector2(0.5, 0.5)
	t.fill_to = Vector2(1.0, 0.5)
	t.width = 64
	t.height = 64
	return t


func _make_scene() -> void:
	props = Node3D.new()
	w.add_child(props)
	var me: Dictionary = w.plots[w.mine].m if w.mine >= 0 else {"id": "me", "color": "orange"}
	mon = Node3D.new()
	w._monster_parts(mon, int(me.get("monster", absi(hash(str(me.id))))) % 10, Color(str(w.COLORS.get(str(me.get("color", "orange")), "#ff6b3d"))))
	mon.scale = Vector3.ONE * 1.7
	props.add_child(mon)
	rod = Node3D.new()
	props.add_child(rod)
	var pole := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = 0.018
	cm.bottom_radius = 0.045
	cm.height = ROD
	cm.radial_segments = 6
	cm.rings = 1
	pole.mesh = cm
	pole.material_override = w.mats.trunk
	pole.position = Vector3(0, ROD / 2.0, 0)
	rod.add_child(pole)
	bob = Node3D.new()
	var red: StandardMaterial3D = w._mat("#e5383b", "plain", 0.4)
	for part in [[0.14, red, 0.0], [0.08, w.mats.white, 0.12]]:
		var mi := MeshInstance3D.new()
		var sm := SphereMesh.new()
		sm.radius = part[0]
		sm.height = part[0] * 2.0
		sm.radial_segments = 12
		sm.rings = 6
		mi.mesh = sm
		mi.material_override = part[1]
		mi.position.y = part[2]
		bob.add_child(mi)
	props.add_child(bob)
	var lm := MeshInstance3D.new()
	line = ImmediateMesh.new()
	lm.mesh = line
	lm.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF # v1.13: effects don't cast shadows
	props.add_child(lm)
	shadow = MeshInstance3D.new()
	var pm := PlaneMesh.new()
	pm.size = Vector2(0.9, 1.9) # long along its z: a fish seen from above
	shadow.mesh = pm
	shadow.material_override = shadow_mat
	shadow.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	shadow.visible = false
	props.add_child(shadow)
	var ring_tex := _radial([Color(1, 1, 1, 0), Color(1, 1, 1, 0), Color(1, 1, 1, 0.95), Color(1, 1, 1, 0)], [0.0, 0.6, 0.8, 1.0])
	for i in 10:
		var r := MeshInstance3D.new()
		var rp := PlaneMesh.new()
		rp.size = Vector2.ONE
		r.mesh = rp
		r.material_override = _flat_mat(ring_tex)
		r.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		r.visible = false
		props.add_child(r)
		rings.append(r)
	alert = w._label3d("!", 160, Color("#ffd34d"))
	alert.pixel_size = 0.008
	alert.outline_size = 40
	alert.no_depth_test = true
	alert.visible = false
	props.add_child(alert)
	leap = Sprite3D.new()
	leap.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	leap.shaded = false
	leap.no_depth_test = true
	leap.pixel_size = 0.0045
	leap.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	leap.visible = false
	props.add_child(leap)
	drops = CPUParticles3D.new()
	var dm := SphereMesh.new()
	dm.radius = 0.06
	dm.height = 0.12
	dm.radial_segments = 6
	dm.rings = 3
	drops.mesh = dm
	var dmat := StandardMaterial3D.new()
	dmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	dmat.albedo_color = Color("#d9f3ff")
	drops.material_override = dmat
	drops.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	drops.emitting = false
	drops.one_shot = true
	drops.explosiveness = 1.0
	drops.amount = 36
	drops.lifetime = 1.0
	drops.direction = Vector3.UP
	drops.spread = 38.0
	drops.initial_velocity_min = 4.0
	drops.initial_velocity_max = 8.5
	drops.gravity = Vector3(0, -16, 0)
	drops.scale_amount_min = 0.6
	drops.scale_amount_max = 1.6
	props.add_child(drops)


## The float hangs from the rod's tip.
func _dangle() -> void:
	bob_t = -1.0
	bob_dip = 0.0
	if bob:
		bob.visible = true
		shadow.visible = false
		alert.visible = false
		bob.position = _tip() + Vector3(0, -0.75, 0)


func _tip() -> Vector3:
	var e := deg_to_rad(rod_e)
	return rod.position + (face * cos(e) + Vector3.UP * sin(e)).normalized() * ROD


func _dip(depth: float, secs: float) -> void:
	var tw := create_tween()
	tw.tween_property(self, "bob_dip", -depth, secs * 0.4).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
	tw.tween_property(self, "bob_dip", 0.0, secs).set_trans(Tween.TRANS_SINE)


func _ring(p: Vector3, k: float) -> void:
	if rings.is_empty():
		return
	var r: MeshInstance3D = rings[ring_i]
	ring_i = (ring_i + 1) % rings.size()
	var m: StandardMaterial3D = r.material_override
	r.visible = true
	r.position = Vector3(p.x, 0.135, p.z)
	r.scale = Vector3.ONE * 0.4
	m.albedo_color.a = 0.95
	var tw := create_tween().set_parallel()
	tw.tween_property(r, "scale", Vector3.ONE * 2.4 * k, 0.65).set_ease(Tween.EASE_OUT).set_trans(Tween.TRANS_CUBIC)
	tw.tween_property(m, "albedo_color:a", 0.0, 0.65)
	tw.chain().tween_callback(func() -> void: r.visible = false)


## The fish bursts out of the water and leaps at the camera, with a splash, a flash and a shake.
func _splash(p: Vector3, kind: String) -> void:
	drops.position = Vector3(p.x, 0.15, p.z)
	drops.restart()
	drops.emitting = true
	for i in 3:
		get_tree().create_timer(i * 0.14).timeout.connect(_ring.bind(p, 1.6 + i * 0.5))
	w.trauma = maxf(w.trauma, 0.55 if _legend(kind) else 0.4)
	w.sfx.play("splash")
	flash.color.a = 0.75
	create_tween().tween_property(flash, "color:a", 0.0, 0.4)
	leap.texture = _ftex(kind)
	leap.visible = true
	leap.position = p
	leap.scale = Vector3.ONE * 0.5
	var cam: Camera3D = w.cam
	var end := cam.global_position - cam.global_transform.basis.z * 3.2 + cam.global_transform.basis.y * 0.4
	var top := p.lerp(end, 0.5) + Vector3(0, 2.6, 0)
	var tw := create_tween().set_parallel()
	tw.tween_method(func(k: float) -> void:
		leap.position = p.lerp(top, k).lerp(top.lerp(end, k), k), 0.0, 1.0, 0.75).set_trans(Tween.TRANS_SINE)
	tw.tween_property(leap, "scale", Vector3.ONE * 1.1, 0.75)
	tw.chain().tween_property(leap, "modulate:a", 0.0, 0.25)
	tw.chain().tween_callback(func() -> void:
		leap.visible = false
		leap.modulate.a = 1.0)


func _process(delta: float) -> void:
	if ffn and ffn.visible: # Mr. Fishfish sways about while he waits
		var t := Time.get_ticks_msec() * 0.001
		ffn.position.y = float(ffn.get_meta("y", 0.0)) + absf(sin(t * 2.2)) * 0.08
		ffn.rotation.z = sin(t * 1.1) * 0.06
	if not on:
		return
	if state == "reel":
		_reel_step(delta)
	var e := deg_to_rad(rod_e)
	var dir := (face * cos(e) + Vector3.UP * sin(e)).normalized()
	rod.basis = w._up_to(dir)
	var tip := rod.position + dir * ROD
	if bob_t >= 0.0: # the float flies out in an arc
		bob_t += delta
		var k := minf(bob_t / 0.55, 1.0)
		bob.position = bob_from.lerp(bob_land, k) + Vector3(0, 3.4 * k * (1.0 - k), 0)
		if k >= 1.0:
			bob_t = -1.0
			_float_landed()
	elif state in ["casting", "wait", "bite"] and landed:
		var t2 := Time.get_ticks_msec() * 0.001
		var shake := sin(t2 * 40.0) * 0.06 if state == "bite" else 0.0
		bob.position = bob_land + Vector3(shake, sin(t2 * 3.0) * 0.02 + bob_dip, 0)
		if state == "bite":
			alert.position = bob.position + Vector3(0, 1.4 + absf(sin(t2 * 9.0)) * 0.15, 0)
			ring_t -= delta
			if ring_t <= 0.0:
				ring_t = 0.24
				_ring(bob_land, 1.0)
	elif state in ["idle", "over", "landing"]:
		bob.position = bob.position.lerp(tip + Vector3(0, -0.75, 0), 1.0 - exp(-12.0 * delta))
	if state == "wait" and not lurk.is_empty(): # a dark shape swims up to the float
		lurk.t += delta
		var k2 := clampf(lurk.t / float(lurk.dur), 0.0, 1.0)
		var sk := k2 * k2 * (3.0 - 2.0 * k2)
		var to := bob_land + face * 0.35
		var p0: Vector3 = lurk.from
		var p := p0.lerp(to, sk) + side * sin(k2 * 9.0) * 0.25 * (1.0 - k2)
		var dv := to - p0
		shadow.position = Vector3(p.x, 0.13, p.z)
		shadow.rotation.y = atan2(dv.x, dv.z)
		shadow_mat.albedo_color.a = minf(1.0, k2 * 2.5) * 0.8
	# the line: a sagging curve from the tip, taut while a fish pulls
	var end := fpos if state == "reel" else bob.position + Vector3(0, 0.12, 0)
	var sag := 0.04 if state == "reel" else (0.0 if bob_t < 0.0 and not landed and state != "casting" else 0.5)
	line.clear_surfaces()
	line.surface_begin(Mesh.PRIMITIVE_LINE_STRIP, line_mat)
	for i in 13:
		var s := i / 12.0
		line.surface_add_vertex(tip.lerp(end, s) - Vector3(0, sag * 4.0 * s * (1.0 - s), 0))
	line.surface_end()


# ---------- Mr. Fishfish: his picture from the app (cave-home.js FISHFISH) built up from round parts like the monsters ----------

func _make_ff() -> void:
	var parts := Node3D.new()
	var body: StandardMaterial3D = w._mat("#3fb6c8", "plain", 0.6)
	var fin: StandardMaterial3D = w._mat("#2a93a4", "plain", 0.6)
	var straw: StandardMaterial3D = w._mat("#e9c46a", "plain", 0.9)
	var red: StandardMaterial3D = w._mat("#e8583e", "plain", 0.6)
	var eyes := {}
	var c := Vector3(0, 0.478, 0) # his body: x 24-76, y 26-92 in a 100x100 picture, 0.0145 m a unit (main.gd MK)
	var h := Vector3(0.377, 0.478, 0.33)
	w._mp(parts, "sph", body, w._xf(c, h * 2.0))
	w._on(parts, "sph", w._mat("#c9f1f5", "plain", 0.6), w._surf(c, h, 0, 0.27), Vector3(0.46, 0.22, 0.07)) # pale belly
	for sd in [-1.0, 1.0]:
		w._mp(parts, "cone", fin, w._xf(Vector3(sd * 0.47, 0.55, 0), Vector3(0.17, 0.26, 0.06), Vector3(0, 0, -sd * 100.0)))
		w._eye(eyes, w._surf(c, h, sd * 0.145, 0.64), 0.1, 0.05)
		w._mp(parts, "cone", w._mat("#ff9f43", "plain", 0.6), w._xf(Vector3(sd * 0.24, 0.04, 0.06), Vector3(0.15, 0.09, 0.15)))
	w._on(parts, "sph_lo", red, w._surf(c, h, 0, 0.385), Vector3(0.17, 0.07, 0.03)) # his red smile
	w._mp(parts, "cyl", straw, w._xf(Vector3(0, 0.96, 0), Vector3(1.05, 0.035, 0.92))) # the straw hat
	w._mp(parts, "box2.4", w._mat("#f2d68a", "plain", 0.9), w._xf(Vector3(0, 1.08, 0), Vector3(0.52, 0.3, 0.48)))
	w._mp(parts, "cyl", red, w._xf(Vector3(0, 0.99, 0), Vector3(0.55, 0.07, 0.51)))
	w._mp(parts, "cyl", w._mat("#9aa8b8", "plain", 0.4), w._xf(Vector3(0.56, 0.16, 0.1), Vector3(0.26, 0.29, 0.26))) # his bucket
	ffn = Node3D.new()
	ffn.add_child(w._bake(parts))
	for y in eyes:
		var e: MeshInstance3D = w._bake(eyes[y])
		e.position.y = y
		ffn.add_child(e)
	ffn.scale = Vector3.ONE * 1.7
	var l: Label3D = w._label3d("MR. FISHFISH · BUYS FISH", 40, Color("#ffd34d"))
	l.pixel_size = 0.004
	l.position = Vector3(0, 1.5, 0)
	ffn.add_child(l)
	w.add_child(ffn)


# ---------- the Bag and coins ----------

func _counts() -> void:
	if coin_label:
		coin_label.text = _num(coins)
	if bag_btn:
		bag_btn.text = "BAG %d" % bag.size() if bag.size() > 0 else "BAG"
	if bag_line:
		bag_line.text = "BAG %d/%d" % [bag.size(), bag_max]


func _num(n: int) -> String:
	var s := str(absi(n))
	var out := ""
	while s.length() > 3:
		out = "," + s.substr(s.length() - 3) + out
		s = s.substr(0, s.length() - 3)
	return ("-" if n < 0 else "") + s + out


func _clock(ms: float) -> String:
	var t := Time.get_datetime_dict_from_unix_time(int(ms / 1000.0) + 8 * 3600)
	var hr: int = t.hour % 12
	return "%d:%02d %s" % [12 if hr == 0 else hr, t.minute, "PM" if t.hour >= 12 else "AM"]


func _sgday(ms: float) -> int:
	return int((ms / 1000.0 + 8 * 3600) / 86400.0)


func _ff_line() -> String:
	if ff.is_empty():
		return "Mr. Fishfish buys fish when he visits the Lake."
	var want := _fname(str(ff.get("wants", ""))).to_lower()
	if ff.get("allDay", false) and w.built.has("harbor"):
		return "Mr. Fishfish lives at the harbor now and buys fish all day. Today he pays double for %s." % want
	if _ff_here():
		return "Mr. Fishfish is at the Lake until %s. Today he pays double for %s." % [_clock(float(ff.until)), want]
	return "Mr. Fishfish is next at the Lake at %s%s (12-2 pm and 7-10 pm every day)." % [_clock(float(ff.from)), " tomorrow" if _sgday(float(ff.from)) != _sgday(_now()) else ""]


func _veg_line() -> String:
	var want := _fname(str(veg.get("wants", ""))).to_lower()
	if _veg_here():
		return ("Mr. Veggie is in the farm yard all day. Today he pays double for %s." % want) if veg.get("allDay", false) else ("Mr. Veggie is in the farm yard until %s. Today he pays double for %s." % [_clock(float(veg.until)), want])
	if veg.has("from"):
		return "Mr. Veggie buys crops. He's next in the farm yard at %s%s (8-10 am and 5-7 pm every day)." % [_clock(float(veg.from)), " tomorrow" if _sgday(float(veg.from)) != _sgday(_now()) else ""]
	return "Mr. Veggie buys crops in the farm yard."


## Stars for how good a crop came out (the app shows "★", which the game font doesn't have).
func _stars(n: int, px: int) -> HBoxContainer:
	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	row.add_theme_constant_override("separation", 2)
	row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	if not texs.has("_star"):
		texs["_star"] = _svg(STAR, 20, 20, 4.0)
	for i in n:
		var t := TextureRect.new()
		t.texture = texs["_star"]
		t.custom_minimum_size = Vector2(px, px)
		t.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		t.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
		t.mouse_filter = Control.MOUSE_FILTER_IGNORE
		row.add_child(t)
	return row


func open_bag() -> void:
	if bag_panel == null:
		_make_bag()
	bag_panel.visible = true
	w.picker.visible = false
	if on:
		card.visible = false
	_render_bag()
	if w.api_tok != "" and (_ff_stale() or _veg_stale()):
		_refresh_state(_render_bag)
	w.sfx.play("click")


func _plain_ids() -> Array: # "sell all" leaves legendary fish alone, so one can't go by accident
	var ids: Array = []
	for f in bag:
		if not f.get("crop", false) and not _legend(str(f.kind)):
			ids.append(str(f.id))
	return ids


func _render_bag() -> void:
	_counts()
	if bag_panel == null or not bag_panel.visible:
		return
	var here := _ff_here()
	var vh := _veg_here()
	var crops := bag.filter(func(f: Dictionary) -> bool: return f.get("crop", false))
	var farm_on: bool = w.built.has("farm") or not crops.is_empty()
	bag_title.text = "BAG · %d/%d" % [bag.size(), bag_max]
	bag_note.text = _ff_line() + ("\n" + _veg_line() if farm_on else "")
	for c in bag_rows.get_children():
		c.queue_free()
	if bag.is_empty():
		bag_rows.add_child(w._text("Nothing yet. Fish at the Lake, or grow crops on the farm." if farm_on else "No fish yet. Tap the Lake to fish.", 24))
		var go: Button = w._btn("GO FISHING", Color("#7ee0a1"), 24)
		go.custom_minimum_size = Vector2(0, 76)
		go.pressed.connect(func() -> void:
			bag_panel.visible = false
			open("pond"))
		bag_rows.add_child(go)
	var sorted := bag.duplicate()
	sorted.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return float(a.get("worth", 0)) > float(b.get("worth", 0)))
	for f in sorted:
		bag_rows.add_child(_row(f, vh if f.get("crop", false) else here))
	var plain := _plain_ids()
	var fishes := bag.filter(func(f: Dictionary) -> bool: return not f.get("crop", false))
	var sum := 0
	for f in bag:
		if str(f.id) in plain:
			sum += int(f.get("worth", 0))
	sell_all.visible = here and plain.size() > 1
	sell_all.disabled = false
	sell_all.text = "SELL ALL %d%s FISH FOR %d COINS" % [plain.size(), " (NOT THE LEGENDARY)" if plain.size() < fishes.size() else "", sum]
	var csum := 0
	for f in crops:
		csum += int(f.get("worth", 0))
	sell_crops.visible = vh and crops.size() > 1
	sell_crops.disabled = false
	sell_crops.text = "SELL ALL %d CROPS FOR %d COINS" % [crops.size(), csum]


func _row(f: Dictionary, here: bool) -> Control:
	var r := HBoxContainer.new()
	r.add_theme_constant_override("separation", 12)
	var ic := TextureRect.new()
	ic.texture = _ftex(str(f.kind))
	ic.custom_minimum_size = Vector2(110, 66)
	ic.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	ic.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	r.add_child(ic)
	var col := VBoxContainer.new()
	col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	col.alignment = BoxContainer.ALIGNMENT_CENTER
	var crop: bool = f.get("crop", false)
	var nm: Label = w._text(_fname(str(f.kind)), 26, Color("#ffd34d") if _legend(str(f.kind)) else Color.WHITE)
	nm.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	if crop: # its stars beside the name
		var top := HBoxContainer.new()
		top.add_theme_constant_override("separation", 8)
		top.add_child(nm)
		top.add_child(_stars(int(f.size), 24))
		col.add_child(top)
	else:
		col.add_child(nm)
	var det := ("%d coins" % int(f.get("worth", 0))) if crop else (("" if str(f.kind) == "boot" else "%d cm · " % int(f.size)) + "%d coins" % int(f.get("worth", 0)))
	var dl: Label = w._text(det, 20, Color("#cfeefb"))
	dl.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	col.add_child(dl)
	r.add_child(col)
	if here: # here: whoever buys this one (Mr. Fishfish for fish, Mr. Veggie for crops) is about
		var b: Button = w._btn("SELL +%d" % int(f.get("worth", 0)), Color("#7ee0a1"), 20)
		b.custom_minimum_size = Vector2(150, 64)
		b.pressed.connect(func() -> void: _sell([str(f.id)], b, crop))
		r.add_child(b)
	return r


func _sell(ids: Array, btn: Button, crops := false) -> void:
	if ids.is_empty():
		return
	if btn:
		btn.disabled = true
	_call("farm/sell" if crops else "fish/sell", {"ids": ids}, func(code: int, d: Variant) -> void:
		if code != 200 or not (d is Dictionary):
			if btn and is_instance_valid(btn):
				btn.disabled = false
			_toast(d.error if d is Dictionary and d.has("error") else "Couldn't sell right now. Try again.")
			return
		bag = bag.filter(func(f: Dictionary) -> bool: return not (str(f.id) in ids))
		_earn(int(d.get("won", 0)))
		var sold := int(d.get("sold", 0))
		if crops:
			_toast("Mr. Veggie paid %d coins for %s." % [int(d.get("won", 0)), "your crop" if sold == 1 else "%d crops" % sold])
		else:
			_toast("Mr. Fishfish paid %d coins for %s." % [int(d.get("won", 0)), "your fish" if sold == 1 else "%d fish" % sold])
		_render_bag()
		if on and state == "over":
			_idle("Cast your line."))


func _earn(n: int) -> void: # n < 0: spent (seeds)
	coins += n
	_counts()
	if n > 0:
		w.sfx.play("coin")
	coin_pill.pivot_offset = coin_pill.size / 2.0
	coin_pill.scale = Vector2(1.25, 1.25) if n > 0 else Vector2(0.85, 0.85)
	create_tween().tween_property(coin_pill, "scale", Vector2.ONE, 0.3).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	var plus: Label = w._text("%+d" % n, 30, Color("#ffd34d") if n > 0 else Color("#ff9a8a"))
	plus.position = coin_pill.position + Vector2(coin_pill.size.x + 8, 4)
	w.hud.add_child(plus)
	var tw := create_tween().set_parallel()
	tw.tween_property(plus, "position:y", plus.position.y - 46, 0.9).set_ease(Tween.EASE_OUT)
	tw.tween_property(plus, "modulate:a", 0.0, 0.9).set_delay(0.3)
	tw.chain().tween_callback(plus.queue_free)


func _toast(t: String) -> void:
	toast.text = t
	toast.modulate.a = 1.0
	var tw := create_tween()
	tw.tween_interval(2.4)
	tw.tween_property(toast, "modulate:a", 0.0, 0.4)


# ---------- HUD pieces ----------

func _style(bg: Color, radius: int, margin: int, border := 4) -> StyleBoxFlat:
	var s := StyleBoxFlat.new()
	s.bg_color = bg
	s.border_color = Color("#3d2410")
	s.set_border_width_all(border)
	s.set_corner_radius_all(radius)
	s.set_content_margin_all(margin)
	return s


func _tint(b: Button, col: Color) -> void:
	for st in ["normal", "hover", "pressed", "focus"]:
		var sb: StyleBoxFlat = b.get_theme_stylebox(st).duplicate()
		sb.bg_color = col if st != "pressed" else col.darkened(0.12)
		b.add_theme_stylebox_override(st, sb)


func _make_ui(hud: Control) -> void:
	ui = Control.new()
	ui.set_anchors_preset(Control.PRESET_FULL_RECT)
	ui.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ui.visible = false
	hud.add_child(ui)
	flash = ColorRect.new()
	flash.set_anchors_preset(Control.PRESET_FULL_RECT)
	flash.color = Color(1, 1, 1, 0)
	flash.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ui.add_child(flash)
	bag_line = w._text("BAG 0/24", 24, Color("#ffd34d"))
	w._place(ui, bag_line, Control.PRESET_CENTER_TOP, Vector2(-200, 92), Vector2(400, 34))
	say = w._text("", 36)
	say.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	w._place(ui, say, Control.PRESET_CENTER_BOTTOM, Vector2(-350, -372), Vector2(700, 92))
	sub = w._text("", 22, Color("#cfeefb"))
	sub.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	w._place(ui, sub, Control.PRESET_CENTER_BOTTOM, Vector2(-350, -284), Vector2(700, 60))
	# the reel meter: keep the fish inside the green band
	meter = Control.new()
	meter.mouse_filter = Control.MOUSE_FILTER_IGNORE
	w._place(ui, meter, Control.PRESET_CENTER_BOTTOM, Vector2(-TRACK_W / 2.0, -222), Vector2(TRACK_W, 40))
	var track := Panel.new()
	track.add_theme_stylebox_override("panel", _style(Color(0.1, 0.2, 0.3, 0.85), 14, 0))
	track.size = Vector2(TRACK_W, 40)
	track.mouse_filter = Control.MOUSE_FILTER_IGNORE
	meter.add_child(track)
	zone_off = _style(Color("#3fae64"), 12, 0, 3)
	zone_on = _style(Color("#8dffb0"), 12, 0, 3)
	zone_on.border_color = Color.WHITE
	zone = Panel.new()
	zone.add_theme_stylebox_override("panel", zone_off)
	zone.size = Vector2(150, 40)
	zone.mouse_filter = Control.MOUSE_FILTER_IGNORE
	meter.add_child(zone)
	pip = TextureRect.new()
	pip.texture = _svg(FISH_SHAPE % ["#1d2b3a", "#1d2b3a"], 100, 60, 1.0)
	pip.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	pip.size = Vector2(58, 35)
	pip.position.y = 2.5
	pip.mouse_filter = Control.MOUSE_FILTER_IGNORE
	meter.add_child(pip)
	prog_bar = ProgressBar.new()
	prog_bar.show_percentage = false
	prog_bar.max_value = 1.0
	prog_bar.step = 0.0
	prog_bar.position = Vector2(0, 48)
	prog_bar.size = Vector2(TRACK_W, 18)
	prog_bar.add_theme_stylebox_override("background", _style(Color(0.16, 0.1, 0.04, 0.85), 9, 0, 3))
	var fill := _style(Color("#ffd34d"), 9, 0, 0)
	prog_bar.add_theme_stylebox_override("fill", fill)
	prog_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	meter.add_child(prog_bar)
	meter.visible = false
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 12)
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	w._place(ui, row, Control.PRESET_CENTER_BOTTOM, Vector2(-300, -140), Vector2(600, 124))
	var x: Button = w._btn("X", Color.WHITE, 30)
	x.custom_minimum_size = Vector2(96, 104)
	x.pressed.connect(close)
	row.add_child(x)
	main_btn = w._btn("CAST", Color("#7ee0a1"), 34)
	main_btn.custom_minimum_size = Vector2(380, 124)
	main_btn.button_down.connect(_press)
	main_btn.button_up.connect(func() -> void: hold = false)
	row.add_child(main_btn)
	# the card after a catch
	card = PanelContainer.new()
	card.add_theme_stylebox_override("panel", _style(Color("#fff6e0"), 28, 22, 6))
	w._place(ui, card, Control.PRESET_CENTER, Vector2(-280, -360), Vector2(560, 470))
	var v := VBoxContainer.new()
	v.alignment = BoxContainer.ALIGNMENT_CENTER
	v.add_theme_constant_override("separation", 6)
	card.add_child(v)
	var tags := HBoxContainer.new()
	tags.alignment = BoxContainer.ALIGNMENT_CENTER
	tags.add_theme_constant_override("separation", 10)
	v.add_child(tags)
	c_tier = w._text("COMMON", 24)
	tags.add_child(c_tier)
	c_new = w._text("  NEW!  ", 24)
	c_new.add_theme_stylebox_override("normal", _style(Color("#ff4d6d"), 16, 6))
	tags.add_child(c_new)
	c_img = TextureRect.new()
	c_img.custom_minimum_size = Vector2(400, 220)
	c_img.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	c_img.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	v.add_child(c_img)
	c_name = _dark("", 36)
	v.add_child(c_name)
	c_size = w._text("", 50, Color("#ffd34d"))
	v.add_child(c_size)
	c_sub = _dark("", 22)
	v.add_child(c_sub)
	card.visible = false
	confetti = CPUParticles2D.new()
	confetti.emitting = false
	confetti.one_shot = true
	confetti.explosiveness = 0.85
	confetti.lifetime = 2.6
	confetti.direction = Vector2(0, -1)
	confetti.spread = 75.0
	confetti.initial_velocity_min = 420.0
	confetti.initial_velocity_max = 820.0
	confetti.gravity = Vector2(0, 900)
	confetti.angular_velocity_min = -540.0
	confetti.angular_velocity_max = 540.0
	confetti.scale_amount_min = 9.0
	confetti.scale_amount_max = 16.0
	var cg := Gradient.new()
	cg.offsets = PackedFloat32Array([0.0, 0.2, 0.4, 0.6, 0.8, 1.0])
	cg.colors = PackedColorArray([Color("#ffd34d"), Color("#ff6b7d"), Color("#5fd38a"), Color("#4d9be8"), Color("#b388ff"), Color.WHITE])
	confetti.color_initial_ramp = cg
	ui.add_child(confetti)


func _dark(t: String, size: int) -> Label: # text on the cream card
	var l := Label.new()
	l.text = t
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", Color("#3d2410"))
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return l


func _make_bag() -> void:
	bag_panel = PanelContainer.new()
	bag_panel.add_theme_stylebox_override("panel", _style(Color(0.16, 0.1, 0.04), 24, 18, 5))
	w._place(w.hud, bag_panel, Control.PRESET_CENTER, Vector2(-320, -330), Vector2(640, 660))
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 12)
	bag_panel.add_child(v)
	var top := HBoxContainer.new()
	bag_title = w._text("BAG", 34)
	bag_title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	bag_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	top.add_child(bag_title)
	var x: Button = w._btn("X", Color.WHITE, 26)
	x.custom_minimum_size = Vector2(80, 72)
	x.pressed.connect(func() -> void: bag_panel.visible = false)
	top.add_child(x)
	v.add_child(top)
	bag_note = w._text("", 21, Color("#ffd34d"))
	bag_note.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	bag_note.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	v.add_child(bag_note)
	var sc := ScrollContainer.new()
	sc.size_flags_vertical = Control.SIZE_EXPAND_FILL
	sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	v.add_child(sc)
	bag_rows = VBoxContainer.new()
	bag_rows.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	bag_rows.add_theme_constant_override("separation", 8)
	sc.add_child(bag_rows)
	sell_all = w._btn("SELL ALL", Color("#7ee0a1"), 22)
	sell_all.custom_minimum_size = Vector2(0, 80)
	sell_all.pressed.connect(func() -> void: _sell(_plain_ids(), sell_all))
	v.add_child(sell_all)
	sell_crops = w._btn("SELL ALL CROPS", Color("#c5f27a"), 22)
	sell_crops.custom_minimum_size = Vector2(0, 80)
	sell_crops.pressed.connect(func() -> void: _sell(bag.filter(func(f: Dictionary) -> bool: return f.get("crop", false)).map(func(f: Dictionary) -> String: return str(f.id)), sell_crops, true))
	v.add_child(sell_crops)
	bag_panel.visible = false
