## Siege, Godot trial: a practice raid on a cave-mate's house. Drag to aim, hold FIRE, let go.
## Nothing is saved: no coins, no ammo, no raid on the server. The house comes from GET /api/siege/house?pid=...
extends Node2D

const GROUND := 800.0
const PLOT_X0 := 900.0 # the target plot's left edge; the plot is 600 wide, like the web version
const PLOT_W := 600.0
const CANNON := Vector2(250, GROUND - 46) # the barrel's pivot
const MIN_SPEED := 380.0
const MAX_SPEED := 1420.0
const STARTER := {"mon": {"x": 300, "y": 22}, "pieces": [
	{"id": "s1", "m": "wood", "s": "b", "x": 256, "y": 22, "a": 0}, {"id": "s2", "m": "wood", "s": "b", "x": 256, "y": 66, "a": 0},
	{"id": "s3", "m": "wood", "s": "b", "x": 344, "y": 22, "a": 0}, {"id": "s4", "m": "wood", "s": "b", "x": 344, "y": 66, "a": 0},
	{"id": "s5", "m": "glass", "s": "b", "x": 300, "y": 66, "a": 0}, {"id": "s6", "m": "wood", "s": "p", "x": 300, "y": 99, "a": 0},
	{"id": "s7", "m": "wood", "s": "t", "x": 300, "y": 135, "a": 0}, {"id": "s8", "m": "stone", "s": "b", "x": 300, "y": 22, "a": 0}]}

var house: Dictionary = STARTER
var owner_name := ""
var owner_color := Color("#7c5cff")
var pieces: Array[Piece] = []
var mon: Piece
var balls: Array[Ball] = []
var follow: Ball
var down := 0
var ouches := 0
var shots := 0
var angle := deg_to_rad(-35.0)
var power := 0.0
var charging := false
var charge_t := 0.0
var dragging := false
var ammo := "iron"
var cam_mode := "intro"
var cam_hold := 0.0
var last_hit := Vector2.INF
var autotest := false
var reduce_motion := false

# feel: trauma shake on the camera, one owner for game speed (hit-stop and slow motion)
var trauma := 0.0
var _shake_t := 0.0
var _last_us := 0
var _speed_until := 0
var _ouch_at := 0

var world: Node2D
var fx: Fx
var cannon: Cannon
var aim: Aim
var cam: Camera2D
var sfx: Sfx
var hud: Control
var title: Label
var sub: Label
var score: Label
var hint: Label
var ang_label: Label
var ammo_slots: Dictionary = {} # kind -> AmmoSlot
var fire_btn: Button
var power_bar: PowerBar


func _ready() -> void:
	autotest = "--autotest" in OS.get_cmdline_user_args()
	sfx = Sfx.new()
	add_child(sfx)
	var back := Backdrop.new()
	back.z_index = -10
	add_child(back)
	var clouds := Clouds.new()
	clouds.z_index = -9
	add_child(clouds)
	var ground := StaticBody2D.new()
	var gs := CollisionShape2D.new()
	var gr := RectangleShape2D.new()
	gr.size = Vector2(8000, 400)
	gs.shape = gr
	ground.position = Vector2(800, GROUND + 200)
	ground.add_child(gs)
	var gm := PhysicsMaterial.new()
	gm.friction = 0.9
	ground.physics_material_override = gm
	add_child(ground)
	world = Node2D.new()
	add_child(world)
	cannon = Cannon.new()
	cannon.game = self
	add_child(cannon)
	aim = Aim.new()
	aim.game = self
	add_child(aim)
	fx = Fx.new()
	fx.game = self
	fx.z_index = 5
	add_child(fx)
	cam = Camera2D.new()
	cam.position = Vector2(PLOT_X0 + PLOT_W / 2, GROUND - 260)
	cam.zoom = Vector2(1.35, 1.35)
	add_child(cam)
	cam.make_current()
	_build_hud()
	if OS.has_feature("web"):
		reduce_motion = bool(JavaScriptBridge.eval("matchMedia('(prefers-reduced-motion: reduce)').matches", true))
		_load_house()
	else:
		var hf := ""
		for arg in OS.get_cmdline_user_args():
			if arg.begins_with("--house="):
				hf = arg.substr(8)
		if hf != "":
			_got_house(200, FileAccess.get_file_as_string(hf))
		else:
			_start("Practice house")


# ---------- the house ----------

func _load_house() -> void:
	title.text = "LOADING THE HOUSE…"
	var origin := str(JavaScriptBridge.eval("location.origin", true))
	var token := str(JavaScriptBridge.eval("localStorage.getItem('clockout.token')||''", true))
	var pid := str(JavaScriptBridge.eval("new URLSearchParams(location.search).get('pid')||''", true))
	if token == "" or pid == "":
		_start("Practice house", "Log in to the app first to raid a friend's house.")
		return
	var req := HTTPRequest.new()
	add_child(req)
	req.request_completed.connect(func(result: int, code: int, _h: PackedStringArray, body: PackedByteArray) -> void:
		req.queue_free()
		_got_house(code if result == HTTPRequest.RESULT_SUCCESS else 0, body.get_string_from_utf8()))
	req.request(origin + "/api/siege/house?pid=" + pid.uri_encode(), ["Authorization: Bearer " + token])


