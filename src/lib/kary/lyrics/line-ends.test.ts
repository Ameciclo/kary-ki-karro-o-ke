import { describe, expect, it } from 'vitest'
import { fillMissingLineEnds } from './line-ends'

function timing(lineIndex: number, start: number, duration?: number) {
	return { lineIndex, start, duration, wordTimings: [] }
}

describe('fillMissingLineEnds', () => {
	it('ends each open line at the next later line start', () => {
		const { timings, filled } = fillMissingLineEnds(
			[timing(1, 10), timing(2, 15, 2), timing(3, 20)],
			30,
		)

		expect(filled).toBe(2)
		expect(timings.map((t) => t.duration)).toEqual([5, 2, 10])
	})

	it('preserves explicit durations and ignores overlapping starts', () => {
		const { timings, filled } = fillMissingLineEnds(
			[timing(1, 10), timing(2, 10), timing(3, 18, 1), timing(4, 22)],
			25,
		)

		expect(filled).toBe(3)
		expect(timings.find((t) => t.lineIndex === 1)?.duration).toBe(8)
		expect(timings.find((t) => t.lineIndex === 2)?.duration).toBe(8)
		expect(timings.find((t) => t.lineIndex === 3)?.duration).toBe(1)
		expect(timings.find((t) => t.lineIndex === 4)?.duration).toBe(3)
	})

	it('leaves the last line open when media duration is unknown', () => {
		const { timings, filled } = fillMissingLineEnds([timing(1, 10)], 0)

		expect(filled).toBe(0)
		expect(timings[0].duration).toBeUndefined()
	})

	it('does not mutate the input timings', () => {
		const input = [timing(1, 1), timing(2, 3)]
		fillMissingLineEnds(input, 5)

		expect(input[0].duration).toBeUndefined()
	})
})
