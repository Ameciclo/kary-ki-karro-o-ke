import { hash01 } from '../elements'
import { alpha, bike, disk, dust, finish, mix, moon, road, scene, sky, stroke, wrap } from '../art'
import type { SceneFrame } from '../scene'

export function paintNatureBike(f: SceneFrame): void {
	scene(f, (c, w, h, p, t) => {
		sky(c, w, h, p, 0.22, 0.24)
		moon(c, w * 0.19, h * 0.2, Math.min(w, h) * 0.085, p, f.level * f.intensity)
		dust(c, w, h, f, p, t, 16)
		// Long contours, like a screen-printed landscape in layered inks.
		const hills = [
			{ y: 0.59, amp: 0.075, speed: 0.045, col: mix(p.base, p.accent, 0.36) },
			{ y: 0.68, amp: 0.078, speed: 0.075, col: mix(p.base, p.accent, 0.22) },
			{ y: 0.77, amp: 0.06, speed: 0.12, col: mix(p.dark, p.base, 0.79) },
			{ y: 0.86, amp: 0.033, speed: 0.19, col: mix(p.dark, p.base, 0.46) },
		]
		hills.forEach((l, k) => {
			const y = (x: number) =>
				h *
				(l.y +
					l.amp *
						(Math.sin(x / 360 + t * l.speed + k * 1.8 + hash01(k, f.seed) * 4) * 0.67 +
							Math.sin(x / 153 + t * l.speed * 1.4 + k) * 0.24 +
							Math.sin(x / 82 + t * l.speed) * 0.09))
			c.beginPath()
			c.moveTo(0, h)
			for (let x = 0; x < w + 12; x += 12) c.lineTo(x, y(x))
			c.lineTo(w, h)
			c.closePath()
			c.fillStyle = l.col
			c.fill()
			if (k < 3) {
				c.beginPath()
				for (let x = 0; x < w + 12; x += 12) {
					const yy = y(x) + 9
					x ? c.lineTo(x, yy) : c.moveTo(x, yy)
				}
				c.strokeStyle = alpha(p.light, 0.055)
				c.lineWidth = 2
				c.stroke()
			}
		})
		// Quiet curved wisps rather than cartoon clouds.
		for (let i = 0; i < 4; i++) {
			const x = wrap(hash01(i + 10, f.seed) * (w + 350) - t * (6 + i), w + 350) - 175,
				y = h * (0.19 + hash01(i + 21, f.seed) * 0.23)
			c.beginPath()
			c.moveTo(x - 120, y)
			c.bezierCurveTo(x - 30, y - 13, x + 40, y + 4, x + 120, y - 5)
			c.strokeStyle = alpha(p.light, 0.1)
			c.lineWidth = 2
			c.stroke()
		}
		const ground = h * 0.89,
			count = Math.max(5, Math.min(25, Math.round(f.count))),
			period = Math.max(w + 440, count * 135)
		for (let i = 0; i < count; i++) {
			const x = wrap((i * period) / count - t * 83, period) - 220,
				size = 38 + hash01(i + 48, f.seed) * 50,
				sway = Math.sin(t * 0.9 + i) * size * 0.035 * f.intensity
			c.save()
			c.translate(x, ground)
			c.scale(f.scale, f.scale)
			const ink = mix(p.dark, p.base, 0.2)
			stroke(
				c,
				[
					[0, 0],
					[sway, -size * 0.7],
					[sway + 2, -size * 1.5],
				],
				ink,
				Math.max(3, size * 0.09),
			)
			if (i % 4 === 0) {
				// palm silhouette
				for (let j = 0; j < 5; j++) {
					const dx = (j - 2) * size * 0.47
					c.beginPath()
					c.moveTo(sway, -size * 1.5)
					c.quadraticCurveTo(dx * 0.5, -size * 1.85, dx, -size * (1.28 + Math.abs(j - 2) * 0.03))
					c.strokeStyle = ink
					c.lineWidth = 6
					c.lineCap = 'round'
					c.stroke()
				}
			} else {
				for (let j = 0; j < 5; j++) {
					const a = (j * Math.PI * 2) / 5
					disk(
						c,
						sway + Math.cos(a) * size * 0.29,
						-size * 1.18 + Math.sin(a) * size * 0.31,
						size * 0.34,
						ink,
					)
				}
			}
			c.restore()
		}
		road(c, w, h, ground, p, t, 135)
		const r = Math.min(65, Math.min(w, h) * 0.075) * f.scale
		bike(
			c,
			w * 0.66 + Math.sin(t * 0.45) * 14,
			ground + 8 - Math.sin(t * 2) * 2,
			r,
			(t * 135) / Math.max(12, r),
			p,
			f.svg,
			f.bass * f.intensity,
		)
		// Little foreground grasses.
		for (let i = 0; i < 16; i++) {
			const x = wrap((i * (w + 100)) / 16 - t * 150, w + 100) - 50,
				y = h - 8
			stroke(
				c,
				[
					[x, y],
					[x - 5, y - 12],
					[x - 8, y - 17],
				],
				alpha(p.accent, 0.22),
				2,
			)
		}
		finish(c, w, h, p)
	})
}
