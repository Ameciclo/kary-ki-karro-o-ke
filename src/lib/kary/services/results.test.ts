import { describe, expect, it } from 'vitest'
import { stableTsToTimings, transcriptionToLyrics } from './results'

const alignDict = {
	language: 'pt',
	segments: [
		{
			text: 'eu vou de bicicleta',
			start: 10.0,
			end: 12.5,
			words: [
				{ word: 'eu', start: 10.0, end: 10.3, probability: 0.9 },
				{ word: 'vou', start: 10.3, end: 10.8, probability: 0.8 },
			],
		},
		{
			text: 'pela cidade',
			start: 12.5,
			end: 14.0,
			words: [
				{ word: 'pela', start: 12.5, end: 12.9, probability: 0.3 },
				{ word: 'cidade', start: 12.9, end: 14.0, probability: 0.4 },
			],
		},
		{ text: '', start: 15, end: 15, words: [] },
	],
}

describe('stableTsToTimings', () => {
	it('maps segments 1:1 to 1-based line timings with relative words', () => {
		const { timings, alignedLines } = stableTsToTimings(alignDict)

		expect(alignedLines).toBe(2)
		expect(timings[0]).toMatchObject({ lineIndex: 1, start: 10, duration: 2.5 })
		expect(timings[0].wordTimings).toEqual([
			{ offset: 0, duration: 0.3 },
			{ offset: 0.3, duration: 0.5 },
		])
		expect(timings[1]).toMatchObject({ lineIndex: 2, start: 12.5, duration: 1.5 })
	})

	it('flags low-confidence lines for manual review', () => {
		const { lowConfidence } = stableTsToTimings(alignDict)
		expect(lowConfidence).toEqual([2])
	})

	it('skips empty segments and tolerates missing fields', () => {
		const { timings } = stableTsToTimings({ segments: [{ text: 'x' }, {}] })
		expect(timings).toEqual([{ lineIndex: 1, start: 0, wordTimings: [] }])
	})
})

const transcribeFile = {
	language: 'pt',
	segments: [
		{
			text: ' primeira linha ',
			start: 0.5,
			end: 2.5,
			words: [
				{ word: 'primeira', start: 0.5, end: 1.2 },
				{ word: 'linha', start: 1.2, end: 2.0 },
			],
		},
		{ text: '', start: 2.5, end: 3 },
		{ text: 'segunda linha', start: 3.2, end: 5.0, words: [] },
	],
}

describe('transcriptionToLyrics', () => {
	it('builds lyric text and timings, one line per segment (empties dropped)', () => {
		const { text, timings, segmentCount, language } = transcriptionToLyrics(transcribeFile)

		expect(text).toBe('primeira linha\nsegunda linha')
		expect(segmentCount).toBe(2)
		expect(language).toBe('pt')
		expect(timings[0]).toMatchObject({ lineIndex: 1, start: 0.5, duration: 2 })
		expect(timings[0].wordTimings).toEqual([
			{ offset: 0, duration: 0.7 },
			{ offset: 0.7, duration: 0.8 },
		])
		expect(timings[1]).toMatchObject({ lineIndex: 2, start: 3.2, duration: 1.8 })
	})

	it('returns empty output for an empty file', () => {
		const { text, timings } = transcriptionToLyrics({ segments: [] })
		expect(text).toBe('')
		expect(timings).toEqual([])
	})
})