func _got_house(code: int, text: String) -> void:
	var d: Variant = JSON.parse_string(text)
	if code != 200 or typeof(d) != TYPE_DICTIONARY:
		_start("Practice house", "Couldn't load their house, so here's a practice one.")
		return
	var o: Dictionary = d.get("owner") if typeof(d.get("owner")) == TYPE_DICTIONARY else {}
	if o.has("color"):
		owner_color = Color.from_string(str(o.color), owner_color)
	var h: Variant = d.get("house")
	if typeof(h) == TYPE_DICTIONARY and typeof(h.get("pieces")) == TYPE_ARRAY:
		house = h
		_start("%s's house" % str(o.get("name", "Their")))
	else:
		_start("Practice house", "%s hasn't built a house yet, so here's a practice one." % str(o.get("name", "They")))


func _start(name: String, note := "") -> void:
	owner_name = name
	title.text = name.to_upper()
	_build_house()
	_say(note if note != "" else "Drag to aim · hold FIRE, let go to shoot")
	cam_mode = "intro"
	cam_hold = 1.4
	if autotest:
		_autotest()


func _build_house() -> void:
	for p in pieces:
		if is_instance_valid(p):
			p.queue_free()
	pieces.clear()
	if is_instance_valid(mon):
		mon.queue_free()
	for b in balls.duplicate():
		drop_ball(b)
	down = 0
	ouches = 0
	_score()
	for pc in house.get("pieces", []):
		if typeof(pc) != TYPE_DICTIONARY:
			continue
		var p := Piece.make(pc, Vector2(PLOT_X0 + float(pc.get("x", 0)), GROUND - float(pc.get("y", 0))), self)
		world.add_child(p)
		p.sleeping = true # a house stands until something hits it
		pieces.append(p)
	var m: Dictionary = house.get("mon", {"x": 300, "y": 22})
	mon = Piece.make_mon(Vector2(PLOT_X0 + float(m.get("x", 300)), GROUND - float(m.get("y", 22))), owner_color, self)
	world.add_child(mon)
	mon.sleeping = true
	var order: Array = pieces.duplicate()
	order.sort_custom(func(a: Piece, b: Piece) -> bool: return a.position.y > b.position.y) # bottom up
	order.append(mon)
	for n in order.size():
		var p: Piece = order[n]
		p.pop = 0.0
		var tw := p.create_tween()
		tw.tween_interval(0.25 + n * 0.045)
		tw.tween_property(p, "pop", 1.0, 0.28).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)


# ---------- aiming and firing ----------

func _unhandled_input(e: InputEvent) -> void:
	if e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT:
		dragging = e.pressed
		if e.pressed:
			_aim_at(get_global_mouse_position())
	elif e is InputEventMouseMotion and dragging:
		_aim_at(get_global_mouse_position())
	elif e is InputEventKey and not e.echo:
		if e.keycode == KEY_SPACE:
			if e.pressed:
				_charge_start()
			else:
				_charge_end()
		elif e.pressed and e.keycode in [KEY_1, KEY_2]:
			_pick_ammo(Ball.KINDS.keys()[0 if e.keycode == KEY_1 else 1])
		elif e.pressed and e.keycode in [KEY_UP, KEY_DOWN]:
			_set_angle(angle + deg_to_rad(-1.0 if e.keycode == KEY_UP else 1.0))


func _aim_at(p: Vector2) -> void:
	var d := p - CANNON
	d.x = maxf(d.x, 20.0)
	_set_angle(d.angle())
	if cam_mode == "settle":
		cam_hold = 0.0 # touching the field brings the aiming view back


func _set_angle(a: float) -> void:
	angle = clampf(a, deg_to_rad(-80.0), deg_to_rad(5.0))
	ang_label.text = "ANGLE %d°" % roundi(-rad_to_deg(angle))


func _charge_start() -> void:
	if charging or pieces.is_empty() and not is_instance_valid(mon):
		return
	charging = true
	charge_t = 0.0
	cam_mode = "aim"
	sfx.play("click")


func _charge_end() -> void:
	if not charging:
		return
	charging = false
	_fire()


func _fire() -> void:
	var dir := Vector2.from_angle(angle)
	var b := Ball.make(ammo, CANNON + dir * 74.0, dir * lerpf(MIN_SPEED, MAX_SPEED, power), self)
	world.add_child(b)
	balls.append(b)
	follow = b
	shots += 1
	cam_mode = "flight"
	cannon.kick = 1.0
	fx.muzzle(CANNON + dir * 80.0, dir)
	burst(CANNON + dir * 84.0, Color(0.85, 0.82, 0.78, 0.8), 14, 220.0, 26.0, 0.9, -60.0, 40.0, dir, true)
	add_trauma(0.32)
	sfx.play("fire")
	power_bar.value = power
	_say("")


func drop_ball(b: Ball) -> void:
	balls.erase(b)
	if follow == b:
		follow = null
	if is_instance_valid(b):
		b.queue_free()


# ---------- hits ----------

