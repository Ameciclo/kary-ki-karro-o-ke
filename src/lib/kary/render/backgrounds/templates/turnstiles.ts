import { hash01 } from '../elements'
import { amecicloMark, alpha, dust, finish, gear, scene, sky, sprite, wrap } from '../art'
import type { SceneFrame } from '../scene'

export function paintTurnstiles(f: SceneFrame): void {
	scene(f, (c, w, h, p, t) => {
		sky(c, w, h, p, 0.85, 0.56)
		const pulse = 1 + 0.075 * f.bass * f.intensity + 0.035 * f.linePulse * f.intensity
		// Deliberately asymmetric poster composition: large cropped chainrings at edges.
		const size = Math.min(w, h) * f.scale
		gear(c, w * 0.08, h * 0.77, size * 0.36 * pulse, t * 0.22, p, 0.4, 26)
		gear(c, w * 0.93, h * 0.21, size * 0.32 * pulse, -t * 0.24, p, 0.46, 24)
		gear(c, w * 0.91, h * 0.91, size * 0.2, t * 0.37, p, 0.25, 18)
		// Central Ameciclo mark: the catraca spins slowly while its heart
		// pulses with the bass — quiet enough to sit behind the reading field.
		amecicloMark(c, w * 0.5, h * 0.52, size * 0.34, p, {
			gearAngle: t * 0.16,
			heartScale: pulse,
			opacity: 0.4,
		})
		const n = Math.max(3, Math.min(18, Math.round(f.count)))
		for (let i = 0; i < n; i++) {
			const right = i % 2 === 1,
				x = w * (right ? 0.77 + 0.23 * hash01(i + 30, f.seed) : 0.23 * hash01(i + 30, f.seed)),
				y = wrap(hash01(i + 5, f.seed) * h - t * (7 + hash01(i, f.seed) * 10), h)
			const r = (22 + hash01(i + 21, f.seed) * 45) * f.scale
			gear(c, x, y, r, (i % 2 ? 1 : -1) * t * 0.25 + i, p, 0.09 + 0.08 * hash01(i + 93, f.seed), 12)
		}
		// Thin graphic arcs add rhythm, without taking over the reading field.
		for (let i = 0; i < 4; i++) {
			c.beginPath()
			c.arc(w * 0.08, h * 0.77, size * (0.41 + i * 0.055), -1.23, -0.31)
			c.strokeStyle = alpha(p.light, 0.1)
			c.lineWidth = 1.5
			c.stroke()
		}
		if (f.svg) {
			c.save()
			c.translate(w * 0.84, h * 0.81)
			c.rotate(t * 0.15)
			sprite(c, f.svg, 0, 0, size * 0.22 * pulse, size * 0.22 * pulse)
			c.restore()
		}
		dust(c, w, h, f, p, t, 18)
		finish(c, w, h, p)
	})
}
