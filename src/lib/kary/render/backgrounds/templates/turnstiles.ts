// ---------------------------------------------------------------------------
// Template: spinning turnstiles (catracas) over a geometric grid — arms lock
// to the beat when the project tempo is set, hubs pulse with the bass, and
// the whole lattice breathes on line transitions.
// ---------------------------------------------------------------------------

import { rotation, oscillation } from '../movements'
import { drawTurnstile, hash01, rgba } from '../elements'
import { frameScale, type SceneFrame } from '../scene'

export function paintTurnstiles(f: SceneFrame): void {
	const { ctx, width, height, seed, time } = f
	const s = frameScale(f)
	const t = time * f.speed

	// Deep gradient backdrop
	const bg = ctx.createLinearGradient(0, 0, 0, height)
	bg.addColorStop(0, f.color1)
	bg.addColorStop(1, rgba(f.color1, 0.6))
	ctx.fillStyle = bg
	ctx.fillRect(0, 0, width, height)

	// Lattice of faint guide lines (the geometric pattern)
	ctx.strokeStyle = rgba(f.color2, 0.08 + 0.05 * f.level)
	ctx.lineWidth = Math.max(1, 2 * s)
	const step = width / 12
	for (let x = step; x < width; x += step) {
		ctx.beginPath()
		ctx.moveTo(x, 0)
		ctx.lineTo(x, height)
		ctx.stroke()
	}
	for (let y = step; y < height; y += step) {
		ctx.beginPath()
		ctx.moveTo(0, y)
		ctx.lineTo(width, y)
		ctx.stroke()
	}

	// Turnstiles: grid of count elements, alternating spin directions.
	const count = Math.max(4, Math.min(40, f.count))
	const cols = Math.max(2, Math.round(Math.sqrt(count * (width / height))))
	const rows = Math.max(2, Math.ceil(count / cols))
	const cellW = width / cols
	const cellH = height / rows

	// Beat-locked rotation: one full arm revolution per beat when tempo is set,
	// otherwise a gentle free spin.
	const beatHz = f.beat > 0 ? 1 : 0.25

	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			const idx = r * cols + c
			if (idx >= count) break
			const depth = (r + 1) / rows
			const dir = (r + c) % 2 === 0 ? 1 : -1
			const angle = rotation(t, beatHz * dir, hash01(idx, seed)) + f.beat * dir * Math.PI * (2 / 3)

			// Bass grows the arms; distance dims them (depth feel).
			const radius =
				Math.min(cellW, cellH) * 0.36 * (1 + 0.3 * f.bass * f.intensity) * (0.6 + 0.4 * depth)
			const float = oscillation(t, 0.5 + hash01(idx + 9, seed), 6 * s * f.intensity * (1 - depth))

			// Line transitions flash alternate elements.
			const flash = hash01(idx + 3, seed) < 0.5 ? f.linePulse : 0
			drawTurnstile(ctx, {
				x: c * cellW + cellW / 2,
				y: r * cellH + cellH / 2 + float,
				radius: radius * f.scale,
				color: rgba(f.color2, 0.35 + 0.5 * depth + 0.25 * flash * f.intensity),
				angle,
			})
		}
	}
}