func on_ball_hit(b: Ball, other: Node) -> void:
	last_hit = b.global_position
	if autotest:
		print("hit %s at %v on %s" % [b.kind, b.global_position.round(), other.get_class()])
	if follow == b:
		cam_mode = "settle"
		cam_hold = 2.6
	if b.kind == "bomb":
		explode(b.global_position)
		drop_ball.call_deferred(b)
		return
	var on_house := other is Piece
	var col: Color = Color(0.55, 0.42, 0.28) if not on_house else Piece.MATS[(other as Piece).mat].dark
	burst(b.global_position, col, 12 if on_house else 8, 380.0, 9.0, 0.7)
	burst(b.global_position, Color(0.9, 0.86, 0.8, 0.6), 6, 120.0, 22.0, 0.6, -40.0)
	add_trauma(0.45 if on_house else 0.2)
	if on_house:
		hit_stop(0.05)
		sfx.play(_snd(other as Piece))
	else:
		sfx.play("thud", -4.0)


func explode(at: Vector2) -> void:
	const R := 190.0
	for p in pieces.duplicate() + [mon]:
		if not is_instance_valid(p):
			continue
		var d: Vector2 = p.global_position - at
		var dist := d.length()
		if dist > R:
			continue
		var f := 1.0 - dist / R
		p.sleeping = false
		p.apply_central_impulse(d.normalized() * p.mass * 950.0 * f + Vector2(0, -p.mass * 250.0 * f))
		if p == mon:
			_ouch()
		else:
			hurt(p, 120.0 * f)
	fx.boom(at)
	burst(at, Color("#ffb347"), 26, 620.0, 12.0, 0.6, 400.0)
	burst(at, Color("#e5383b"), 14, 420.0, 9.0, 0.5, 400.0)
	burst(at, Color(0.25, 0.22, 0.2, 0.75), 16, 200.0, 40.0, 1.3, -120.0, 180.0, Vector2.UP, true)
	add_trauma(0.95)
	hit_stop(0.1)
	slow_mo(0.35, 0.55)
	sfx.play("boom", 2.0)


## Called by a piece when it takes a knock (dv in px/s). Heavy, fast knocks hurt; shots hurt more.
func on_jolt(p: Piece, dv: float, mult: float) -> void:
	if p == mon:
		if dv > 170.0:
			_ouch.call_deferred()
		return
	hurt(p, p.mass * dv * 0.012 * mult)


func hurt(p: Piece, d: float) -> void:
	if p.dead or d < 2.0:
		return
	p.hp -= d
	p.flash = 1.0
	p.queue_redraw()
	if d >= 16.0:
		fx.number(p.global_position, d)
		sfx.play(_snd(p), -6.0)
	if p.hp <= 0.0:
		_break.call_deferred(p)


func _break(p: Piece) -> void:
	if not is_instance_valid(p) or p.dead:
		return
	p.dead = true
	pieces.erase(p)
	down += 1
	_score(true)
	var m: Dictionary = Piece.MATS[p.mat]
	var big := p.size.x * p.size.y / 1936.0
	burst(p.global_position, m.fill if p.mat != "glass" else Color(0.75, 0.9, 1.0, 0.9), int(10 + 8 * big), 420.0, 10.0, 0.9)
	burst(p.global_position, m.dark, int(6 + 4 * big), 300.0, 7.0, 0.8)
	add_trauma(0.22 if p.mat != "stone" else 0.38)
	sfx.play(_snd(p), 0.0)
	p.queue_free()


func _ouch() -> void:
	var now := Time.get_ticks_msec()
	if now - _ouch_at < 700 or not is_instance_valid(mon):
		return
	_ouch_at = now
	ouches += 1
	_score(true)
	mon.squash = 1.0
	fx.word(mon.global_position + Vector2(0, -40), "OUCH!")
	add_trauma(0.5)
	hit_stop(0.06)
	sfx.play("ouch")


func _snd(p: Piece) -> String:
	return "stone" if p.mat == "weapon" else p.mat


# ---------- feel ----------

func add_trauma(a: float) -> void:
	if trauma <= 0.0:
		_last_us = Time.get_ticks_usec()
	trauma = minf(1.0, trauma + a)


func hit_stop(sec: float) -> void:
	_set_speed(0.05, sec)


func slow_mo(scale: float, sec: float) -> void:
	_set_speed(scale, sec)


# keeps the slowest speed until the last deadline, so a hit during slow motion never speeds the game up
func _set_speed(scale: float, sec: float) -> void:
	if autotest:
		return
	_speed_until = maxi(_speed_until, Time.get_ticks_msec() + int(sec * 1000.0))
	Engine.time_scale = minf(Engine.time_scale, scale)


func burst(at: Vector2, color: Color, amount: int, speed: float, size: float, life: float,
		gravity := 1200.0, spread := 180.0, dir := Vector2.UP, soft := false) -> void:
	var p := CPUParticles2D.new()
	p.position = at
	p.one_shot = true
	p.amount = maxi(1, amount)
	p.lifetime = life
	p.explosiveness = 0.95
	p.direction = dir
	p.spread = spread
	p.initial_velocity_min = speed * 0.35
	p.initial_velocity_max = speed
	p.gravity = Vector2(0, gravity)
	p.damping_min = 20.0 if soft else 0.0
	p.damping_max = 120.0 if soft else 10.0
	p.angular_velocity_min = -400.0
	p.angular_velocity_max = 400.0
	p.scale_amount_min = size * 0.5
	p.scale_amount_max = size
	var ramp := Gradient.new()
	ramp.set_color(0, color)
	ramp.set_color(1, Color(color, 0.0))
	p.color_ramp = ramp
	if soft: # round puffs instead of square chips
		p.texture = fx.dot
		p.scale_amount_min = size / 32.0
		p.scale_amount_max = size / 16.0
	fx.add_child(p)
	p.emitting = true
	p.finished.connect(p.queue_free)


