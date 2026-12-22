import { describe, expect, it } from 'vitest'
import {
	defaultColorLayer,
	defaultMetadata,
	defaultOverlay,
	defaultStyle,
	defaultTempo,
} from './defaults'
import { getProjectChecklist, matchesChecklistFilter } from './checklist'
import type { Project } from './kary'

function baseProject(): Project {
	return {
		metadata: { ...defaultMetadata },
		layers: [{ ...defaultColorLayer }],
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
	}
}

describe('getProjectChecklist', () => {
	it('marks every item as missing on an empty project', () => {
		expect(getProjectChecklist(baseProject())).toEqual({
			lyrics: false,
			parody: false,
			timing: false,
			audio: false,
			cover: false,
			video: false,
		})
	})

	it('lights items according to the project content', () => {
		const project = baseProject()
		project.lyrics = 'Linha da letra'
		project.parodyLyrics = 'Linha da paródia'
		project.timing = [{ lineIndex: 1, start: 1, wordTimings: [] }]
		project.audio.push({
			kind: 'audio',
			path: 'song.mp3',
			name: 'song.mp3',
			volume: 1,
			enabled: true,
		})
		project.layers.push({
			kind: 'image',
			path: 'cover.png',
			name: 'cover.png',
			enabled: true,
			opacity: 1,
			scale: 1,
			x: 0,
			y: 0,
			rotation: 0,
		})
		project.layers.push({
			kind: 'video',
			path: 'clip.mp4',
			name: 'clip.mp4',
			volume: 0,
			enabled: true,
			opacity: 1,
			startTime: 0,
		})

		expect(getProjectChecklist(project)).toEqual({
			lyrics: true,
			parody: true,
			timing: true,
			audio: true,
			cover: true,
			video: true,
		})
	})

	it('ignores whitespace-only lyrics and media entries without a path', () => {
		const project = baseProject()
		project.lyrics = '   \n  '
		project.parodyLyrics = '\t'
		project.audio.push({
			kind: 'audio',
			path: ' ',
			name: '',
			volume: 1,
			enabled: true,
		})
		project.layers.push({
			kind: 'image',
			path: '',
			name: '',
			enabled: true,
			opacity: 1,
			scale: 1,
			x: 0,
			y: 0,
			rotation: 0,
		})
		expect(getProjectChecklist(project)).toEqual({
			lyrics: false,
			parody: false,
			timing: false,
			audio: false,
			cover: false,
			video: false,
		})
	})
})

describe('matchesChecklistFilter', () => {
	const checklist = {
		lyrics: true,
		parody: false,
		timing: true,
		audio: false,
		cover: true,
		video: false,
	}

	it('accepts everything for the any state', () => {
		expect(matchesChecklistFilter(checklist, 'parody', 'any')).toBe(true)
		expect(matchesChecklistFilter(checklist, 'lyrics', 'any')).toBe(true)
	})

	it('filters by done and missing states', () => {
		expect(matchesChecklistFilter(checklist, 'lyrics', 'done')).toBe(true)
		expect(matchesChecklistFilter(checklist, 'parody', 'done')).toBe(false)
		expect(matchesChecklistFilter(checklist, 'cover', 'missing')).toBe(false)
		expect(matchesChecklistFilter(checklist, 'video', 'missing')).toBe(true)
	})
})
