// ---------------------------------------------------------------------------
// Template: bike riding through the city — three parallax bands of buildings,
// drifting road markings, wheels locked to the road speed, bass-reactive
// window glow and a line-transition bob.
// ---------------------------------------------------------------------------

import { oscillation, parallaxFactor, repetition } from '../movements'
import { drawBuilding, drawHeroBike, hash01, rgba } from '../elements'
import { frameScale, type SceneFrame } from '../scene'

export function paintCityBike(f: SceneFrame): void {
	const { ctx, width, height, seed, time } = f
	const s = frameScale(f)
	const t = time * f.speed

	// Sky gradient + sun
	const sky = ctx.createLinearGradient(0, 0, 0, height)
	sky.addColorStop(0, f.color1)
	sky.addColorStop(1, rgba(f.color2, 0.35))
	ctx.fillStyle = sky
	ctx.fillRect(0, 0, width, height)

	const sunPulse = 1 + 0.12 * f.bass * f.intensity
	ctx.fillStyle = rgba(f.color2, 0.85)
	ctx.beginPath()
	ctx.arc(width * 0.82, height * 0.18, 60 * s * sunPulse, 0, Math.PI * 2)
	ctx.fill()

	// Three parallax bands of buildings (far → near), conveyor-wrapped.
	const bands = [
		{ depth: 0.25, base: 0.72, maxH: 0.3, alpha: 0.35, count: 14, width: 0.09 },
		{ depth: 0.55, base: 0.8, maxH: 0.38, alpha: 0.55, count: 10, width: 0.12 },
		{ depth: 1, base: 0.9, maxH: 0.45, alpha: 0.8, count: 8, width: 0.14 },
	]

	bands.forEach((band, bi) => {
		const groundY = height * band.base
		const span = width * (band.count * band.width)
		const drift = repetition(t, 40 * s * parallaxFactor(band.depth), span)

		for (let i = 0; i < band.count + 1; i++) {
			const idx = i + bi * 100
			const bw = width * band.width * (0.7 + 0.6 * hash01(idx, seed))
			const bh = height * band.maxH * (0.45 + 0.55 * hash01(idx + 7, seed))
			// Evenly spaced slots, wrapped by the conveyor offset.
			let x = -drift + (i * span) / band.count
			x = (((x % span) + span) % span) - bw
			drawBuilding(ctx, {
				x,
				groundY,
				width: bw,
				height: bh,
				color: rgba(f.color1, band.alpha + 0.15),
				windowColor: f.color2,
				seedIndex: idx,
				lit: 0.4 + 0.6 * f.bass * (0.3 + f.intensity),
			})
		}
	})

	// Road with markings drifting at foreground speed
	const roadY = height * 0.9
	ctx.fillStyle = rgba(f.color1, 0.9)
	ctx.fillRect(0, roadY, width, height - roadY)
	ctx.fillStyle = rgba(f.color2, 0.5 + 0.5 * f.linePulse * f.intensity)
	const markSpan = width * 0.2
	const markDrift = repetition(t, 260 * s, markSpan)
	for (let i = 0; i < 6; i++) {
		let x = i * markSpan - markDrift
		x = (((x % (markSpan * 6)) + markSpan * 6) % (markSpan * 6)) - markSpan
		ctx.fillRect(x, roadY + (height - roadY) * 0.42, markSpan * 0.3, 6 * s)
	}

	// Hero bike: fixed near the left, wheels locked to the road speed, bobbing
	// on bass and hopping slightly at each line transition.
	const roadSpeed = 260 * s // matches the markings
	const wheelAngle = (t * roadSpeed) / (46 * s) // wheel circumference ≈ 2πr
	const bob = oscillation(t, 1.6, 3 * s * (0.4 + f.intensity)) - f.linePulse * 8 * s
	drawHeroBike(ctx, f.svg, {
		x: width * 0.36,
		y: roadY + bob,
		size: 46 * s * f.scale,
		color: rgba(f.color2, 0.95),
		wheelAngle,
		pedalAngle: wheelAngle * 0.55 + f.beat * Math.PI,
	})

	// Beat indicator: thin pulse line under the road, synced when tempo is set.
	if (f.beat > 0) {
		ctx.fillStyle = rgba(f.color2, 0.25 * (1 - f.beat) * f.intensity)
		ctx.fillRect(0, roadY - 3 * s, width, 3 * s)
	}
}