func _process(delta: float) -> void:
	if _speed_until > 0 and Time.get_ticks_msec() >= _speed_until:
		_speed_until = 0
		Engine.time_scale = 1.0
	if charging:
		charge_t += delta / maxf(Engine.time_scale, 0.05)
		power = pingpong(charge_t / 0.75, 1.0) # up and back down: let go at the power you want
		power_bar.value = power
		fire_btn.text = "%d%%" % roundi(power * 100.0)
	elif fire_btn.text != "FIRE":
		fire_btn.text = "FIRE"
	_camera(delta)
	aim.queue_redraw()
	cannon.queue_redraw()


func _camera(delta: float) -> void:
	var vs := get_viewport_rect().size
	var z := vs.x / 1560.0
	var to := Vector2(820, GROUND - 0.32 * vs.y / z) # aiming: the cannon and the whole house in view
	match cam_mode:
		"intro", "settle": # a look at their house, then back to aiming
			cam_hold -= delta / maxf(Engine.time_scale, 0.05)
			z = 1.3
			to = Vector2(PLOT_X0 + PLOT_W / 2, GROUND - 0.3 * vs.y / z)
			if cam_hold <= 0.0:
				cam_mode = "aim"
		"flight":
			if is_instance_valid(follow):
				z = 1.25
				to = Vector2(follow.global_position.x + 140.0, minf(follow.global_position.y, GROUND - 0.3 * vs.y / z))
			else:
				cam_mode = "aim"
	var k := 1.0 - exp(-(9.0 if cam_mode == "flight" else 4.0) * delta / maxf(Engine.time_scale, 0.05))
	cam.position = cam.position.lerp(to, k)
	cam.zoom = cam.zoom.lerp(Vector2(z, z), k)
	if trauma > 0.0: # shake runs on real time, so it settles even during hit-stop
		var now := Time.get_ticks_usec()
		var dt := (now - _last_us) / 1_000_000.0
		_last_us = now
		trauma = maxf(trauma - 1.3 * dt, 0.0)
		var s := trauma * trauma * (0.3 if reduce_motion else 1.0)
		_shake_t += dt * 32.0
		cam.offset = Vector2(sin(_shake_t * 1.7), sin(_shake_t * 2.3)) * Vector2(22, 16) * s
		cam.rotation = 0.03 * s * sin(_shake_t * 1.1)
	else:
		cam.offset = Vector2.ZERO
		cam.rotation = 0.0


# ---------- HUD: game-style, in screen space ----------

func _build_hud() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	hud = Control.new()
	hud.set_anchors_preset(Control.PRESET_FULL_RECT)
	hud.mouse_filter = Control.MOUSE_FILTER_IGNORE
	layer.add_child(hud)

	var back := _btn("BACK", Color("#ffd34d"), Color("#3d2410"), 30, 18)
	_place(back, Control.PRESET_TOP_LEFT, Vector2(28, 22), Vector2(150, 78))
	back.pressed.connect(_close)

	title = _label("", 46, Color.WHITE)
	_place(title, Control.PRESET_CENTER_TOP, Vector2(-500, 18), Vector2(1000, 60))
	sub = _label("PRACTICE · NOTHING IS SAVED", 26, Color("#ffd34d"))
	_place(sub, Control.PRESET_CENTER_TOP, Vector2(-500, 74), Vector2(1000, 34))

	var rebuild := _btn("REBUILD", Color("#4aa3df"), Color("#3d2410"), 26, 18)
	_place(rebuild, Control.PRESET_TOP_RIGHT, Vector2(-28 - 180, 22), Vector2(180, 78))
	rebuild.pressed.connect(func() -> void: sfx.play("click"); _build_house(); cam_mode = "intro"; cam_hold = 1.0)
	score = _label("DOWN 0", 34, Color.WHITE)
	score.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	_place(score, Control.PRESET_TOP_RIGHT, Vector2(-28 - 180 - 20 - 260, 30), Vector2(260, 60))

	hint = _label("", 28, Color.WHITE)
	var hs := StyleBoxFlat.new()
	hs.bg_color = Color(0.16, 0.1, 0.04, 0.72)
	hs.set_corner_radius_all(30)
	hs.content_margin_left = 26
	hs.content_margin_right = 26
	hs.content_margin_top = 8
	hs.content_margin_bottom = 8
	hint.add_theme_stylebox_override("normal", hs)
	hint.add_theme_constant_override("outline_size", 0)
	_place(hint, Control.PRESET_CENTER_TOP, Vector2(-450, 126), Vector2(900, 54))
	hint.visible = false

	# v100: both kinds of ammo on show, the loaded one lit up; tap the other to load it
	var i := 0
	for k in Ball.KINDS:
		var slot := AmmoSlot.new()
		slot.kind = k
		slot.on = k == ammo
		_place(slot, Control.PRESET_BOTTOM_LEFT, Vector2(28 + i * 168, -28 - 150), Vector2(152, 150))
		slot.pressed.connect(_pick_ammo.bind(k))
		ammo_slots[k] = slot
		i += 1

	ang_label = _label("", 34, Color.WHITE)
	ang_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	_place(ang_label, Control.PRESET_BOTTOM_LEFT, Vector2(36, -28 - 150 - 56), Vector2(300, 50))
	_set_angle(angle)

	fire_btn = _btn("FIRE", Color("#e5383b"), Color("#3d2410"), 50, 100)
	_place(fire_btn, Control.PRESET_BOTTOM_RIGHT, Vector2(-28 - 200, -28 - 200), Vector2(200, 200))
	fire_btn.button_down.connect(_charge_start)
	fire_btn.button_up.connect(_charge_end)

	power_bar = PowerBar.new()
	_place(power_bar, Control.PRESET_BOTTOM_RIGHT, Vector2(-28 - 230, -28 - 200 - 24 - 44), Vector2(230, 44)) # right above FIRE, clear of the house


