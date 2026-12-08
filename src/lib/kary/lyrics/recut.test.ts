import { describe, expect, it } from 'vitest'
import { recutLinesFromWords } from './recut'

/** One old line with 12 words: offsets 0..4.4s step 0.4, duration 0.4 each. */
function longLine(): {
	lineIndex: number
	start: number
	duration: number
	wordTimings: { offset: number; duration: number }[]
} {
	return {
		lineIndex: 1,
		start: 10,
		duration: 4.8,
		wordTimings: Array.from({ length: 12 }, (_, i) => ({
			offset: i * 0.4,
			duration: 0.4,
		})),
	}
}

describe('recutLinesFromWords', () => {
	it('splits a long line at the new breaks with word-accurate times', () => {
		const first = 'Diga seu doutor novidades,' // 4 words
		const second = 'já faz tempo que eu espero mais chamada do senhor.' // 8 words
		const { timings, wordAccurate, untimed } = recutLinesFromWords([longLine()], [first, second])

		expect(wordAccurate).toBe(2)
		expect(untimed).toBe(0)
		expect(timings[0]).toMatchObject({
			lineIndex: 1,
			start: 10,
			duration: 1.6, // 4 words × 0.4
		})
		expect(timings[0].wordTimings).toHaveLength(4)
		expect(timings[0].wordTimings[0]).toMatchObject({ offset: 0, duration: 0.4 })
		expect(timings[1]).toMatchObject({
			lineIndex: 2,
			start: 11.6, // 5th word
			duration: 3.2, // 8 words × 0.4
		})
		expect(timings[1].wordTimings).toHaveLength(8)
		// Word offsets restart relative to the new line.
		expect(timings[1].wordTimings[0]).toMatchObject({ offset: 0, duration: 0.4 })
	})

	it('carries over into the next old line when breaks merge across it', () => {
		const a = longLine() // 12 words, 10s→14.8
		const b = {
			lineIndex: 2,
			start: 15,
			duration: 2,
			wordTimings: longLine().wordTimings.slice(0, 4),
		}

		// One huge new line (16 words) spans both old lines: clamps at line A's end.
		const text =
			'um dois tres quatro cinco seis sete oito nove dez onze doze treze quatorze quinze dezesseis'
		const { timings } = recutLinesFromWords([a, b], [text])
		expect(timings[0]).toMatchObject({ lineIndex: 1, start: 10, duration: 4.8 })

		// The next new line picks up at the second old line's first word.
		const { timings: t2 } = recutLinesFromWords([a, b], [text, 'continuação aqui'])
		expect(t2[1]).toMatchObject({ lineIndex: 2, start: 15 })
	})

	it('passes old lines without word timings through 1:1', () => {
		const { timings, wordAccurate } = recutLinesFromWords(
			[{ lineIndex: 1, start: 5, duration: 3, wordTimings: [] }],
			['uma linha qualquer'],
		)
		expect(wordAccurate).toBe(0)
		expect(timings[0]).toMatchObject({ lineIndex: 1, start: 5, duration: 3 })
	})

	it('marks new lines beyond the old coverage as untimed', () => {
		const { timings, untimed } = recutLinesFromWords(
			[{ lineIndex: 1, start: 10, duration: 1, wordTimings: [{ offset: 0, duration: 1 }] }],
			['uma palavra', 'linha extra sem tempo'],
		)
		expect(timings).toHaveLength(1)
		expect(untimed).toBe(1)
	})

	it('keeps ordering stable regardless of stored lineIndex order', () => {
		const a = longLine()
		const { timings } = recutLinesFromWords(
			[a, { ...a, lineIndex: 0 }],
			['um dois tres', 'quatro cinco seis'],
		)
		expect(timings[0].lineIndex).toBe(1)
		expect(timings[0].start).toBe(10)
	})
})
