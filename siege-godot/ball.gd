## A cannonball or a bomb in flight.
class_name Ball
extends RigidBody2D

const KINDS := {
	"iron": {"r": 17.0, "density": 0.025, "color": Color("#3c4148"), "dmg": 1.5, "name": "IRON BALL"},
	"bomb": {"r": 17.0, "density": 0.008, "color": Color("#22252b"), "dmg": 1.0, "name": "BOMB"},
}

var game: Node
var kind := "iron"
var radius := 17.0
var dmg := 1.5
var touched := false
var age := 0.0
var trail := PackedVector2Array() # global positions, newest last


static func make(k: String, at: Vector2, vel: Vector2, g: Node) -> Ball:
	var b := Ball.new()
	var d: Dictionary = KINDS[k]
	b.game = g
	b.kind = k
	b.radius = d.r
	b.dmg = d.dmg
	b.position = at
	b.linear_velocity = vel
	b.mass = d.density * PI * d.r * d.r
	var cs := CollisionShape2D.new()
	var c := CircleShape2D.new()
	c.radius = d.r
	cs.shape = c
	b.add_child(cs)
	var pm := PhysicsMaterial.new()
	pm.friction = 0.5
	pm.bounce = 0.25
	b.physics_material_override = pm
	return b


func _ready() -> void:
	contact_monitor = true
	max_contacts_reported = 4
	continuous_cd = RigidBody2D.CCD_MODE_CAST_SHAPE # fast shots don't pass through thin planks
	body_entered.connect(_on_hit)


func _on_hit(other: Node) -> void:
	if touched:
		return
	touched = true
	game.on_ball_hit(self, other)


func _physics_process(delta: float) -> void:
	age += delta
	if not touched:
		trail.append(global_position)
		if trail.size() > 18:
			trail.remove_at(0)
	elif trail.size() > 0:
		trail.remove_at(0)
	if age > 9.0 or global_position.y > 1600.0:
		game.drop_ball(self)
	queue_redraw()


func _draw() -> void:
	var col: Color = KINDS[kind].color
	draw_set_transform(Vector2.ZERO, -rotation, Vector2.ONE)
	draw_circle(Vector2.ZERO, radius, col)
	draw_arc(Vector2.ZERO, radius, 0, TAU, 24, Color("#111418"), 3.0, true)
	draw_circle(Vector2(-radius * 0.35, -radius * 0.35), radius * 0.28, Color(1, 1, 1, 0.35))
	if kind == "bomb": # a lit fuse
		draw_line(Vector2(radius * 0.5, -radius * 0.8), Vector2(radius * 0.9, -radius * 1.35), Color("#7a4a1f"), 3.5)
		var f := 4.0 + 3.0 * sin(age * 40.0)
		draw_circle(Vector2(radius * 0.95, -radius * 1.45), f, Color("#ffd34d"))
		draw_circle(Vector2(radius * 0.95, -radius * 1.45), f * 0.5, Color.WHITE)