func _pick_ammo(k: String) -> void:
	var slot: AmmoSlot = ammo_slots[k]
	slot.pivot_offset = slot.size / 2
	slot.scale = Vector2(1.18, 1.18)
	create_tween().tween_property(slot, "scale", Vector2.ONE, 0.3).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	if k == ammo:
		return
	ammo = k
	for kind in ammo_slots:
		ammo_slots[kind].on = kind == ammo
	cannon.load_t = 1.0 # the new shot slides into the barrel
	sfx.play("click")
	sfx.play("thud", -12.0)
	fx.word(CANNON + Vector2(30, -120), "%s LOADED!" % Ball.KINDS[k].name, 40, Color("#ffd34d"))


func _btn(text: String, bg: Color, border: Color, font: int, radius: int) -> Button:
	var b := Button.new()
	b.text = text
	b.focus_mode = Control.FOCUS_NONE
	for st in ["normal", "hover", "pressed", "disabled", "focus"]:
		var s := StyleBoxFlat.new()
		var down_: bool = st == "pressed"
		s.bg_color = bg.darkened(0.12) if down_ else bg
		s.border_color = border
		s.set_border_width_all(5)
		s.border_width_bottom = 5 if down_ else 13 # a chunky button that pushes in
		s.set_corner_radius_all(radius)
		s.content_margin_top = 10 if down_ else 2
		if st == "focus":
			s.draw_center = false
			s.border_color = Color(0, 0, 0, 0)
		b.add_theme_stylebox_override(st, s)
	b.add_theme_font_size_override("font_size", font)
	for c in ["font_color", "font_hover_color", "font_pressed_color", "font_focus_color"]:
		b.add_theme_color_override(c, Color.WHITE if bg.get_luminance() < 0.6 else Color("#3d2410"))
	b.add_theme_color_override("font_outline_color", Color("#3d2410"))
	b.add_theme_constant_override("outline_size", 8 if bg.get_luminance() < 0.6 else 0)
	b.button_down.connect(func() -> void: b.pivot_offset = b.size / 2; b.scale = Vector2(0.93, 0.93))
	b.button_up.connect(func() -> void: create_tween().tween_property(b, "scale", Vector2.ONE, 0.18).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT))
	return b


func _label(text: String, font: int, color: Color) -> Label:
	var l := Label.new()
	l.text = text
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	l.add_theme_font_size_override("font_size", font)
	l.add_theme_color_override("font_color", color)
	l.add_theme_color_override("font_outline_color", Color("#3d2410"))
	l.add_theme_constant_override("outline_size", 12)
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return l


func _place(c: Control, preset: int, offset: Vector2, size: Vector2) -> void:
	hud.add_child(c)
	c.set_anchors_preset(preset)
	c.offset_left = offset.x
	c.offset_top = offset.y
	c.offset_right = offset.x + size.x
	c.offset_bottom = offset.y + size.y


func _score(pop := false) -> void:
	if score == null:
		return
	score.text = "DOWN %d%s" % [down, ("  ·  OUCH ×%d" % ouches) if ouches > 0 else ""]
	if pop:
		score.pivot_offset = score.size / 2
		score.scale = Vector2(1.25, 1.25)
		create_tween().tween_property(score, "scale", Vector2.ONE, 0.25).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)


func _say(msg: String) -> void:
	hint.text = msg
	hint.visible = msg != ""


func _close() -> void:
	sfx.play("click")
	if OS.has_feature("web"):
		JavaScriptBridge.eval("parent.postMessage({siegeGodot:'close'}, location.origin)", true)
	else:
		get_tree().quit()


# ---------- a headless check: godot --headless --path . -- --autotest ----------

func _autotest() -> void:
	var plan := [[-30.0, 0.6, "iron"], [-42.0, 0.55, "bomb"], [-25.0, 0.66, "iron"], [-38.0, 0.57, "bomb"]]
	for s in plan:
		await get_tree().create_timer(2.5).timeout
		_set_angle(deg_to_rad(s[0]))
		power = s[1]
		ammo = s[2]
		_fire()
	await get_tree().create_timer(4.0).timeout
	print("AUTOTEST shots=%d down=%d of %d ouches=%d balls_left=%d" % [shots, down, down + pieces.size(), ouches, balls.size()])
	get_tree().quit(0 if down > 0 else 1)


