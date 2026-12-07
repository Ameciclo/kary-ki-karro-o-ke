import { hash01 } from '../elements'
import { alpha, bike, disk, dust, finish, gear, scene, sky, sprite, wrap } from '../art'
import type { SceneFrame } from '../scene'

export function paintCyclingAbstract(f: SceneFrame): void {
	scene(f, (c, w, h, p, t) => {
		sky(c, w, h, p, 0.79, 0.73)
		const s = Math.min(w, h) * f.scale,
			pulse = 1 + 0.065 * f.bass * f.intensity + 0.035 * f.linePulse * f.intensity
		// Graphic wheel arcs sweeping out from opposite corners.
		for (let i = 0; i < 6; i++) {
			const r = s * (0.29 + i * 0.075) * pulse,
				a = t * 0.1 + i * 0.27
			c.beginPath()
			c.arc(w * 0.99, h * 0.82, r, a, a + Math.PI * 1.15)
			c.strokeStyle = alpha(p.light, 0.1 + i * 0.018)
			c.lineWidth = i % 2 ? 2 : 7
			c.lineCap = 'round'
			c.stroke()
			c.beginPath()
			c.arc(w * 0.03, h * 0.04, r * 0.82, -a, -a + Math.PI * 0.75)
			c.strokeStyle = alpha(p.accent, 0.13)
			c.lineWidth = 2
			c.stroke()
		}
		gear(c, w * 0.95, h * 0.84, s * 0.28 * pulse, t * 0.14, p, 0.32, 24)
		gear(c, w * 0.06, h * 0.07, s * 0.22, -t * 0.12, p, 0.29, 18)
		const n = Math.max(4, Math.min(30, Math.round(f.count)))
		for (let i = 0; i < n; i++) {
			const x = wrap(hash01(i + 28, f.seed) * (w + 200) - t * (12 + (i % 4) * 11), w + 200) - 100,
				y = h * (i % 2 ? 0.1 + hash01(i, f.seed) * 0.17 : 0.74 + hash01(i, f.seed) * 0.24)
			const r = (12 + hash01(i + 35, f.seed) * 32) * f.scale
			if (i % 4 === 0) gear(c, x, y, r, t * 0.25 + i, p, 0.15, 12)
			else {
				c.beginPath()
				c.arc(x, y, r, t * 0.3 + i, t * 0.3 + i + Math.PI * 1.4)
				c.lineWidth = 2
				c.strokeStyle = alpha(p.light, 0.12)
				c.stroke()
				disk(c, x, y, 2, alpha(p.light, 0.28))
			}
		}
		if (f.svg) sprite(c, f.svg, w * 0.73, h * 0.78, s * 0.21 * pulse, s * 0.21 * pulse)
		else bike(c, w * 0.76, h * 0.87, 36 * f.scale, t * 2.4, p, null, f.level)
		dust(c, w, h, f, p, t, 24)
		finish(c, w, h, p)
	})
}
