import { describe, expect, it } from 'vitest'
import { compile } from './compiler'
import type { Project } from '../kary'
import { defaultMetadata, defaultOverlay, defaultStyle } from '../defaults'
import type {
	DrawInstruction,
	EndInstruction,
	SegmentClearInstruction,
	UndrawInstruction,
} from './isa'

function makeProject(overrides: Partial<Project> = {}): Project {
	return {
		metadata: defaultMetadata,
		layers: [],
		audio: [],
		overlay: { ...defaultOverlay },
		style: { ...defaultStyle },
		lyrics: '',
		timing: [],
		textElements: [],
		...overrides,
	}
}

describe('compile', () => {
	it('produces SETUP + END for empty project', () => {
		const project = makeProject()
		const program = compile(project, 10, 30)

		expect(program.setup.length).toBeGreaterThanOrEqual(1)
		expect(program.setup[0].op).toBe('SETUP')

		const setup = program.setup[0]
		if (setup.op !== 'SETUP') throw new Error('bad')
		expect(setup.width).toBe(1920)
		expect(setup.height).toBe(1080)
		expect(setup.fps).toBe(30)
		expect(setup.duration).toBe(10)
		expect(setup.slotCount).toBe(4) // defaultOverlay.lines

		// Should have END as the only timed event
		expect(program.events).toHaveLength(1)
		expect(program.events[0].op).toBe('END')
	})

	it('emits FONT instruction', () => {
		const project = makeProject()
		const program = compile(project, 10, 30)

		const fontInstr = program.setup.find((i) => i.op === 'FONT')
		expect(fontInstr).toBeDefined()
		if (fontInstr?.op === 'FONT') {
			expect(fontInstr.family).toBe('Inter Display')
			expect(fontInstr.weight).toBe(550)
		}
	})

	it('emits BG_LAYER for color layer', () => {
		const project = makeProject({
			layers: [{ kind: 'color', color: '#ff0000', opacity: 0.5, backdropBlur: 0 }],
		})
		const program = compile(project, 10, 30)

		const bgInstr = program.setup.find((i) => i.op === 'BG_LAYER')
		expect(bgInstr).toBeDefined()
		if (bgInstr?.op === 'BG_LAYER') {
			expect(bgInstr.layer.kind).toBe('color')
			if (bgInstr.layer.kind === 'color') {
				expect(bgInstr.layer.color).toBe('#ff0000')
				expect(bgInstr.layer.opacity).toBe(0.5)
			}
		}
	})

	it('emits AUDIO instruction for enabled audio', () => {
		const project = makeProject({
			audio: [
				{ kind: 'audio', path: 'test.mp3', name: 'test.mp3', volume: 0.8, enabled: true },
				{ kind: 'audio', path: 'other.mp3', name: 'other.mp3', volume: 1, enabled: false },
			],
		})
		const program = compile(project, 10, 30)

		const audioInstrs = program.setup.filter((i) => i.op === 'AUDIO')
		expect(audioInstrs).toHaveLength(1) // disabled one skipped
		if (audioInstrs[0]?.op === 'AUDIO') {
			expect(audioInstrs[0].mediaRef).toBe('test.mp3')
			expect(audioInstrs[0].volume).toBe(0.8)
		}
	})

	it('skips disabled layers', () => {
		const project = makeProject({
			layers: [
				{
					kind: 'video',
					path: 'v.mp4',
					name: 'v.mp4',
					volume: 0,
					enabled: false,
					opacity: 1,
					startTime: 0,
				},
			],
		})
		const program = compile(project, 10, 30)

		const bgInstrs = program.setup.filter((i) => i.op === 'BG_LAYER')
		expect(bgInstrs).toHaveLength(0)
	})

	it('emits DRAW/UNDRAW for a single timed line', () => {
		const project = makeProject({
			lyrics: 'Hello world',
			timing: [{ lineIndex: 1, start: 2, duration: 3, wordTimings: [] }],
			overlay: { lines: 4, batch: 2, predraw: 1, postdraw: 0 },
		})
		const program = compile(project, 10, 30)

		const draws = program.events.filter((e) => e.op === 'DRAW') as DrawInstruction[]
		expect(draws.length).toBeGreaterThanOrEqual(1)

		// First draw should be at start - predraw = 2 - 1 = 1
		expect(draws[0].time).toBe(1)
		expect(draws[0].text).toBe('Hello world')
		expect(draws[0].slot).toBe(0)
		expect(draws[0].textColor).toBe('#ffffff')
		expect(draws[0].darkTextColor).toBe('#ffffff7f')

		// Fill spec
		expect(draws[0].fill).not.toBeNull()
		expect(draws[0].fill!.startTime).toBe(2)
		expect(draws[0].fill!.endTime).toBe(5) // start + duration

		// Should have UNDRAW
		const undraws = program.events.filter((e) => e.op === 'UNDRAW') as UndrawInstruction[]
		expect(undraws.length).toBeGreaterThanOrEqual(1)
		expect(undraws[0].time).toBe(5) // end + postdraw(0) = 5
	})

	it('emits word-level fill for word timings', () => {
		const project = makeProject({
			lyrics: 'Hello world',
			timing: [
				{
					lineIndex: 1,
					start: 2,
					duration: 3,
					wordTimings: [{ offset: 0, duration: 1.5 }, { offset: 1.5 }],
				},
			],
			overlay: { lines: 4, batch: 2, predraw: 0, postdraw: 0 },
		})
		const program = compile(project, 10, 30)

		const draws = program.events.filter((e) => e.op === 'DRAW') as DrawInstruction[]
		expect(draws.length).toBeGreaterThanOrEqual(1)

		const fill = draws[0].fill!
		expect(fill.words).toBeDefined()
		expect(fill.words).toHaveLength(2)
		expect(fill.words![0].start).toBe(2) // line start + offset 0
		expect(fill.words![0].end).toBe(3.5) // line start + 0 + duration 1.5
		expect(fill.words![1].start).toBe(3.5) // line start + offset 1.5
		expect(fill.words![1].end).toBe(5) // falls through to line end
	})

	it('events are sorted by time', () => {
		const project = makeProject({
			lyrics: 'Line one\nLine two\nLine three\nLine four\nLine five',
			timing: [
				{ lineIndex: 1, start: 1, duration: 2, wordTimings: [] },
				{ lineIndex: 2, start: 3, duration: 2, wordTimings: [] },
				{ lineIndex: 3, start: 5, duration: 2, wordTimings: [] },
				{ lineIndex: 4, start: 7, duration: 2, wordTimings: [] },
				{ lineIndex: 5, start: 9, duration: 2, wordTimings: [] },
			],
			overlay: { lines: 4, batch: 2, predraw: 1, postdraw: 0 },
		})
		const program = compile(project, 15, 30)

		for (let i = 1; i < program.events.length; i++) {
			expect(program.events[i].time).toBeGreaterThanOrEqual(program.events[i - 1].time)
		}
	})

	it('emits SEGMENT_CLEAR between segments', () => {
		// [break] command creates a segment boundary
		const project = makeProject({
			lyrics: 'Line one\n[break]\nLine two',
			timing: [
				{ lineIndex: 1, start: 1, duration: 2, wordTimings: [] },
				{ lineIndex: 2, start: 6, duration: 2, wordTimings: [] },
			],
			overlay: { lines: 4, batch: 2, predraw: 1, postdraw: 0 },
		})
		const program = compile(project, 15, 30)

		const clears = program.events.filter(
			(e) => e.op === 'SEGMENT_CLEAR',
		) as SegmentClearInstruction[]
		expect(clears.length).toBeGreaterThanOrEqual(1)
	})

	it('END instruction has correct time', () => {
		const project = makeProject()
		const program = compile(project, 42, 60)

		const end = program.events.find((e) => e.op === 'END') as EndInstruction
		expect(end).toBeDefined()
		expect(end.time).toBe(42)
	})
})