# ---------- drawing ----------

## Sky, sun, hills, ground and the plot's flags. Drawn once.
class Backdrop extends Node2D:
	func _draw() -> void:
		var top := Color("#5fb4e8")
		var low := Color("#cfeefb")
		draw_polygon(PackedVector2Array([Vector2(-2500, -1600), Vector2(4200, -1600), Vector2(4200, GROUND), Vector2(-2500, GROUND)]),
			PackedColorArray([top, top, low, low]))
		for i in 5:
			draw_circle(Vector2(1320, 150), 70.0 + i * 26.0, Color(1, 0.95, 0.7, 0.12))
		draw_circle(Vector2(1320, 150), 62, Color("#fff3b0"))
		_hills(GROUND - 210, 70.0, 0.0031, Color("#9fd3a8"), 1.3)
		_hills(GROUND - 120, 55.0, 0.0052, Color("#6fbf73"), 4.1)
		draw_rect(Rect2(-2500, GROUND, 6700, 1400), Color("#7a4f2a"))
		draw_rect(Rect2(-2500, GROUND, 6700, 20), Color("#5aa84f"))
		draw_rect(Rect2(-2500, GROUND - 4, 6700, 6), Color("#79c66a"))
		var rng := RandomNumberGenerator.new()
		rng.seed = 42
		for i in 140:
			var x := rng.randf_range(-1200, 2800)
			draw_line(Vector2(x, GROUND + 2), Vector2(x + rng.randf_range(-6, 6), GROUND - rng.randf_range(8, 18)), Color("#4e9a45"), 3.0)
			draw_circle(Vector2(rng.randf_range(-1200, 2800), rng.randf_range(GROUND + 40, GROUND + 600)), rng.randf_range(3, 9), Color("#6a4322"))
		for x in [PLOT_X0, PLOT_X0 + PLOT_W]: # the plot's posts, like the web version
			draw_rect(Rect2(x - 5, GROUND - 46, 10, 46), Color("#8a5a2b"))
			draw_colored_polygon(PackedVector2Array([Vector2(x + 5, GROUND - 46), Vector2(x + 36, GROUND - 38), Vector2(x + 5, GROUND - 28)]), Color("#e5383b"))
		# your side: a little wooden platform under the cannon
		draw_rect(Rect2(150, GROUND - 22, 200, 22), Color("#a8692f"))
		draw_rect(Rect2(150, GROUND - 22, 200, 22), Color("#4a2f17"), false, 3.0)

	func _hills(base: float, amp: float, freq: float, col: Color, phase: float) -> void:
		var pts := PackedVector2Array()
		pts.append(Vector2(-2500, GROUND + 10))
		var x := -2500.0
		while x <= 4200.0:
			pts.append(Vector2(x, base - amp * (0.6 * sin(x * freq + phase) + 0.4 * sin(x * freq * 2.3 + phase * 2.0))))
			x += 40.0
		pts.append(Vector2(4200, GROUND + 10))
		draw_colored_polygon(pts, col)


## Slow clouds.
class Clouds extends Node2D:
	var t := 0.0
	func _process(delta: float) -> void:
		t += delta
		queue_redraw()
	func _draw() -> void:
		for i in 6:
			var x := fposmod(i * 640.0 + t * (10.0 + i * 3.0), 4200.0) - 1500.0
			var y := 90.0 + (i % 3) * 90.0
			for c in [[0, 0, 46], [44, -16, 38], [86, 2, 40], [40, 14, 36]]:
				draw_circle(Vector2(x + c[0], y + c[1]), c[2], Color(1, 1, 1, 0.92))


## Your cannon: a wooden carriage, an iron barrel that follows your aim and kicks back when it fires.
class Cannon extends Node2D:
	var game: Node
	var kick := 0.0
	var load_t := 0.0
	func _process(delta: float) -> void:
		kick = maxf(0.0, kick - delta * 5.0)
		load_t = maxf(0.0, load_t - delta * 4.0)
	func _draw() -> void:
		var ang: float = game.angle
		var back := -Vector2.from_angle(ang) * 16.0 * kick
		var at: Vector2 = CANNON + back
		draw_set_transform(at, ang, Vector2(1.0 - 0.08 * kick, 1.0 + 0.08 * kick))
		draw_rect(Rect2(-30, -19, 100, 38), Color("#3b4148"))
		draw_rect(Rect2(52, -23, 22, 46), Color("#2b3036"))
		draw_rect(Rect2(-30, -19, 100, 38), Color("#1d2b25"), false, 4.0)
		draw_rect(Rect2(52, -23, 22, 46), Color("#1d2b25"), false, 4.0)
		draw_line(Vector2(-22, -11), Vector2(48, -11), Color(1, 1, 1, 0.25), 4.0)
		if kick < 0.15: # what's loaded peeks out of the barrel (it slides in when you switch)
			var k: Dictionary = Ball.KINDS[game.ammo]
			var bx := 76.0 + 34.0 * load_t
			draw_circle(Vector2(bx, 0), 13.0, k.color)
			draw_arc(Vector2(bx, 0), 13.0, 0, TAU, 20, Color("#111418"), 3.0)
			if game.ammo == "bomb":
				var f := 3.5 + 2.0 * sin(Time.get_ticks_msec() * 0.04)
				draw_circle(Vector2(bx + 4, -15), f, Color("#ffd34d"))
		draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)
		draw_colored_polygon(PackedVector2Array([CANNON + Vector2(-56, 30), CANNON + Vector2(30, 30), CANNON + Vector2(6, -8), CANNON + Vector2(-36, -8)]), Color("#a8692f"))
		draw_polyline(PackedVector2Array([CANNON + Vector2(-56, 30), CANNON + Vector2(30, 30), CANNON + Vector2(6, -8), CANNON + Vector2(-36, -8), CANNON + Vector2(-56, 30)]), Color("#4a2f17"), 4.0)
		for wx in [-30.0, 12.0]:
			draw_circle(CANNON + Vector2(wx, 26), 20, Color("#7a4a1f"))
			draw_arc(CANNON + Vector2(wx, 26), 20, 0, TAU, 24, Color("#4a2f17"), 4.0)
			draw_circle(CANNON + Vector2(wx, 26), 5, Color("#4a2f17"))


