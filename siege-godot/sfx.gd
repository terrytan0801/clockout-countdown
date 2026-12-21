## Sound effects made in code at start-up (no audio files to download), played with a little pitch variation.
class_name Sfx
extends Node

const RATE := 22050
var streams := {}
var players: Array[AudioStreamPlayer] = []
var _last := {}
var _next := 0
var muted := false


func _ready() -> void:
	for k in ["fire", "boom", "wood", "stone", "glass", "thud", "ouch", "click"]:
		streams[k] = _make(k)
	for i in 10:
		var p := AudioStreamPlayer.new()
		add_child(p)
		players.append(p)


func play(k: String, vol_db := 0.0) -> void:
	if muted or not streams.has(k):
		return
	var now := Time.get_ticks_msec()
	if now - int(_last.get(k, -1000)) < 55: # a pile of pieces landing at once is one sound, not twenty
		return
	_last[k] = now
	var p := players[_next]
	_next = (_next + 1) % players.size()
	p.stream = streams[k]
	p.pitch_scale = randf_range(0.88, 1.12)
	p.volume_db = vol_db
	p.play()


func _make(k: String) -> AudioStreamWAV:
	var dur: float = {"fire": 0.55, "boom": 1.2, "wood": 0.22, "stone": 0.3, "glass": 0.45, "thud": 0.25, "ouch": 0.3, "click": 0.05}[k]
	var n := int(dur * RATE)
	var data := PackedByteArray()
	data.resize(n * 2)
	var lp := 0.0
	var lp2 := 0.0
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(k)
	for i in n:
		var t := float(i) / RATE
		var noise := rng.randf_range(-1.0, 1.0)
		var s := 0.0
		match k:
			"fire": # a deep thump and a burst of air
				lp += (noise - lp) * 0.25
				s = sin(TAU * (90.0 - 50.0 * t) * t) * exp(-7.0 * t) * 0.9 + lp * exp(-10.0 * t) * 0.9
			"boom": # a long low rumble
				lp += (noise - lp) * 0.06
				lp2 += (lp - lp2) * 0.2
				s = lp2 * 4.0 * exp(-2.6 * t) + sin(TAU * 48.0 * t) * exp(-4.0 * t) * 0.7
			"wood":
				lp += (noise - lp) * 0.35
				s = lp * exp(-26.0 * t) + sin(TAU * 210.0 * t) * exp(-30.0 * t) * 0.6
			"stone":
				lp += (noise - lp) * 0.15
				s = lp * 1.6 * exp(-16.0 * t) + sin(TAU * 120.0 * t) * exp(-20.0 * t) * 0.5
			"glass": # a crash with a ring on top
				lp += (noise - lp) * 0.5
				s = (noise - lp) * exp(-12.0 * t) * 0.8 + sin(TAU * 2600.0 * t) * exp(-18.0 * t) * 0.25 + sin(TAU * 3900.0 * t) * exp(-22.0 * t) * 0.2
			"thud":
				lp += (noise - lp) * 0.1
				s = lp * 1.5 * exp(-18.0 * t) + sin(TAU * 70.0 * t) * exp(-16.0 * t) * 0.8
			"ouch": # a little squeak
				s = sin(TAU * (720.0 - 900.0 * t) * t) * exp(-6.0 * t) * 0.6
			"click":
				s = sin(TAU * 1400.0 * t) * exp(-90.0 * t) * 0.5
		data.encode_s16(i * 2, int(clampf(s, -1.0, 1.0) * 30000.0))
	var w := AudioStreamWAV.new()
	w.format = AudioStreamWAV.FORMAT_16_BITS
	w.mix_rate = RATE
	w.stereo = false
	w.data = data
	return w
