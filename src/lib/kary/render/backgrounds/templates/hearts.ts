import { hash01 } from '../elements'
import { amecicloMark, alpha, dust, finish, heart, scene, sky, sprite, TAU, wrap } from '../art'
import type { SceneFrame } from '../scene'

export function paintHearts(f: SceneFrame): void {
	scene(f, (c, w, h, p, t) => {
		sky(c, w, h, p, 0.19, 0.73)
		const beat = (1 + Math.cos(f.beat * TAU)) / 2
		const pulse = 1 + (0.035 * beat + 0.065 * f.bass + 0.04 * f.linePulse) * f.intensity
		const s = Math.min(w, h) * f.scale
		// Nested linework hearts still frame the corners.
		for (let i = 0; i < 4; i++)
			heart(
				c,
				w * 0.16,
				h * 0.76,
				s * (0.18 + i * 0.048) * pulse,
				-0.16,
				p,
				0.2 - i * 0.035,
				i === 0,
			)
		for (let i = 0; i < 3; i++)
			heart(c, w * 0.91, h * 0.17, s * (0.19 + i * 0.057) * pulse, 0.18, p, 0.2 - i * 0.04, i === 0)

		// Hero: the Ameciclo catraca-coração, centered and pulsing with the
		// music. Every cycle the catraca lifts and spins away — the heart
		// keeps beating alone — then everything snaps back together. Line
		// transitions make it flutter briefly.
		const period = 7.5
		const cycle = wrap(t, period) / period
		const cycleLift = cycle < 0.3 ? Math.sin((cycle / 0.3) * Math.PI) ** 0.8 : 0
		const lift = Math.max(cycleLift, f.linePulse * 0.45) * f.intensity
		const r = s * 0.3
		const x = w * 0.5
		const y = h * 0.52
		const glow = c.createRadialGradient(x, y - r * lift * 0.62, r * 0.2, x, y, r * 2.7)
		glow.addColorStop(0, alpha(p.accent, 0.15 + lift * 0.08))
		glow.addColorStop(1, alpha(p.accent, 0))
		c.fillStyle = glow
		c.fillRect(x - r * 2.7, y - r * 2.7, r * 5.4, r * 5.4)
		amecicloMark(c, x, y, r, p, {
			lift,
			gearAngle: t * 0.22 + lift * 2.6,
			gearScale: 1 + lift * 0.38,
			heartScale: pulse,
		})

		// Floating marks: a seeded mix of small catraca-hearts and hearts.
		const n = Math.max(3, Math.min(32, Math.round(f.count)))
		for (let i = 0; i < n; i++) {
			const fx =
				w * ((i % 2 === 0 ? 0.035 : 0.73) + hash01(i + 19, f.seed) * 0.23) +
				Math.sin(t * 0.55 + i) * 12
			const fy =
				wrap(hash01(i + 7, f.seed) * (h + 160) - t * (12 + hash01(i + 31, f.seed) * 16), h + 160) -
				80
			const fr = (13 + hash01(i + 45, f.seed) * 29) * f.scale
			if (hash01(i + 13, f.seed) < 0.45) {
				amecicloMark(c, fx, fy, fr, p, {
					gearAngle: t * 0.5 + i,
					heartScale: 1 + 0.05 * Math.sin(t * 2 + i),
					opacity: 0.16 + 0.15 * hash01(i + 13, f.seed),
				})
			} else {
				heart(
					c,
					fx,
					fy,
					fr * pulse,
					Math.sin(t * 0.3 + i) * 0.22,
					p,
					0.13 + 0.15 * hash01(i + 13, f.seed),
					i % 3 === 0,
				)
			}
		}
		if (f.svg) sprite(c, f.svg, w * 0.16, h * 0.76, s * 0.29 * pulse, s * 0.29 * pulse)
		dust(c, w, h, f, p, t, 32)
		finish(c, w, h, p)
	})
}
