import { describe, expect, it } from 'vitest'
import { animationThemes, hash01 } from './animation'

describe('animation', () => {
	it('exposes the theme catalogue with labels', () => {
		expect(animationThemes.map((t) => t.id)).toEqual([
			'aurora',
			'waves',
			'particles',
			'starfield',
			'bubbles',
		])
		for (const theme of animationThemes) {
			expect(theme.label.length).toBeGreaterThan(3)
		}
	})

	it('hash01 is deterministic and in [0, 1)', () => {
		for (let i = 0; i < 200; i++) {
			const value = hash01(i, 42)
			expect(value).toBeGreaterThanOrEqual(0)
			expect(value).toBeLessThan(1)
			expect(value).toBe(hash01(i, 42)) // same inputs, same output
		}
	})

	it('hash01 differs across indices and seeds', () => {
		const values = new Set<number>()
		for (let i = 0; i < 50; i++) {
			values.add(hash01(i, 1))
			values.add(hash01(1, i))
		}
		// A 100-value sample from a 32-bit hash must not collide meaningfully.
		expect(values.size).toBeGreaterThan(80)
	})
})
