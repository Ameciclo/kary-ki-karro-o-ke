import { describe, expect, it } from 'vitest'
import type { InterludeTiming, LineTiming } from '../kary'
import { parseLyrics } from './parser'
import { createTombstone, diffLines, reconcile } from './reconcile'

function nodes(text: string) {
	return parseLyrics(text).nodes
}

function lt(lineIndex: number, start: number, words: number[] = []): LineTiming {
	return { lineIndex, start, wordTimings: words.map((offset) => ({ offset })) }
}

/** Run reconcile from old text → new text with given timings. */
function run(
	oldText: string,
	newText: string,
	timing: LineTiming[],
	interludes: InterludeTiming[] = [],
	tombstone = createTombstone(),
) {
	return {
		...reconcile(nodes(oldText), nodes(newText), timing, interludes, tombstone),
		tombstone,
	}
}

describe('diffLines', () => {
	it('identity when sequences match', () => {
		const d = diffLines(['a', 'b', 'c'], ['a', 'b', 'c'])
		expect([...d.lineMap.entries()]).toEqual([
			[1, 1],
			[2, 2],
			[3, 3],
		])
		expect(d.removedOrdinals).toEqual([])
		expect(d.substituted.size).toBe(0)
	})

	it('pairs an in-line edit as substitution', () => {
		const d = diffLines(['a', 'b'], ['a', 'B'])
		expect(d.lineMap.get(2)).toBe(2)
		expect(d.substituted.has(2)).toBe(true)
		expect(d.removedOrdinals).toEqual([])
	})

	it('detects a line split at a comma as a run of new lines', () => {
		const old = ['Diga seu doutor novidades, já faz tempo que eu espero mais chamada do senhor.']
		const split = [
			'Diga seu doutor novidades,',
			'já faz tempo que eu espero mais chamada do senhor.',
		]
		const d = diffLines(old, split)
		expect(d.lineMap.get(1)).toBe(1)
		expect([...d.splitRuns.entries()]).toEqual([[1, 1]])
		expect(d.substituted.size).toBe(0)
	})
})

describe('reconcile — splits (Enter at the commas)', () => {
	// The transcribe flow: whisper lines are long (split by singer pauses);
	// the user presses Enter at commas and the sync must follow.
	// 14 words × 0.4s each, matching the sentence below.
	const wordTimings = Array.from({ length: 14 }, (_, i) => ({
		offset: i * 0.4,
		duration: 0.4,
	}))
	const longTiming: LineTiming = {
		lineIndex: 1,
		start: 10,
		duration: 5.6,
		wordTimings,
	}

	it('distributes word-anchored times across the new lines', () => {
		const oldText = 'Diga seu doutor novidades, já faz tempo que eu espero mais chamada do senhor.'
		const newText = 'Diga seu doutor novidades,\njá faz tempo que eu espero mais chamada do senhor.'
		const { timing } = run(oldText, newText, [longTiming])

		expect(timing).toHaveLength(2)
		const [first, second] = [...timing].sort((a, b) => a.lineIndex - b.lineIndex)
		expect(first).toMatchObject({ lineIndex: 1, start: 10, duration: 1.6 })
		expect(first.wordTimings).toHaveLength(4)
		expect(first.wordTimings[0]).toMatchObject({ offset: 0, duration: 0.4 })
		expect(second).toMatchObject({ lineIndex: 2, start: 11.6, duration: 4 })
		expect(second.wordTimings).toHaveLength(10)
		expect(second.wordTimings[0]).toMatchObject({ offset: 0, duration: 0.4 })
	})

	it('handles many splits at once across a whole transcription', () => {
		const line = (i: number, start: number): LineTiming => ({
			lineIndex: i,
			start,
			duration: 4.8,
			wordTimings: Array.from({ length: 12 }, (_, k) => ({
				offset: k * 0.4,
				duration: 0.4,
			})),
		})
		const oldText = [
			'um dois tres quatro, cinco seis sete oito nove dez onze doze',
			'treze quatorze quinze, dezesseis dezessete dezoito dezenove vinte',
		].join('\n')
		const newText = [
			'um dois tres quatro',
			'cinco seis sete oito nove dez onze doze',
			'treze quatorze quinze',
			'dezesseis dezessete dezoito dezenove vinte',
		].join('\n')
		const { timing } = run(oldText, newText, [line(1, 10), line(2, 20)])

		expect(timing).toHaveLength(4)
		const starts = [...timing].sort((a, b) => a.lineIndex - b.lineIndex).map((t) => t.start)
		expect(starts[0]).toBe(10)
		expect(starts[2]).toBe(20)
	})

	it('shares the window proportionally when word anchors do not cover the words', () => {
		// Whisper sometimes drops a word anchor: counts mismatch → proportional.
		const partialAnchors: LineTiming = {
			lineIndex: 1,
			start: 10,
			duration: 6,
			wordTimings: [{ offset: 0, duration: 0.4 }], // 1 anchor, 8 words
		}
		const oldText = 'a b c d, e f g h'
		const newText = 'a b c d\ne f g h'
		const { timing } = run(oldText, newText, [partialAnchors])

		expect(timing).toHaveLength(2)
		const [first, second] = [...timing].sort((a, b) => a.lineIndex - b.lineIndex)
		expect(first.start).toBe(10)
		expect(first.duration).toBe(3)
		expect(second.start).toBe(13)
		expect(second.duration).toBe(3)
	})
})