## The aiming arc and arrow (it grows with power while you hold FIRE), and an X where your last shot landed.
class Aim extends Node2D:
	var game: Node
	func _draw() -> void:
		var ang: float = game.angle
		var a := 0.55 if game.cam_mode == "flight" else 1.0
		draw_arc(CANNON, 120, deg_to_rad(-80), deg_to_rad(5), 32, Color(1, 1, 1, 0.35 * a), 6.0)
		for d in range(-80, 6, 10):
			var u := Vector2.from_angle(deg_to_rad(d))
			draw_line(CANNON + u * 112, CANNON + u * 128, Color(1, 1, 1, 0.5 * a), 3.0)
		var len: float = 150.0 + 170.0 * (game.power if game.charging else 0.0)
		var dir := Vector2.from_angle(ang)
		var tip: Vector2 = CANNON + dir * len
		var side := dir.orthogonal() * 18.0
		for pass_ in 2: # dark outline, then yellow
			var w := 14.0 if pass_ == 0 else 8.0
			var c := Color(0.24, 0.14, 0.06, a) if pass_ == 0 else Color(1, 0.83, 0.3, a)
			draw_line(CANNON + dir * 90, tip - dir * 10, c, w)
			var head := PackedVector2Array([tip + dir * (8 if pass_ == 0 else 0), tip - dir * 30 + side * (1.25 if pass_ == 0 else 1.0), tip - dir * 30 - side * (1.25 if pass_ == 0 else 1.0)])
			draw_colored_polygon(head, c)
		if game.last_hit != Vector2.INF:
			var h: Vector2 = game.last_hit
			for s in [Vector2(1, 1), Vector2(1, -1)]:
				draw_line(h - s * 12, h + s * 12, Color(0.9, 0.2, 0.2, 0.8), 5.0)


## Effects in the world: shot trails, muzzle flashes, explosions, damage numbers and words.
class Fx extends Node2D:
	var game: Node
	var dot: Texture2D
	var flashes: Array = [] # [pos, dir, age]
	var booms: Array = [] # [pos, age]

	func _init() -> void:
		var img := Image.create(32, 32, false, Image.FORMAT_RGBA8)
		for y in 32:
			for x in 32:
				var d := Vector2(x - 15.5, y - 15.5).length() / 16.0
				img.set_pixel(x, y, Color(1, 1, 1, clampf(1.0 - d, 0.0, 1.0)))
		dot = ImageTexture.create_from_image(img)

	func muzzle(at: Vector2, dir: Vector2) -> void:
		flashes.append([at, dir, 0.0])

	func boom(at: Vector2) -> void:
		booms.append([at, 0.0])

	func number(at: Vector2, d: float) -> void:
		_float_text(at + Vector2(randf_range(-14, 14), -20), "-%d" % roundi(d), 30 if d < 60 else 40, Color("#ffd34d") if d < 60 else Color("#ff7a59"))

	func word(at: Vector2, text: String, size := 54, col := Color.WHITE) -> void:
		_float_text(at, text, size, col)

	func _float_text(at: Vector2, text: String, size: int, col: Color) -> void:
		var l := Label.new()
		l.text = text
		l.add_theme_font_size_override("font_size", size)
		l.add_theme_color_override("font_color", col)
		l.add_theme_color_override("font_outline_color", Color("#3d2410"))
		l.add_theme_constant_override("outline_size", 10)
		l.position = at - Vector2(200, 30)
		l.size = Vector2(400, 60)
		l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		l.pivot_offset = Vector2(200, 30)
		l.scale = Vector2(0.4, 0.4)
		add_child(l)
		var tw := l.create_tween()
		tw.tween_property(l, "scale", Vector2.ONE, 0.18).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
		tw.parallel().tween_property(l, "position:y", l.position.y - 70, 0.9).set_ease(Tween.EASE_OUT).set_trans(Tween.TRANS_CUBIC)
		tw.tween_property(l, "modulate:a", 0.0, 0.25)
		tw.tween_callback(l.queue_free)

	func _process(delta: float) -> void:
		for f in flashes:
			f[2] += delta
		for b in booms:
			b[1] += delta
		flashes = flashes.filter(func(f: Array) -> bool: return f[2] < 0.12)
		booms = booms.filter(func(b: Array) -> bool: return b[1] < 0.45)
		queue_redraw()

	func _draw() -> void:
		for b in game.balls: # trails
			var tr: PackedVector2Array = b.trail
			for i in range(1, tr.size()):
				draw_line(tr[i - 1], tr[i], Color(1, 1, 1, 0.5 * float(i) / tr.size()), 3.0 + 9.0 * float(i) / tr.size())
		for f in flashes:
			var k: float = 1.0 - f[2] / 0.12
			draw_circle(f[0], 46.0 * k + 10.0, Color(1, 0.85, 0.4, 0.85 * k))
			draw_circle(f[0] + f[1] * 18.0, 24.0 * k + 6.0, Color(1, 1, 0.9, k))
		for b in booms:
			var t: float = b[1] / 0.45
			draw_circle(b[0], 40.0 + 170.0 * t, Color(1, 0.6, 0.2, 0.55 * (1.0 - t)))
			draw_circle(b[0], 30.0 + 90.0 * t, Color(1, 0.95, 0.7, 0.9 * (1.0 - t)))
			draw_arc(b[0], 60.0 + 260.0 * t, 0, TAU, 48, Color(1, 1, 1, 0.6 * (1.0 - t)), 8.0 * (1.0 - t) + 1.0)


