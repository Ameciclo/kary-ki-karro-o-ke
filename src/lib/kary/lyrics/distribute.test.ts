import { describe, expect, it } from 'vitest'
import { distributeBetweenAnchors } from './distribute'

describe('distributeBetweenAnchors', () => {
	it('spreads lines by syllable weight between the anchors', () => {
		const result = distributeBetweenAnchors([
			{ lineIndex: 1, text: 'eu vou de bicicleta', start: 10 },
			{ lineIndex: 2, text: 'pela cidade' },
			{ lineIndex: 3, text: 'sem parar no transito' },
			{ lineIndex: 4, text: 'e chego bem melhor', start: 20 },
		])

		expect(result).not.toBeNull()
		const starts = [...result!.starts.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v)
		expect(starts[0]).toBe(10)
		expect(starts[3]).toBe(20)
		// Monotonic, inside the anchor window (last start is the anchor itself).
		for (let i = 1; i < starts.length - 1; i++) {
			expect(starts[i]).toBeGreaterThan(starts[i - 1])
			expect(starts[i]).toBeLessThan(20)
		}
		// The heaviest line ("eu vou de bicicleta", 7 syllables) gets the longest span.
		const spans = [...result!.durations.values()]
		expect(spans[0]).toBeGreaterThan(spans[1])
	})

	it('sums the spans back into the anchor window', () => {
		const result = distributeBetweenAnchors([
			{ lineIndex: 1, text: 'aaa', start: 0 },
			{ lineIndex: 2, text: 'bbb' },
			{ lineIndex: 3, text: 'ccc', start: 9 },
		])

		const spans = [...result!.durations.values()]
		expect(spans.reduce((a, b) => a + b, 0)).toBeCloseTo(9, 3)
		expect(result!.durations.has(3)).toBe(false) // last line keeps its own duration
	})

	it('returns null without two anchors or with a reversed window', () => {
		expect(distributeBetweenAnchors([{ lineIndex: 1, text: 'x', start: 5 }])).toBeNull()
		expect(
			distributeBetweenAnchors([
				{ lineIndex: 1, text: 'x' },
				{ lineIndex: 2, text: 'y', start: 5 },
			]),
		).toBeNull()
		expect(
			distributeBetweenAnchors([
				{ lineIndex: 1, text: 'x', start: 5 },
				{ lineIndex: 2, text: 'y', start: 5 },
			]),
		).toBeNull()
		expect(
			distributeBetweenAnchors([
				{ lineIndex: 1, text: 'x', start: 9 },
				{ lineIndex: 2, text: 'y', start: 3 },
			]),
		).toBeNull()
	})
})