describe('reconcile — line timings', () => {
	it('shifts timings when lines inserted at start', () => {
		const { timing } = run('A\nB\nC', 'X\nY\nA\nB\nC', [lt(1, 1), lt(2, 2), lt(3, 3)])
		const byStart = Object.fromEntries(timing.map((t) => [t.start, t.lineIndex]))
		expect(byStart).toEqual({ 1: 3, 2: 4, 3: 5 })
	})

	it('drops + shifts when a line is deleted at start', () => {
		const { timing, tombstone } = run('A\nB\nC', 'B\nC', [lt(1, 1), lt(2, 2), lt(3, 3)])
		const byStart = Object.fromEntries(timing.map((t) => [t.start, t.lineIndex]))
		expect(byStart).toEqual({ 2: 1, 3: 2 })
		expect(tombstone.map((e) => e.text)).toEqual(['A'])
	})

	it('count-equal shift does not strand timings on the wrong line', () => {
		// A deleted at top, F added at bottom — count stays 5 but everything slid.
		const { timing } = run('A\nB\nC\nD\nE', 'B\nC\nD\nE\nF', [lt(1, 1), lt(5, 5)])
		const byStart = Object.fromEntries(timing.map((t) => [t.start, t.lineIndex]))
		// E's timing (start 5) should land on ordinal 4 (E's new position), not 5 (F).
		expect(byStart[5]).toBe(4)
		// A's timing (start 1) is removed, not left on B.
		expect(byStart[1]).toBeUndefined()
	})

	it('keeps word timings through an edit with the same word count', () => {
		const { timing } = run('hello world', 'hallo world', [lt(1, 1, [0, 0.5])])
		expect(timing[0].lineIndex).toBe(1)
		expect(timing[0].wordTimings).toHaveLength(2)
	})

	it('clears word timings when the word count changes', () => {
		const { timing } = run('hello world', 'hello', [lt(1, 1, [0, 0.5])])
		expect(timing[0].lineIndex).toBe(1)
		expect(timing[0].start).toBe(1)
		expect(timing[0].wordTimings).toHaveLength(0)
	})
})

describe('reconcile — tombstone', () => {
	it('restores a timing when a deleted line is re-inserted (undo)', () => {
		const tombstone = createTombstone()
		// Edit 1: delete line A.
		const step1 = run('A\nB', 'B', [lt(1, 7, [0]), lt(2, 9)], [], tombstone)
		expect(step1.tombstone.map((e) => e.text)).toEqual(['A'])
		// Edit 2: re-insert A at the top (undo).
		const step2 = run('B', 'A\nB', step1.timing, [], tombstone)
		const a = step2.timing.find((t) => t.lineIndex === 1)
		expect(a?.start).toBe(7)
		expect(a?.wordTimings).toHaveLength(1)
		expect(step2.tombstone).toHaveLength(0)
	})

	it('rescues a line moved within a single edit', () => {
		// A moved from top to bottom in one edit.
		const { timing } = run('A\nB\nC', 'B\nC\nA', [lt(1, 1), lt(2, 2), lt(3, 3)])
		const byStart = Object.fromEntries(timing.map((t) => [t.start, t.lineIndex]))
		expect(byStart).toEqual({ 1: 3, 2: 1, 3: 2 })
	})
})

describe('reconcile — interludes', () => {
	it('remaps an override when an interlude is inserted before it', () => {
		const old = 'A\nB\n[interlude]\nC'
		const next = '[interlude]\nA\nB\n[interlude]\nC'
		const { interludes } = run(old, next, [], [{ index: 0, start: 5 }])
		expect(interludes).toEqual([{ index: 1, start: 5 }])
	})

	it('drops an override when its interlude is removed (positional fallback)', () => {
		const old = 'A\n[interlude]\n[interlude]\nB'
		const next = 'A\n[interlude]\nB'
		const { interludes } = run(
			old,
			next,
			[],
			[
				{ index: 0, start: 3 },
				{ index: 1, start: 7 },
			],
		)
		expect(interludes).toEqual([{ index: 0, start: 3 }])
	})
})
