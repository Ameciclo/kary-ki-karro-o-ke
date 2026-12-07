import { describe, expect, it } from 'vitest'
import { looksLikeLrc, parseLrc } from './lrc'

describe('parseLrc', () => {
	it('reads line timestamps and keeps repeated occurrences', () => {
		const doc = parseLrc(
			['[ti:Music Song]', '[00:12.50]First line', '[00:20.00][00:40.00]Chorus line'].join('\n'),
		)

		expect(doc.text).toBe('First line\nChorus line\nChorus line')
		expect(doc.timings.map((t) => t.start)).toEqual([12.5, 20, 40])
		expect(doc.timings.map((t) => t.lineIndex)).toEqual([1, 2, 3])
		expect(doc.hasWordTimings).toBe(false)
	})

	it('reads enhanced word timestamps relative to the line', () => {
		const doc = parseLrc('[00:10.00]<00:10.00>Um <00:10.50>dois <00:11.20>três')

		expect(doc.text).toBe('Um dois três')
		expect(doc.timings).toHaveLength(1)
		expect(doc.timings[0].start).toBe(10)
		expect(doc.timings[0].wordTimings).toEqual([
			{ offset: 0, duration: 0.5 },
			{ offset: 0.5, duration: 0.7 },
			{ offset: 1.2 },
		])
		expect(doc.hasWordTimings).toBe(true)
	})

	it('keeps text before the first word timestamp', () => {
		const doc = parseLrc('[00:01.50]Segunda linha <00:02.00>com <00:02.40>tempo')

		expect(doc.text).toBe('Segunda linha com tempo')
		expect(doc.timings[0].wordTimings).toEqual([
			{ offset: 0, duration: 0.5 },
			{ offset: 0.5, duration: 0.4 },
			{ offset: 0.9 },
		])
	})

	it('keeps plain lines and ignores metadata', () => {
		const doc = parseLrc('[ar:Artist]\n[al:Album]\nJust plain text')

		expect(doc.text).toBe('Just plain text')
		expect(doc.timings).toEqual([])
	})

	it('detects LRC text', () => {
		expect(looksLikeLrc('[00:01.00]hi')).toBe(true)
		expect(looksLikeLrc('<00:01.00>hi')).toBe(true)
		expect(looksLikeLrc('plain lyrics')).toBe(false)
	})
})
