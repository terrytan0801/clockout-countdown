## One piece of a house (or the owner's monster): a rigid body that draws itself and reports hard knocks.
class_name Piece
extends RigidBody2D

# same sizes and materials as the web Siege (netlify/lib/handler.mjs SIEGE, public/siege.js MAT)
const SHAPES := {
	"b": Vector2(44, 44), "p": Vector2(132, 22), "l": Vector2(220, 22),
	"t": Vector2(88, 76), "c": Vector2(44, 44), "r": Vector2(26, 16),
}
const UNITS := {"b": 1, "p": 2, "l": 3, "t": 1, "c": 1, "r": 1}
const WEAPONS := {
	"sling": Vector2(44, 76), "cannon": Vector2(104, 60), "mortar": Vector2(72, 64), "ballista": Vector2(112, 58),
	"rocket": Vector2(100, 54), "fan": Vector2(86, 86), "magnet": Vector2(72, 86),
}
const MATS := {
	"wood": {"fill": Color("#c8894a"), "dark": Color("#8a5a2b"), "line": Color("#4a2f17"), "hp": 60.0, "density": 0.002, "friction": 0.7, "bounce": 0.05},
	"stone": {"fill": Color("#9aa3ad"), "dark": Color("#6c7680"), "line": Color("#3b4148"), "hp": 220.0, "density": 0.006, "friction": 0.8, "bounce": 0.02},
	"glass": {"fill": Color(0.67, 0.86, 1.0, 0.62), "dark": Color(0.47, 0.71, 0.9, 0.8), "line": Color("#4d7fae"), "hp": 18.0, "density": 0.0015, "friction": 0.3, "bounce": 0.1},
	"weapon": {"fill": Color("#5b5f66"), "dark": Color("#3b4148"), "line": Color("#22252b"), "hp": 320.0, "density": 0.004, "friction": 0.8, "bounce": 0.05},
}
const MON_R := 19.0

var game: Node
var mat := "wood"
var shape := "b"
var size := Vector2(44, 44)
var hp := 60.0
var hp_max := 60.0
var is_mon := false
var mon_color := Color("#7c5cff")
var dead := false
var flash := 0.0
var pop := 1.0: # 0..1 while the house pops in
	set(v):
		pop = v
		queue_redraw()
var squash := 0.0
var _prev := Vector2.ZERO
var _seed := 1


static func make(pc: Dictionary, at: Vector2, g: Node) -> Piece:
	var p := Piece.new()
	p.game = g
	p.mat = str(pc.get("m", "wood"))
	p.shape = str(pc.get("s", "b"))
	if p.mat == "weapon":
		p.size = WEAPONS.get(p.shape, Vector2(80, 60))
	else:
		if not MATS.has(p.mat):
			p.mat = "wood"
		p.size = SHAPES.get(p.shape, Vector2(44, 44))
	var m: Dictionary = MATS[p.mat]
	var u: float = 1.0 if p.mat == "weapon" else float(UNITS.get(p.shape, 1))
	p.hp_max = m.hp * u
	p.hp = p.hp_max
	p.position = at
	p.rotation = float(pc.get("a", 0.0))
	p._seed = hash(str(pc.get("id", "x")))
	var cs := CollisionShape2D.new()
	var area := p.size.x * p.size.y
	if p.shape == "c" and p.mat != "weapon":
		var c := CircleShape2D.new()
		c.radius = p.size.x / 2.0
		cs.shape = c
		area = PI * c.radius * c.radius
	elif p.shape == "t" and p.mat != "weapon":
		var t := ConvexPolygonShape2D.new()
		t.points = p.tri()
		cs.shape = t
		area *= 0.5
	else:
		var r := RectangleShape2D.new()
		r.size = p.size
		cs.shape = r
	p.add_child(cs)
	p.mass = maxf(0.4, m.density * area)
	p.physics_material_override = _material(m.friction, m.bounce)
	return p


static func make_mon(at: Vector2, color: Color, g: Node) -> Piece:
	var p := Piece.new()
	p.game = g
	p.is_mon = true
	p.mon_color = color
	p.mat = "wood"
	p.hp = 1e9
	p.position = at
	var cs := CollisionShape2D.new()
	var c := CircleShape2D.new()
	c.radius = MON_R
	cs.shape = c
	p.add_child(cs)
	p.mass = 0.002 * PI * MON_R * MON_R
	p.physics_material_override = _material(0.8, 0.1)
	return p


static func _material(friction: float, bounce: float) -> PhysicsMaterial:
	var pm := PhysicsMaterial.new()
	pm.friction = friction
	pm.bounce = bounce
	return pm


func tri() -> PackedVector2Array: # around the centroid, like the web version
	return PackedVector2Array([Vector2(-size.x / 2, size.y / 3), Vector2(size.x / 2, size.y / 3), Vector2(0, -2 * size.y / 3)])


func _ready() -> void:
	contact_monitor = true
	max_contacts_reported = 6
	can_sleep = true


# A knock is the change in velocity this step that gravity doesn't explain; the game turns it into damage.
func _integrate_forces(state: PhysicsDirectBodyState2D) -> void:
	var v := state.linear_velocity
	var dv := (v - _prev - state.total_gravity * state.step).length()
	_prev = v
	if dead or dv < 120.0:
		return
	var mult := 1.0
	for i in state.get_contact_count():
		var o := state.get_contact_collider_object(i)
		if o is Ball:
			mult = maxf(mult, (o as Ball).dmg)
	game.on_jolt(self, dv, mult)


func _process(delta: float) -> void:
	if flash > 0.0 or squash > 0.0:
		flash = maxf(0.0, flash - delta * 6.0)
		squash = maxf(0.0, squash - delta * 3.0)
		queue_redraw()