## One ammo slot: a picture of the shot, its name, and "LOADED" when it's the one in the cannon.
class AmmoSlot extends Button:
	var kind := "iron"
	var on := false:
		set(v):
			on = v
			modulate = Color.WHITE if v else Color(1, 1, 1, 0.85)
			queue_redraw()
	func _ready() -> void:
		flat = true
		focus_mode = Control.FOCUS_NONE
		tooltip_text = ""
	func _draw() -> void:
		var r := Rect2(Vector2.ZERO, size)
		var sb := StyleBoxFlat.new()
		sb.bg_color = Color("#ffd34d") if on else Color(0.16, 0.1, 0.04, 0.82)
		sb.border_color = Color("#3d2410")
		sb.set_border_width_all(5)
		sb.border_width_bottom = 5 if button_pressed or is_pressed() else 12
		sb.set_corner_radius_all(24)
		draw_style_box(sb, r)
		var k: Dictionary = Ball.KINDS[kind]
		var c := Vector2(size.x / 2, size.y * 0.42)
		var rad := size.y * 0.17
		draw_circle(c + Vector2(0, rad + 6), rad * 0.9, Color(0, 0, 0, 0.18))
		draw_circle(c, rad, k.color)
		draw_arc(c, rad, 0, TAU, 28, Color("#111418"), 4.0, true)
		draw_circle(c - Vector2(rad, rad) * 0.35, rad * 0.28, Color(1, 1, 1, 0.4))
		if kind == "bomb":
			draw_line(c + Vector2(rad * 0.5, -rad * 0.8), c + Vector2(rad * 0.95, -rad * 1.4), Color("#7a4a1f"), 4.0)
			draw_circle(c + Vector2(rad, -rad * 1.5), 6.0, Color("#ffd34d"))
			draw_circle(c + Vector2(rad, -rad * 1.5), 3.0, Color.WHITE)
		var font := get_theme_font("font")
		var ink := Color("#3d2410") if on else Color.WHITE
		draw_string(font, Vector2(0, size.y - 26), k.name, HORIZONTAL_ALIGNMENT_CENTER, size.x, 24, ink)
		if on:
			var tag := Rect2(Vector2(size.x / 2 - 52, -16), Vector2(104, 32))
			var ts := StyleBoxFlat.new()
			ts.bg_color = Color("#e5383b")
			ts.border_color = Color("#3d2410")
			ts.set_border_width_all(4)
			ts.set_corner_radius_all(16)
			draw_style_box(ts, tag)
			draw_string(font, Vector2(tag.position.x, tag.position.y + 23), "LOADED", HORIZONTAL_ALIGNMENT_CENTER, tag.size.x, 20, Color.WHITE)


## The power meter next to FIRE.
class PowerBar extends Control:
	var value := 0.0:
		set(v):
			value = v
			queue_redraw()
	func _ready() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE
	func _draw() -> void:
		var r := Rect2(Vector2.ZERO, size)
		var bg := StyleBoxFlat.new()
		bg.bg_color = Color(0.16, 0.1, 0.04, 0.8)
		bg.border_color = Color("#3d2410")
		bg.set_border_width_all(5)
		bg.set_corner_radius_all(22)
		draw_style_box(bg, r)
		if value > 0.0:
			var fill := StyleBoxFlat.new()
			fill.bg_color = Color("#ffd34d").lerp(Color("#e5383b"), value)
			fill.set_corner_radius_all(16)
			draw_style_box(fill, Rect2(Vector2(7, 7), Vector2((size.x - 14) * value, size.y - 14)))
		for i in range(1, 4):
			var x := size.x * i / 4.0
			draw_line(Vector2(x, 9), Vector2(x, size.y - 9), Color(1, 1, 1, 0.3), 2.0)
