import { describe, expect, it } from 'vitest'
import type { Project } from '../kary'
import { defaultMetadata, defaultOverlay, defaultStyle, defaultTempo } from '../defaults'
import { parseLrc } from './lrc'
import { buildLrc, formatLrcStamp } from './lrc-export'

function makeProject(overrides: Partial<Project> = {}): Project {
	return {
		metadata: { ...defaultMetadata },
		layers: [],
		audio: [],
		overlay: { ...defaultOverlay },
		style: { ...defaultStyle },
		lyrics: '',
		parodyLyrics: '',
		activeLyrics: 'original',
		timing: [],
		textElements: [],
		interludes: [],
		countdowns: [],
		tempo: { ...defaultTempo },
		...overrides,
	}
}

describe('formatLrcStamp', () => {
	it('formats minutes, seconds and centiseconds', () => {
		expect(formatLrcStamp(0)).toBe('00:00.00')
		expect(formatLrcStamp(65.4)).toBe('01:05.40')
		expect(formatLrcStamp(615.999)).toBe('10:16.00')
	})

	it('clamps negative values', () => {
		expect(formatLrcStamp(-5)).toBe('00:00.00')
	})
})

describe('buildLrc', () => {
	it('writes metadata tags and one [mm:ss.xx] tag per timed line', () => {
		const project = makeProject({
			metadata: { title: 'Song', artist: 'Artist', creator: 'Me' },
			lyrics: 'first line\nsecond line',
			timing: [
				{ lineIndex: 1, start: 10.5, wordTimings: [] },
				{ lineIndex: 2, start: 14, duration: 2, wordTimings: [] },
			],
		})

		const result = buildLrc(project, 'original', { durationSeconds: 200 })

		expect(result.timedLines).toBe(2)
		expect(result.wordTimedLines).toBe(0)
		expect(result.content).toBe(
			[
				'[ti:Song]',
				'[ar:Artist]',
				'[by:Me]',
				'[length:03:20]',
				'[00:10.50]first line',
				'[00:14.00]second line',
				'',
			].join('\n'),
		)
	})

	it('embeds word tags only when word timings match the word count', () => {
		const matched = makeProject({
			lyrics: 'one two',
			timing: [
				{
					lineIndex: 1,
					start: 5,
					wordTimings: [{ offset: 0, duration: 0.5 }, { offset: 0.5 }],
				},
			],
		})
		expect(buildLrc(matched, 'original', { words: true }).content).toContain(
			'[00:05.00]<00:05.00>one <00:05.50>two',
		)

		const mismatched = makeProject({
			lyrics: 'one two',
			timing: [{ lineIndex: 1, start: 5, wordTimings: [{ offset: 0 }] }],
		})
		expect(buildLrc(mismatched, 'original', { words: true }).content).toContain('[00:05.00]one two')
	})

	it('keeps untimed lines, sections, comments and blanks as plain text', () => {
		const project = makeProject({
			lyrics: 'intro\n\n[Verse]\nuntimed\n// note\ntimed',
			timing: [{ lineIndex: 3, start: 3, wordTimings: [] }],
		})

		const result = buildLrc(project, 'original')

		expect(result.timedLines).toBe(1)
		expect(result.content).toBe(
			['intro', '', '[Verse]', 'untimed', '// note', '[00:03.00]timed', ''].join('\n'),
		)
	})

	it('exports the parody version when requested', () => {
		const project = makeProject({
			metadata: { ...defaultMetadata, title: 'Original', parodyTitle: 'Paródia' },
			parodyLyrics: 'letra nova',
			activeLyrics: 'parody',
			timing: [{ lineIndex: 1, start: 1, wordTimings: [] }],
		})

		const result = buildLrc(project, 'parody')

		expect(result.content).toContain('[ti:Paródia]')
		expect(result.content).toContain('[00:01.00]letra nova')
	})

	it('round trips through the LRC parser when every line is timed', () => {
		const project = makeProject({
			lyrics: '[Verse]\nhello world\nhello again',
			timing: [
				{ lineIndex: 1, start: 1.2, wordTimings: [] },
				{ lineIndex: 2, start: 9.87, wordTimings: [] },
			],
		})

		const exported = buildLrc(project, 'original')
		const parsed = parseLrc(exported.content)

		// The section header survives as an untimed text line (start 0 sorts
		// first), so timed lines land on the same indices with the same starts.
		expect(parsed.text).toBe('[Verse]\nhello world\nhello again')
		expect(parsed.timings.map((t) => t.lineIndex)).toEqual([2, 3])
		expect(parsed.timings.map((t) => t.start)).toEqual([1.2, 9.87])
	})
})