func _draw() -> void:
	if is_mon:
		_draw_mon()
		return
	draw_set_transform(Vector2.ZERO, 0.0, Vector2(pop, pop))
	var m: Dictionary = MATS[mat]
	if mat == "weapon":
		_draw_weapon(m)
	elif shape == "c":
		var r := size.x / 2
		draw_circle(Vector2.ZERO, r, m.fill)
		for k in 3:
			draw_arc(Vector2.ZERO, r * (0.25 + k * 0.22), 0, TAU, 24, m.dark, 2.0)
		draw_arc(Vector2.ZERO, r, 0, TAU, 32, m.line, 3.0, true)
	elif shape == "t":
		var pts := tri()
		draw_colored_polygon(pts, m.fill)
		var o := pts.duplicate()
		o.append(pts[0])
		draw_polyline(o, m.line, 3.0, true)
	else:
		var rc := Rect2(-size / 2, size)
		draw_rect(rc, m.fill)
		_texture(m, rc)
		draw_rect(rc, m.line, false, 3.0)
	if hp < hp_max * 0.65:
		_crack(0)
	if hp < hp_max * 0.35:
		_crack(1)
	if flash > 0.0:
		var hl := Color(1, 1, 1, flash * 0.55)
		if shape == "c" and mat != "weapon":
			draw_circle(Vector2.ZERO, size.x / 2, hl)
		elif shape == "t" and mat != "weapon":
			draw_colored_polygon(tri(), hl)
		else:
			draw_rect(Rect2(-size / 2, size), hl)


func _texture(m: Dictionary, rc: Rect2) -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = _seed
	if mat == "wood": # grain along the long side
		var n := int(maxf(2, size.y / 9))
		for i in n:
			var y := rc.position.y + (i + 0.5) * size.y / n + rng.randf_range(-2, 2)
			draw_line(Vector2(rc.position.x + 4, y), Vector2(rc.end.x - 4, y + rng.randf_range(-2, 2)), m.dark, 1.6)
		draw_circle(Vector2(rng.randf_range(rc.position.x + 8, rc.end.x - 8), rng.randf_range(rc.position.y + 5, rc.end.y - 5)), 2.5, m.dark)
	elif mat == "stone": # speckles and a chipped edge
		for i in int(size.x * size.y / 160):
			draw_circle(Vector2(rng.randf_range(rc.position.x + 4, rc.end.x - 4), rng.randf_range(rc.position.y + 4, rc.end.y - 4)), rng.randf_range(1.2, 2.6), m.dark)
		draw_line(rc.position + Vector2(3, 3), Vector2(rc.end.x - 3, rc.position.y + 3), Color(1, 1, 1, 0.35), 3)
	elif mat == "glass": # a shine
		draw_line(rc.position + Vector2(size.x * 0.2, size.y * 0.85), rc.position + Vector2(size.x * 0.75, size.y * 0.15), Color(1, 1, 1, 0.7), 4)
		draw_line(rc.position + Vector2(size.x * 0.45, size.y * 0.9), rc.position + Vector2(size.x * 0.9, size.y * 0.35), Color(1, 1, 1, 0.4), 2.5)


func _crack(k: int) -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = _seed + 7 * (k + 1)
	var p := Vector2(rng.randf_range(-size.x * 0.3, size.x * 0.3), -size.y * 0.45)
	var line := PackedVector2Array([p])
	for i in 4:
		p += Vector2(rng.randf_range(-size.x * 0.15, size.x * 0.15), size.y * 0.22)
		line.append(p)
	draw_polyline(line, Color(0.1, 0.06, 0.03, 0.75), 2.2)


func _draw_weapon(m: Dictionary) -> void:
	var rc := Rect2(Vector2(-size.x / 2, size.y * 0.1), Vector2(size.x, size.y * 0.4))
	draw_rect(rc, Color("#7a4a1f"))
	draw_rect(rc, m.line, false, 3.0)
	draw_rect(Rect2(Vector2(-size.x * 0.15, -size.y * 0.42), Vector2(size.x * 0.62, size.y * 0.42)), m.fill)
	draw_rect(Rect2(Vector2(-size.x * 0.15, -size.y * 0.42), Vector2(size.x * 0.62, size.y * 0.42)), m.line, false, 3.0)
	for x in [-size.x * 0.28, size.x * 0.28]:
		draw_circle(Vector2(x, size.y * 0.42), size.y * 0.16, Color("#5a3714"))
		draw_arc(Vector2(x, size.y * 0.42), size.y * 0.16, 0, TAU, 16, m.line, 2.5)


func _draw_mon() -> void:
	var s := 1.0 + squash * 0.35
	draw_set_transform(Vector2.ZERO, -rotation, Vector2(s, 1.0 / s) * pop) # stays upright while it rolls
	draw_circle(Vector2(0, 2), MON_R, mon_color)
	draw_circle(Vector2(0, 8), MON_R * 0.55, mon_color.lightened(0.35))
	draw_arc(Vector2(0, 2), MON_R, 0, TAU, 32, Color("#1d2b25"), 3.0, true)
	var hurt := squash > 0.2
	for ex in [-7.0, 7.0]:
		if hurt: # X eyes
			draw_line(Vector2(ex - 4, -6), Vector2(ex + 4, 2), Color("#1d2b25"), 2.5)
			draw_line(Vector2(ex + 4, -6), Vector2(ex - 4, 2), Color("#1d2b25"), 2.5)
		else:
			draw_circle(Vector2(ex, -2), 5.5, Color.WHITE)
			draw_circle(Vector2(ex - 2, -1), 2.6, Color("#1d2b25")) # looking at the cannon
	draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)
