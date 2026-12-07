import { hash01 } from '../elements'
import { alpha, bike, disk, dust, finish, mix, moon, road, scene, sky, stroke, wrap } from '../art'
import type { SceneFrame } from '../scene'

export function paintCityBike(f: SceneFrame): void {
	scene(f, (c, w, h, p, t) => {
		sky(c, w, h, p, 0.79, 0.23)
		moon(c, w * 0.82, h * 0.19, Math.min(w, h) * 0.079, p, f.level * f.intensity)
		dust(c, w, h, f, p, t, 24)
		// Distant city, a middle layer of townhouses, and a dark promenade.
		const layers = [
			{ y: 0.66, step: 115, height: 125, speed: 12, ink: mix(p.base, p.accent, 0.24) },
			{ y: 0.79, step: 144, height: 181, speed: 28, ink: mix(p.dark, p.base, 0.78) },
			{ y: 0.88, step: 205, height: 126, speed: 58, ink: mix(p.dark, p.base, 0.42) },
		]
		layers.forEach((l, k) => {
			const step = l.step,
				n = Math.max(12, Math.ceil(w / step) + 4),
				period = n * step
			for (let i = 0; i < n; i++) {
				const id = i + k * 100,
					x = wrap(i * step - t * l.speed, period) - step * 2
				if (x > w + step) continue
				const bw = step * (0.68 + 0.28 * hash01(id + 8, f.seed)),
					bh = l.height * (0.56 + 0.8 * hash01(id + 4, f.seed)),
					y = h * l.y - bh
				c.fillStyle = l.ink
				c.fillRect(x, y, bw, bh + Math.max(0, h * (0.89 - l.y)))
				const style = Math.floor(hash01(id + 19, f.seed) * 4)
				if (style === 0) {
					c.beginPath()
					c.moveTo(x - 4, y)
					c.lineTo(x + bw * 0.5, y - bh * 0.18)
					c.lineTo(x + bw + 4, y)
					c.fill()
				}
				if (style === 1) {
					c.fillRect(x + bw * 0.15, y - bh * 0.12, bw * 0.7, bh * 0.12)
					c.fillRect(x + bw * 0.41, y - bh * 0.24, bw * 0.18, bh * 0.13)
				}
				if (style === 2) {
					c.fillRect(x - 3, y - 7, bw + 6, 8)
				}
				c.fillStyle = alpha(p.light, k === 0 ? 0.055 : 0.12)
				c.fillRect(x + bw * 0.91, y, bw * 0.07, bh)
				if (k !== 0) {
					const cols = Math.max(2, Math.floor(bw / 30)),
						rows = Math.max(1, Math.floor(bh / 35))
					for (let j = 0; j < cols; j++)
						for (let q = 0; q < rows; q++) {
							if (hash01(id * 91 + j * 17 + q, f.seed) < 0.43) continue
							const wx = x + ((j + 0.6) * bw) / cols,
								wy = y + ((q + 0.65) * bh) / rows
							c.fillStyle = alpha(
								p.light,
								0.12 + 0.12 * hash01(id * 19 + j * 9 + q, f.seed) + 0.06 * f.bass * f.intensity,
							)
							c.fillRect(wx, wy, Math.min(9, (bw / cols) * 0.27), Math.min(15, (bh / rows) * 0.45))
						}
				}
			}
			c.fillStyle = l.ink
			c.fillRect(0, h * l.y, w, h * (0.89 - l.y) + 1)
		})
		// Trees and lamps at the waterfront; no busy marks behind the lyrics.
		const promenade = h * 0.88
		for (let i = 0; i < Math.ceil(w / 235) + 3; i++) {
			const x = wrap(i * 235 - t * 84, (Math.ceil(w / 235) + 3) * 235) - 160
			if (i % 2 === 0) {
				stroke(
					c,
					[
						[x, promenade],
						[x, promenade - 98],
					],
					alpha(p.light, 0.26),
					3,
				)
				stroke(
					c,
					[
						[x, promenade - 98],
						[x + 17, promenade - 98],
					],
					alpha(p.light, 0.35),
					3,
				)
				disk(c, x + 18, promenade - 96, 4, alpha(p.light, 0.82))
				disk(c, x + 18, promenade - 96, 13, alpha(p.light, 0.07))
			} else {
				stroke(
					c,
					[
						[x, promenade],
						[x, promenade - 54],
					],
					p.dark,
					7,
				)
				for (let j = 0; j < 3; j++)
					disk(c, x + (j - 1) * 14, promenade - 55 - (j % 2) * 12, 24, p.dark)
			}
		}
		road(c, w, h, promenade, p, t, 155)
		const r = Math.min(62, Math.min(w, h) * 0.074) * f.scale
		bike(
			c,
			w * 0.67 + Math.sin(t * 0.5) * 12,
			promenade + 8 - Math.sin(t * 2.2) * 1.8 - f.linePulse * 2 * f.intensity,
			r,
			(t * 155) / Math.max(r, 12),
			p,
			f.svg,
			f.bass * f.intensity,
		)
		finish(c, w, h, p)
	})
}
