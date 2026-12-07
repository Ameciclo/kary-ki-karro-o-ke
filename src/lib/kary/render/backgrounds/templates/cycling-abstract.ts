// ---------------------------------------------------------------------------
// Template: abstract composition of cycling elements — wheel rings, chain
// links and drifting sprockets on parallax bands, rotating and pulsing with
// the music. Pure geometry, no scenery.
// ---------------------------------------------------------------------------

import { oscillation, parallaxFactor, pulse, repetition, rotation } from '../movements'
import { drawChainLink, drawHeroBike, drawRing, hash01, rgba } from '../elements'
import { frameScale, type SceneFrame } from '../scene'

export function paintCyclingAbstract(f: SceneFrame): void {
	const { ctx, width, height, seed, time } = f
	const s = frameScale(f)
	const t = time * f.speed

	// Backdrop: two-tone diagonal split
	const bg = ctx.createLinearGradient(0, 0, width, height)
	bg.addColorStop(0, rgba(f.color1, 0.95))
	bg.addColorStop(1, rgba(f.color2, 0.45))
	ctx.fillStyle = bg
	ctx.fillRect(0, 0, width, height)

	// Rings across three depth bands, conveyor-wrapped horizontally.
	const count = Math.max(3, Math.min(40, f.count))
	const span = width * 1.3
	const beatPulse = pulse(f.time, f.beat > 0 ? 1 : 0.6, 0.05 + 0.12 * f.intensity, 1)

	for (let i = 0; i < count; i++) {
		const depth = 0.2 + 0.8 * hash01(i, seed)
		const drift = repetition(t, 90 * s * parallaxFactor(depth), span)
		let x = (hash01(i + 13, seed) * span - drift) % span
		x = (((x % span) + span) % span) - width * 0.15

		const y =
			height * (0.15 + 0.7 * hash01(i + 31, seed)) +
			oscillation(t, 0.4 + hash01(i + 7, seed), 20 * s * f.intensity * depth, i)

		const radius =
			(24 + 70 * hash01(i + 47, seed)) * s * f.scale * depth * (1 + 0.2 * f.bass * f.intensity)

		drawRing(ctx, {
			x,
			y,
			radius,
			color: rgba(f.color2, 0.25 + 0.45 * depth + 0.2 * f.linePulse * f.intensity),
			angle: rotation(
				t,
				(0.2 + 0.5 * hash01(i + 3, seed)) * (i % 2 === 0 ? 1 : -1),
				hash01(i, seed),
			),
			spokes: 2 + (i % 3),
		})

		// Chain links connect neighbours on the same band every so often.
		if (i % 4 === 1 && i > 0) {
			drawChainLink(
				ctx,
				x,
				y,
				x + radius * 3,
				y + oscillation(t, 0.5, 12 * s, i + 1),
				radius * 0.5,
				rgba(f.color2, 0.18 * depth + 0.1 * f.treble * f.intensity),
			)
		}
	}

	// Central sprocket breathing with the beat and the bass.
	const hubR = 130 * s * f.scale * beatPulse * (1 + 0.2 * f.bass * f.intensity)
	drawRing(ctx, {
		x: width / 2,
		y: height * 0.5,
		radius: hubR,
		color: rgba(f.color2, 0.55 + 0.3 * f.linePulse),
		angle: rotation(t, 0.15),
		spokes: 6,
		lineWidth: Math.max(2, hubR * 0.06),
	})

	// Hero: custom SVG or a small bike orbiting the sprocket like a chain
	// going around — one lap every four beats when tempo is set.
	const lapHz = f.beat > 0 ? 1 / 4 : 0.1
	const orbit = rotation(t, lapHz)
	const ox = width / 2 + Math.cos(orbit) * hubR * 1.9
	const oy = height * 0.5 + Math.sin(orbit) * hubR * 1.9
	if (f.svg) {
		const img = f.svg as { width: number; height: number }
		const w = 120 * s * f.scale
		const ratio = img.width && img.height ? img.height / img.width : 0.6
		ctx.drawImage(f.svg, ox - w / 2, oy - (w * ratio) / 2, w, w * ratio)
	} else {
		drawHeroBike(ctx, null, {
			x: ox,
			y: oy,
			size: 20 * s * f.scale,
			color: rgba(f.color2, 0.7),
			wheelAngle: orbit * 3,
			pedalAngle: orbit * 2,
		})
	}
}
