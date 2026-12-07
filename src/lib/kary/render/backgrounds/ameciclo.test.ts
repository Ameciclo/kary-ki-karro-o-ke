import { describe, expect, it } from 'vitest'
import { AMECICLO_HEART, AMECICLO_HEART_R, CATRACA } from './art'

describe('ameciclo mark geometry', () => {
	it('catraca silhouette is a closed, centered, unit-radius rosette', () => {
		expect(CATRACA.length).toBeGreaterThanOrEqual(48)
		let maxR = 0
		let cx = 0
		let cy = 0
		for (const [x, y] of CATRACA) {
			expect(Number.isFinite(x)).toBe(true)
			expect(Number.isFinite(y)).toBe(true)
			maxR = Math.max(maxR, Math.hypot(x, y))
			cx += x
			cy += y
		}
		cx /= CATRACA.length
		cy /= CATRACA.length
		// Normalized: centroid at the origin, farthest point at radius 1.
		expect(Math.hypot(cx, cy)).toBeLessThan(0.1)
		expect(maxR).toBeGreaterThan(0.9)
		expect(maxR).toBeLessThanOrEqual(1.001)
	})

	it('heart silhouette is normalized and fits inside the catraca', () => {
		let maxR = 0
		for (const [x, y] of AMECICLO_HEART) {
			expect(Number.isFinite(x)).toBe(true)
			expect(Number.isFinite(y)).toBe(true)
			maxR = Math.max(maxR, Math.hypot(x, y))
		}
		expect(maxR).toBeGreaterThan(0.9)
		expect(maxR).toBeLessThanOrEqual(1.001)
		// The true relative size extracted from the source SVGs.
		expect(AMECICLO_HEART_R).toBeGreaterThan(0.5)
		expect(AMECICLO_HEART_R).toBeLessThan(0.7)
	})

	it('the rosette has ~12 lobes', () => {
		// Count local maxima of the radius over the closed curve. The outline is
		// sampled from bezier curves, so a peak may straddle two samples.
		let lobes = 0
		const n = CATRACA.length
		for (let i = 0; i < n; i++) {
			const r0 = Math.hypot(...CATRACA[(i - 1 + n) % n])
			const r1 = Math.hypot(...CATRACA[i])
			const r2 = Math.hypot(...CATRACA[(i + 1) % n])
			if (r1 > r0 && r1 >= r2) lobes++
		}
		expect(lobes).toBeGreaterThanOrEqual(10)
		expect(lobes).toBeLessThanOrEqual(14)
	})
})
