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
	for k in ["fire", "boom", "wood", "stone", "glass", "thud", "ouch", "click", "splash", "plop", "bite", "coin", "whoosh", "reel", "lose", "pour", "zap", "burn", "crumble"]:
		streams[k] = _make(k)
	for i in 10:
		var p := AudioStreamPlayer.new()
		add_child(p)
		players.append(p)


func play(k: String, vol_db := 0.0, pitch := 1.0) -> void:
	if muted or not streams.has(k):
		return
	var now := Time.get_ticks_msec()
	if now - int(_last.get(k, -1000)) < 55: # a pile of pieces landing at once is one sound, not twenty
		return
	_last[k] = now
	var p := players[_next]
	_next = (_next + 1) % players.size()
	p.stream = streams[k]
	p.pitch_scale = pitch * randf_range(0.88, 1.12)
	p.volume_db = vol_db
	p.play()


func _make(k: String) -> AudioStreamWAV:
	var dur: float = {"fire": 0.55, "boom": 1.2, "wood": 0.22, "stone": 0.3, "glass": 0.45, "thud": 0.25, "ouch": 0.3, "click": 0.05,
		"splash": 0.6, "plop": 0.18, "bite": 0.18, "coin": 0.36, "whoosh": 0.32, "reel": 0.04, "lose": 0.55, "pour": 1.0,
		"zap": 0.6, "burn": 0.9, "crumble": 1.0}[k]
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
			"splash": # fishing (v1.11): a burst of water
				lp += (noise - lp) * 0.3
				s = (noise - lp) * 0.7 * exp(-6.0 * t) + lp * 0.9 * exp(-5.0 * t)
			"plop": # the float lands
				s = sin(TAU * (520.0 - 1500.0 * t) * t) * exp(-20.0 * t) * 0.6
			"bite": # two quick blips
				var t2 := t - 0.09 if t > 0.09 else t
				s = sin(TAU * 960.0 * t) * exp(-40.0 * t2) * 0.45
			"coin": # two bright rising notes
				var t3 := t - 0.08 if t > 0.08 else t
				s = sin(TAU * (1320.0 if t < 0.08 else 1760.0) * t) * exp(-9.0 * t3) * 0.38
			"whoosh": # the rod swishing through the air
				lp += (noise - lp) * (0.05 + 0.5 * t)
				s = lp * sin(PI * t / 0.32) * 1.5
			"reel": # a tick of the reel
				s = sin(TAU * 2300.0 * t) * exp(-120.0 * t) * 0.3
			"lose": # a sad womp
				s = sin(TAU * (330.0 - 240.0 * t) * t) * exp(-4.5 * t) * 0.5
			"pour": # the farm (v1.12): a watering can, soft hiss with a gurgle
				lp += (noise - lp) * 0.18
				s = lp * (0.6 + 0.4 * sin(TAU * 7.0 * t)) * sin(PI * t) * 1.1
			"zap": # weapons (v1.14): a crack of lightning, a buzz, thunder underneath
				lp += (noise - lp) * 0.05
				s = noise * exp(-28.0 * t) + signf(sin(TAU * (150.0 - 90.0 * t) * t)) * (0.6 + 0.4 * noise) * exp(-9.0 * t) * 0.4 + lp * 2.6 * exp(-4.0 * t)
			"burn": # flames catching, with crackles
				lp += (noise - lp) * 0.12
				if rng.randf() < 0.002:
					lp2 = 1.0
				lp2 *= 0.985
				s = lp * 1.6 * sqrt(sin(PI * t / 0.9)) + noise * lp2 * 0.35 * (1.0 - t / 0.9)
			"crumble": # blocks grinding and knocking as a building comes down
				lp += (noise - lp) * 0.09
				if rng.randf() < 0.0011:
					lp2 = 1.0
				lp2 *= 0.996
				s = (lp * 1.5 + sin(TAU * 85.0 * t) * lp2 * 0.6 + noise * lp2 * 0.12) * minf(1.0, t * 12.0) * (1.0 - t)
		data.encode_s16(i * 2, int(clampf(s, -1.0, 1.0) * 30000.0))
	var w := AudioStreamWAV.new()
	w.format = AudioStreamWAV.FORMAT_16_BITS
	w.mix_rate = RATE
	w.stereo = false
	w.data = data
	return w
