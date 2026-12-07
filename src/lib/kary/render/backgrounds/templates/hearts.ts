// ---------------------------------------------------------------------------
// Template: hearts and cycling elements pulsing with the music — a big hero
// heart beats on the bass/bpm grid, small hearts float up with treble sway,
// and a line transition makes the hero swell.
// ---------------------------------------------------------------------------

import { oscillation, pulse, repetition, rotation } from '../movements'
import { drawHeart, drawHeroBike, drawRing, hash01, rgba } from '../elements'
import { frameScale, type SceneFrame } from '../scene'

export function paintHearts(f: SceneFrame): void {
	const { ctx, width, height, seed, time } = f
	const s = frameScale(f)
	const t = time * f.speed

	// Soft vertical gradient
	const bg = ctx.createLinearGradient(0, 0, 0, height)
	bg.addColorStop(0, rgba(f.color1, 0.9))
	bg.addColorStop(1, rgba(f.color2, 0.5))
	ctx.fillStyle = bg
	ctx.fillRect(0, 0, width, height)

	// Ambient rings rotating slowly behind everything
	for (let i = 0; i < 3; i++) {
		drawRing(ctx, {
			x: width * (0.2 + 0.3 * hash01(i, seed)),
			y: height * (0.25 + 0.5 * hash01(i + 4, seed)),
			radius: (140 + 80 * hash01(i + 8, seed)) * s,
			color: rgba(f.color2, 0.12),
			angle: rotation(t, 0.05 * (i % 2 === 0 ? 1 : -1), i),
			spokes: 4,
		})
	}

	// Floating hearts rising with treble sway
	const count = Math.max(3, Math.min(40, f.count))
	const riseSpan = height * 1.3
	for (let i = 0; i < count; i++) {
		const rise = repetition(t, (18 + 30 * hash01(i, seed)) * (0.6 + 0.6 * f.level), riseSpan)
		const y = height * 1.05 - ((hash01(i + 61, seed) * riseSpan + rise) % riseSpan)
		const sway = oscillation(t, 0.5 + hash01(i + 5, seed), 30 * s * (0.3 + f.treble), i)
		const x = (((hash01(i + 17, seed) + sway / width) % 1) + 1) % 1

		const size = (16 + 22 * hash01(i + 29, seed)) * s * f.scale * (1 + 0.25 * f.level * f.intensity)
		// Hearts farther up fade slightly — depth without parallax math.
		const fade = 0.25 + 0.55 * (1 - Math.abs(y / height - 0.5))
		drawHeart(ctx, x * width, y, size, rgba(f.color2, fade * (0.5 + 0.5 * f.intensity)))
	}

	// Hero heart center: beats with the BPM (or a default ~0.9 Hz) plus bass,
	// and swells on every lyric line transition.
	const heroBeat = pulse(f.time, f.beat > 0 ? 1 : 0.9, 0.06 + 0.1 * f.intensity, 1)
	const heroBass = 1 + 0.14 * f.bass * f.intensity
	const heroSize = 120 * s * f.scale * heroBeat * heroBass * (1 + 0.18 * f.linePulse)

	if (f.svg) {
		// Custom SVG replaces the hero heart.
		const img = f.svg as { width: number; height: number }
		const w = heroSize * 2.4
		const ratio = img.width && img.height ? img.height / img.width : 1
		ctx.drawImage(f.svg, width / 2 - w / 2, height * 0.44 - (w * ratio) / 2, w, w * ratio)
	} else {
		drawHeart(
			ctx,
			width / 2 - heroSize / 2,
			height * 0.44,
			heroSize,
			rgba(f.color2, 0.85 + 0.15 * f.linePulse),
		)
	}

	// A tiny bike rides along the bottom on every beat — the cycling wink.
	const bikeX = f.beat > 0 ? width * f.beat : repetition(t, 0.12, 1) * width
	drawHeroBike(ctx, null, {
		x: bikeX,
		y: height * 0.92,
		size: 22 * s * f.scale,
		color: rgba(f.color2, 0.6),
		wheelAngle: rotation(t, 0.8),
		pedalAngle: rotation(t, 0.5),
	})
}
