import { describe, expect, it } from 'vitest'
import type { Project } from '../kary'
import { defaultMetadata, defaultOverlay, defaultStyle, defaultTempo } from '../defaults'
import { shiftProjectAfter } from './gap'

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

function line(lineIndex: number, start: number) {
	return { lineIndex, start, wordTimings: [] }
}

describe('shiftProjectAfter', () => {
	it('shifts lines starting at/after the split and leaves earlier ones alone', () => {
		const project = makeProject({
			timing: [line(1, 10), line(2, 15), line(3, 20)],
		})

		const result = shiftProjectAfter(project, 15, 2)

		expect(result.lines).toBe(2)
		// The line starting exactly at the split moves too: the gap opens before it.
		expect(project.timing.map((t) => t.start)).toEqual([10, 17, 22])
	})

	it('shifts text elements, countdowns and pinned interlude edges', () => {
		const project = makeProject({
			timing: [line(1, 5)],
			textElements: [{ id: 'a', start: 6 } as Project['textElements'][number]],
			countdowns: [
				{ id: 'c', anchor: 6.5, bpm: 120, start: 6, end: 8 } as Project['countdowns'][number],
			],
			interludes: [{ index: 0, start: 6, end: 7 }],
		})

		const result = shiftProjectAfter(project, 5.5, 1)

		// The line at 5 starts before the split, so it stays put.
		expect(result).toEqual({ lines: 0, texts: 1, countdowns: 1, interludeEdges: 2 })
		expect(project.textElements[0].start).toBe(7)
		expect(project.countdowns[0]).toMatchObject({ start: 7, end: 9, anchor: 7.5 })
		expect(project.interludes[0]).toMatchObject({ start: 7, end: 8 })
	})

	it('leaves auto (undefined) interlude edges untouched', () => {
		const project = makeProject({ interludes: [{ index: 0, start: 10 }] })

		shiftProjectAfter(project, 5, 3)

		expect(project.interludes[0].start).toBe(13)
		expect(project.interludes[0].end).toBeUndefined()
	})

	it('closing space (negative) clamps at zero instead of going negative', () => {
		const project = makeProject({ timing: [line(1, 1), line(2, 4)] })

		const result = shiftProjectAfter(project, 0, -3)

		expect(result.lines).toBe(2)
		expect(project.timing.map((t) => t.start)).toEqual([0, 1])
	})

	it('a split inside a line keeps that line in place', () => {
		const project = makeProject({
			timing: [{ lineIndex: 1, start: 10, duration: 5, wordTimings: [] }],
		})

		const result = shiftProjectAfter(project, 12, 2)

		expect(result.lines).toBe(0)
		expect(project.timing[0].start).toBe(10)
	})
})
