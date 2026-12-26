extends Node
## v1.13: the first-time tour of Cave World. The camera visits each place while a card says what you can do there.
## It plays once by itself (localStorage "world.tour"); the ? button under BAG plays it again.

var w # main.gd
var root: Control # covers the screen while the tour shows, so a stray tap doesn't build or fire anything
var title: Label
var body: Label
var count: Label
var next_btn: Button
var rings: Array = [] # pulsing outlines around the buttons a step talks about
var steps: Array = []
var at := 0


func due() -> bool:
	return OS.has_feature("web") and str(JavaScriptBridge.eval("localStorage.getItem('world.tour')||''")) == ""


func start() -> void:
	if root or w.fishing.on:
		return
	if w.aiming:
		w._cancel_aim()
	w.farm.close(false)
	if w.fishing.bag_panel: # made the first time the Bag opens
		w.fishing.bag_panel.visible = false
	w.follow = null
	steps = _steps()
	at = 0
	_make_card()
	_show()


func _steps() -> Array: # each "go" aims a little in front of the place, so it sits above the card
	var s: Array = [{"t": "WELCOME TO CAVE WORLD", "b": "This island is your cave's. Drag to look around, and pinch or scroll to zoom.",
		"go": [Vector3.ZERO, 230.0, 55.0, 30.0]}]
	if w.mine >= 0:
		s.append({"t": "YOUR PLOT", "b": "Tap your plot to put a block down, and hold to break one. Pick the piece and its colour here.",
			"go": [w._plot_center(w.mine), 36.0, 40.0], "ring": [w.piece_btn, w.mat_btn]})
		s.append({"t": "FIRE!", "b": "Press FIRE, pick a weapon and drag to aim. Hold HOLD FIRE, then let go. Hit a building low and the top comes down.",
			"go": [w.cannon.position + Vector3(0, 3, 0), 16.0, 16.0, rad_to_deg(w.c_yaw)], "ring": [w.fire_btn]})
	s.append({"t": "THE LAKE", "b": "Tap the water to go fishing. When Mr. Fishfish is here, he buys your catch.",
		"go": [w.LAKE_AT + Vector3(-6, 0, 26), 44.0, 54.0, 0.0]})
	s.append({"t": "THE FARM", "b": "Tap a plot to plant, water and pick. Mr. Veggie by the barn buys your crops."
		if w.built.has("farm") else "Your cave can build the farm in the village. Then you can grow crops here.",
		"go": [w.FARM_AT + Vector3(4, 0, 10), 54.0, 44.0, 0.0]})
	s.append({"t": "YOUR STUFF", "b": "Your coins and BAG are up here. MAP shows the whole island, and 2D HOME goes back to the old home.",
		"go": [Vector3.ZERO, 160.0, 50.0], "ring": [w.fishing.coin_pill, w.fishing.bag_btn, w.view_btn, w.back_btn]})
	s.append({"t": "HAVE FUN!", "b": "Tap ? whenever you want to see this again.", "ring": [w.help_btn]})
	return s


func _make_card() -> void:
	root = Control.new()
	root.set_anchors_preset(Control.PRESET_FULL_RECT)
	w.hud.add_child(root)
	var card := PanelContainer.new()
	card.add_theme_stylebox_override("panel", w.fishing._style(Color(0.16, 0.1, 0.04, 0.95), 24, 20, 5))
	w._place(root, card, Control.PRESET_CENTER_BOTTOM, Vector2(-340, -210), Vector2(680, 4))
	card.grow_vertical = Control.GROW_DIRECTION_BEGIN # sits above the build bar and grows up to fit
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 12)
	card.add_child(v)
	title = w._text("", 34, Color("#ffd34d"))
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	v.add_child(title)
	body = w._text("", 26)
	body.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	body.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	v.add_child(body)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 12)
	var skip: Button = w._btn("SKIP", Color.WHITE, 22)
	skip.custom_minimum_size = Vector2(120, 72)
	skip.pressed.connect(finish)
	row.add_child(skip)
	count = w._text("", 22, Color("#cfeefb"))
	count.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(count)
	next_btn = w._btn("NEXT", Color("#ffd34d"), 28)
	next_btn.custom_minimum_size = Vector2(200, 80)
	next_btn.pressed.connect(_next)
	row.add_child(next_btn)
	v.add_child(row)


func _show() -> void:
	var s: Dictionary = steps[at]
	title.text = s.t
	body.text = s.b
	count.text = "%d / %d" % [at + 1, steps.size()]
	next_btn.text = "LET'S GO!" if at == steps.size() - 1 else "NEXT"
	if s.has("go"):
		var g: Array = s.go
		w._fly(g[0], g[1], g[2], 1.4, g[3] if g.size() > 3 else INF)
	for r in rings:
		r.queue_free()
	rings.clear()
	for c in s.get("ring", []):
		_ring(c)
	for l in [title, body]:
		l.modulate.a = 0.0
		l.create_tween().tween_property(l, "modulate:a", 1.0, 0.25)
	w.sfx.play("click")


func _ring(c: Control) -> void:
	if c == null or not c.is_visible_in_tree():
		return
	var r := Panel.new()
	var st := StyleBoxFlat.new()
	st.draw_center = false
	st.border_color = Color("#ffd34d")
	st.set_border_width_all(7)
	st.set_corner_radius_all(28)
	r.add_theme_stylebox_override("panel", st)
	r.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var rect := c.get_global_rect().grow(10)
	r.position = rect.position
	r.size = rect.size
	r.pivot_offset = rect.size / 2
	root.add_child(r)
	var tw := r.create_tween().set_loops().set_trans(Tween.TRANS_SINE)
	tw.tween_property(r, "scale", Vector2.ONE * 1.08, 0.45)
	tw.tween_property(r, "scale", Vector2.ONE, 0.45)
	rings.append(r)


func _next() -> void:
	at += 1
	if at >= steps.size():
		finish()
	else:
		_show()


func finish() -> void:
	if root == null:
		return
	root.queue_free()
	root = null
	rings.clear()
	if OS.has_feature("web"):
		JavaScriptBridge.eval("localStorage.setItem('world.tour','1')")
	w.overview = false
	w.view_btn.text = "MAP"
	if w.mine >= 0:
		w._fly(w._plot_center(w.mine), 36.0, 40.0)
	w.sfx.play("click")
