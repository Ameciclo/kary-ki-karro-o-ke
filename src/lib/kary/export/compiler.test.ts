import { describe, expect, it } from 'vitest'
import { compile } from './compiler'
import type { Countdown, Project } from '../kary'
import {
	defaultCountdown,
	defaultMetadata,
	defaultOverlay,
	defaultStyle,
	defaultTempo,
} from '../defaults'
import type {
	DrawInstruction,
	EndInstruction,
	SegmentClearInstruction,
	TextElementDrawInstruction,
	UndrawInstruction,
	WidgetDrawInstruction,
	WidgetUndrawInstruction,
} from './isa'

function makeProject(overrides: Partial<Project> = {}): Project {
	return {
		metadata: defaultMetadata,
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
			layers: [
				{
					kind: 'color',
					color: '#ff0000',
					opacity: 0.5,
					backdropBlur: 0,
					backdropBlurMode: 'alpha',
				},
			],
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

	it('emits BG_LAYER for an animation layer', () => {
		const project = makeProject({
			tempo: { ...defaultTempo, bpm: 120, anchor: 2 },
			timing: [
				{ lineIndex: 1, start: 3, wordTimings: [] },
				{ lineIndex: 2, start: 7, wordTimings: [] },
				{ lineIndex: 3, start: 7, duration: 2, wordTimings: [] },
			],
			layers: [
				{
					kind: 'animation',
					enabled: true,
					theme: 'particles',
					color1: '#111827',
					color2: '#38bdf8',
					speed: 1.5,
					seed: 777,
					opacity: 0.8,
					count: 9,
					scale: 1.2,
					intensity: 0.8,
					dim: 0.1,
					svgRef: 'hero.svg',
				},
			],
		})
		const program = compile(project, 10, 30)

		const bgInstr = program.setup.find((i) => i.op === 'BG_LAYER')
		expect(bgInstr).toBeDefined()
		if (bgInstr?.op === 'BG_LAYER') {
			expect(bgInstr.layer.kind).toBe('animation')
			if (bgInstr.layer.kind === 'animation') {
				expect(bgInstr.layer.theme).toBe('particles')
				expect(bgInstr.layer.seed).toBe(777)
				expect(bgInstr.layer.speed).toBe(1.5)
				expect(bgInstr.layer.opacity).toBe(0.8)
				expect(bgInstr.layer.count).toBe(9)
				expect(bgInstr.layer.scale).toBe(1.2)
				expect(bgInstr.layer.intensity).toBe(0.8)
				expect(bgInstr.layer.dim).toBe(0.1)
				expect(bgInstr.layer.mediaRef).toBe('hero.svg')
				// Reactivity inputs baked at compile time.
				expect(bgInstr.layer.bpm).toBe(120)
				expect(bgInstr.layer.anchor).toBe(2)
				// Unique, sorted line starts (duplicates collapse).
				expect(bgInstr.layer.lineStarts).toEqual([3, 7])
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

	describe('interlude widget', () => {
		it('emits WIDGET_DRAW/UNDRAW for the auto gap between blocks', () => {
			// Line 1 ends at 3 (start 1 + dur 2); interlude implies a break;
			// line 2 starts at 12. With P=1, Q=0, F=0:
			//   window start = prev.end + Q + F = 3
			//   window end   = next.start - P  = 11
			const project = makeProject({
				lyrics: 'Line one\n[interlude]\nLine two',
				timing: [
					{ lineIndex: 1, start: 1, duration: 2, wordTimings: [] },
					{ lineIndex: 2, start: 12, duration: 2, wordTimings: [] },
				],
				overlay: { lines: 4, batch: 2, predraw: 1, postdraw: 0 },
				style: { ...defaultStyle, fadeDuration: 0 },
			})
			const program = compile(project, 20, 30)

			const draws = program.events.filter((e) => e.op === 'WIDGET_DRAW') as WidgetDrawInstruction[]
			expect(draws).toHaveLength(1)
			expect(draws[0].id).toBe('interlude-0')
			expect(draws[0].kind).toBe('dots')
			expect(draws[0].count).toBe(4) // default count
			expect(draws[0].time).toBe(3)
			expect(draws[0].endTime).toBe(11)

			const undraws = program.events.filter(
				(e) => e.op === 'WIDGET_UNDRAW',
			) as WidgetUndrawInstruction[]
			expect(undraws).toHaveLength(1)
			expect(undraws[0].id).toBe('interlude-0')
			expect(undraws[0].time).toBe(11)
		})

		it('parses style and count args', () => {
			const project = makeProject({
				lyrics: 'Line one\n[interlude dots 7]\nLine two',
				timing: [
					{ lineIndex: 1, start: 1, duration: 2, wordTimings: [] },
					{ lineIndex: 2, start: 12, duration: 2, wordTimings: [] },
				],
				overlay: { lines: 4, batch: 2, predraw: 1, postdraw: 0 },
				style: { ...defaultStyle, fadeDuration: 0 },
			})
			const program = compile(project, 20, 30)

			const draws = program.events.filter((e) => e.op === 'WIDGET_DRAW') as WidgetDrawInstruction[]
			expect(draws).toHaveLength(1)
			expect(draws[0].count).toBe(7)
		})

		it('emits dots wipe fill mode', () => {
			const project = makeProject({
				lyrics: 'Line one\n[interlude dots 4 wipe]\nLine two',
				timing: [
					{ lineIndex: 1, start: 1, duration: 2, wordTimings: [] },
					{ lineIndex: 2, start: 12, duration: 2, wordTimings: [] },
				],
				overlay: { lines: 4, batch: 2, predraw: 1, postdraw: 0 },
				style: { ...defaultStyle, fadeDuration: 0 },
			})
			const program = compile(project, 20, 30)

			const draws = program.events.filter((e) => e.op === 'WIDGET_DRAW') as WidgetDrawInstruction[]
			expect(draws).toHaveLength(1)
			expect(draws[0].kind).toBe('dots')
			expect(draws[0].fill).toBe('wipe')
		})

		it('emits a progress widget with size', () => {
			const project = makeProject({
				lyrics: 'Line one\n[interlude progress 0.6]\nLine two',
				timing: [
					{ lineIndex: 1, start: 1, duration: 2, wordTimings: [] },
					{ lineIndex: 2, start: 12, duration: 2, wordTimings: [] },
				],
				overlay: { lines: 4, batch: 2, predraw: 1, postdraw: 0 },
				style: { ...defaultStyle, fadeDuration: 0 },
			})
			const program = compile(project, 20, 30)

			const draws = program.events.filter((e) => e.op === 'WIDGET_DRAW') as WidgetDrawInstruction[]
			expect(draws).toHaveLength(1)
			expect(draws[0].kind).toBe('progress')
			expect(draws[0].size).toBeCloseTo(0.6)
		})

		it('clamps an intro interlude to media start (no preceding line)', () => {
			// No line before the interlude → window starts at 0.
			const project = makeProject({
				lyrics: '[interlude]\nLine one',
				timing: [{ lineIndex: 1, start: 10, duration: 2, wordTimings: [] }],
				overlay: { lines: 4, batch: 2, predraw: 1, postdraw: 0 },
				style: { ...defaultStyle, fadeDuration: 0 },
			})
			const program = compile(project, 20, 30)

			const draws = program.events.filter((e) => e.op === 'WIDGET_DRAW') as WidgetDrawInstruction[]
			expect(draws).toHaveLength(1)
			expect(draws[0].time).toBe(0)
			expect(draws[0].endTime).toBe(9) // next.start - P = 10 - 1
		})

		it('clamps an outro interlude to media end (no following line)', () => {
			const project = makeProject({
				lyrics: 'Line one\n[interlude]',
				timing: [{ lineIndex: 1, start: 1, duration: 2, wordTimings: [] }],
				overlay: { lines: 4, batch: 2, predraw: 1, postdraw: 0 },
				style: { ...defaultStyle, fadeDuration: 0 },
			})
			const program = compile(project, 20, 30)

			const draws = program.events.filter((e) => e.op === 'WIDGET_DRAW') as WidgetDrawInstruction[]
			expect(draws).toHaveLength(1)
			expect(draws[0].time).toBe(3) // prev.end
			expect(draws[0].endTime).toBe(20) // mediaDuration
		})

		it('applies manual override to either edge', () => {
			const project = makeProject({
				lyrics: 'Line one\n[interlude]\nLine two',
				timing: [
					{ lineIndex: 1, start: 1, duration: 2, wordTimings: [] },
					{ lineIndex: 2, start: 12, duration: 2, wordTimings: [] },
				],
				overlay: { lines: 4, batch: 2, predraw: 1, postdraw: 0 },
				style: { ...defaultStyle, fadeDuration: 0 },
				interludes: [{ index: 0, start: 5 }],
			})
			const program = compile(project, 20, 30)

			const draws = program.events.filter((e) => e.op === 'WIDGET_DRAW') as WidgetDrawInstruction[]
			expect(draws).toHaveLength(1)
			expect(draws[0].time).toBe(5) // overridden start
			expect(draws[0].endTime).toBe(11) // auto end
		})

		it('skips a zero-gap interlude (preceding line has no duration)', () => {
			// Line 1 has no explicit duration → its end collapses to line 2's
			// start, leaving no gap. No widget should be emitted.
			const project = makeProject({
				lyrics: 'Line one\n[interlude]\nLine two',
				timing: [
					{ lineIndex: 1, start: 1, wordTimings: [] },
					{ lineIndex: 2, start: 6, duration: 2, wordTimings: [] },
				],
				overlay: { lines: 4, batch: 2, predraw: 1, postdraw: 0 },
				style: { ...defaultStyle, fadeDuration: 0 },
			})
			const program = compile(project, 20, 30)

			const draws = program.events.filter((e) => e.op === 'WIDGET_DRAW')
			expect(draws).toHaveLength(0)
		})
	})

	describe('countdown', () => {
		function makeCountdown(overrides: Partial<Countdown> = {}): Countdown {
			return {
				...defaultCountdown,
				id: 'cd1',
				anchor: 10,
				bpm: 60,
				start: 10,
				end: 13.5,
				...overrides,
			}
		}

		it('emits a TEXT_DRAW for each grid beat in the window, descending N→1', () => {
			const project = makeProject({ countdowns: [makeCountdown()] })
			const program = compile(project, 30, 30)

			const draws = program.events.filter(
				(e) => e.op === 'TEXT_DRAW' && e.id.startsWith('countdown-'),
			) as TextElementDrawInstruction[]
			draws.sort((a, b) => a.time - b.time)

			expect(draws).toHaveLength(4)
			expect(draws.map((d) => d.text)).toEqual(['4', '3', '2', '1'])
			expect(draws.map((d) => d.time)).toEqual([10, 11, 12, 13])
			// Each numeral lasts until the next beat; the last fills to window end.
			expect(draws.map((d) => d.duration)).toEqual([1, 1, 1, 0.5])
		})

		it('moving the window selects different grid beats without moving the grid', () => {
			// Same grid, window slid to [11.5, 13.5] → beats 12, 13 only.
			const project = makeProject({
				countdowns: [makeCountdown({ start: 11.5, end: 13.5 })],
			})
			const program = compile(project, 30, 30)

			const draws = program.events.filter(
				(e) => e.op === 'TEXT_DRAW' && e.id.startsWith('countdown-'),
			) as TextElementDrawInstruction[]
			draws.sort((a, b) => a.time - b.time)

			expect(draws.map((d) => d.text)).toEqual(['2', '1'])
			expect(draws.map((d) => d.time)).toEqual([12, 13])
		})

		it('fades in only the first numeral and out only the last', () => {
			const project = makeProject({
				countdowns: [makeCountdown({ fadeIn: 0.2, fadeOut: 0.3 })],
			})
			const program = compile(project, 30, 30)

			const draws = program.events.filter(
				(e) => e.op === 'TEXT_DRAW' && e.id.startsWith('countdown-'),
			) as TextElementDrawInstruction[]
			draws.sort((a, b) => a.time - b.time)

			expect(draws.map((d) => d.fadeIn)).toEqual([0.2, 0, 0, 0])
			expect(draws.map((d) => d.fadeOut)).toEqual([0, 0, 0, 0.3])
		})

		it('emits a matching TEXT_UNDRAW at each numeral end', () => {
			const project = makeProject({ countdowns: [makeCountdown({ start: 10, end: 11.5 })] })
			const program = compile(project, 30, 30)

			const undraws = program.events.filter(
				(e) => e.op === 'TEXT_UNDRAW' && e.id.startsWith('countdown-'),
			)
			expect(undraws).toHaveLength(2)
			undraws.sort((a, b) => a.time - b.time)
			expect(undraws.map((u) => u.time)).toEqual([11, 11.5])
		})
	})
})
