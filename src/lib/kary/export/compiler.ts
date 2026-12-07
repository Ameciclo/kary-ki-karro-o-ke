// ---------------------------------------------------------------------------
// Compiler — transforms a Project into a Program (renderer instruction stream).
//
// The compiler replays the slot-batching algorithm from Preview.svelte in an
// event-emitting form: instead of evaluating "what's visible at time T?", it
// walks forward through batch boundaries and emits DRAW/UNDRAW events at the
// exact transition times. The resulting program can be evaluated frame-by-frame
// by the renderer without any slot-algorithm logic.
// ---------------------------------------------------------------------------

import type { LineTiming, Project } from '../kary'
import { resolveCountdown } from '../countdown'
import { parseLyrics } from '../lyrics/parser'
import {
	computeLineHeight,
	prepareInterludes,
	prepareLines,
	resolveInterludeWindow,
	type DisplayLine,
	type Segment,
} from '../lyrics/layout'
import { assignSlotPositions, computeSegmentEvents } from '../lyrics/slots'
import type {
	AudioInstruction,
	BgLayerInstruction,
	DrawInstruction,
	EndInstruction,
	FillSpec,
	FontInstruction,
	Program,
	SegmentClearInstruction,
	SegmentStartInstruction,
	SetupInstruction,
	TextElementDrawInstruction,
	TextElementUndrawInstruction,
	TimedInstr,
	UndrawInstruction,
	WidgetDrawInstruction,
	WidgetUndrawInstruction,
	WordFill,
} from './isa'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CANVAS_W = 1920
const CANVAS_H = 1080

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Compile a project into an export program.
 *
 * @param project       The project to compile.
 * @param mediaDuration Total media duration in seconds (from longest audio/video).
 * @param fps           Target frame rate for the export (e.g. 30 or 60).
 * @returns             A compiled Program ready for the renderer.
 */
export function compile(project: Project, mediaDuration: number, fps: number): Program {
	const style = project.style
	const overlay = project.overlay

	const M = Math.max(1, overlay.lines || 1)
	const B = Math.max(1, overlay.batch || 1)
	const P = overlay.predraw
	const Q = overlay.postdraw
	const F = style.fadeDuration

	// --- Setup instructions ---
	const setup: Program['setup'] = []

	const effectiveSlotCount = M // renderer allocates M slots

	const setupInstr: SetupInstruction = {
		op: 'SETUP',
		width: CANVAS_W,
		height: CANVAS_H,
		fps,
		duration: mediaDuration,
		style: { ...style },
		slotCount: effectiveSlotCount,
	}
	setup.push(setupInstr)

	// Font instruction (system font — no media ref)
	const fontInstr: FontInstruction = {
		op: 'FONT',
		family: style.fontFamily,
		weight: style.fontWeight,
		mediaRef: null,
	}
	setup.push(fontInstr)

	// Background layers
	for (const layer of project.layers) {
		if ('enabled' in layer && !layer.enabled) continue

		let bgInstr: BgLayerInstruction
		switch (layer.kind) {
			case 'color':
				bgInstr = {
					op: 'BG_LAYER',
					layer: {
						kind: 'color',
						color: layer.color,
						opacity: layer.opacity,
						backdropBlur: layer.backdropBlur,
						backdropBlurMode: layer.backdropBlurMode,
					},
				}
				break
			case 'gradient':
				bgInstr = {
					op: 'BG_LAYER',
					layer: {
						kind: 'gradient',
						color1: layer.color1,
						color2: layer.color2,
						direction: layer.direction,
						stop1: layer.stop1,
						stop2: layer.stop2,
						opacity: layer.opacity,
						backdropBlur: layer.backdropBlur,
						backdropBlurMode: layer.backdropBlurMode,
					},
				}
				break
			case 'video':
				bgInstr = {
					op: 'BG_LAYER',
					layer: {
						kind: 'video',
						mediaRef: layer.path,
						volume: layer.volume,
						opacity: layer.opacity,
						startTime: layer.startTime,
					},
				}
				break
			case 'image':
				bgInstr = {
					op: 'BG_LAYER',
					layer: {
						kind: 'image',
						mediaRef: layer.path,
						opacity: layer.opacity,
						scale: layer.scale,
						x: layer.x,
						y: layer.y,
						rotation: layer.rotation,
					},
				}
				break
			case 'animation':
				bgInstr = {
					op: 'BG_LAYER',
					layer: {
						kind: 'animation',
						theme: layer.theme,
						color1: layer.color1,
						color2: layer.color2,
						speed: layer.speed,
						seed: layer.seed,
						opacity: layer.opacity,
						count: layer.count ?? 12,
						scale: layer.scale ?? 1,
						intensity: layer.intensity ?? 0.5,
						dim: layer.dim ?? 0.25,
						...(layer.svgRef ? { mediaRef: layer.svgRef } : {}),
						bpm: project.tempo.bpm,
						anchor: project.tempo.anchor,
						lineStarts: [...new Set(project.timing.map((t) => t.start))].sort((a, b) => a - b),
					},
				}
				break
		}
		setup.push(bgInstr)
	}

	// Audio tracks
	for (const entry of project.audio) {
		if (!entry.enabled) continue
		const audioInstr: AudioInstruction = {
			op: 'AUDIO',
			mediaRef: entry.path,
			volume: entry.volume,
		}
		setup.push(audioInstr)
	}

	// --- Timed instructions ---
	const events: TimedInstr[] = []

	// Parse lyrics and prepare segments (use the active lyrics version)
	const activeLyrics = project.activeLyrics === 'parody' ? project.parodyLyrics : project.lyrics
	const doc = parseLyrics(activeLyrics)
	const segments = prepareLines(doc.nodes, project.timing, mediaDuration)

	if (segments.length > 0 && project.timing.length > 0) {
		compileSegments(segments, project.timing, M, B, P, Q, F, style, mediaDuration, events)
	}

	// --- Text element instructions ---
	for (const el of project.textElements) {
		const drawInstr: TextElementDrawInstruction = {
			op: 'TEXT_DRAW',
			time: el.start,
			id: el.id,
			text: el.text,
			x: el.x,
			y: el.y,
			fontFamily: el.fontFamily,
			fontWeight: el.fontWeight,
			fontStyle: el.fontStyle,
			fontSize: el.fontSize,
			color: el.color,
			outlineWidth: el.outlineWidth,
			outlineColor: el.outlineColor,
			opacity: el.opacity,
			fadeIn: el.fadeIn,
			fadeOut: el.fadeOut,
			duration: el.duration,
		}
		events.push(drawInstr)

		const undrawInstr: TextElementUndrawInstruction = {
			op: 'TEXT_UNDRAW',
			time: el.start + el.duration,
			id: el.id,
		}
		events.push(undrawInstr)
	}

	// --- Interlude widget instructions ---
	const placements = prepareInterludes(doc.nodes, project.timing, mediaDuration, P, Q, F)
	for (const p of placements) {
		const { start, end } = resolveInterludeWindow(
			p,
			project.interludes.find((o) => o.index === p.ordinal),
		)
		// Skip windows with no positive duration (diagnostic surfaces the error).
		if (end - start <= 0) continue

		const id = `interlude-${p.ordinal}`
		const widgetDraw: WidgetDrawInstruction = {
			op: 'WIDGET_DRAW',
			time: start,
			endTime: end,
			id,
			kind: p.style,
			count: p.count,
			fill: p.fill,
			size: p.size,
		}
		events.push(widgetDraw)

		const widgetUndraw: WidgetUndrawInstruction = {
			op: 'WIDGET_UNDRAW',
			time: end,
			id,
		}
		events.push(widgetUndraw)
	}

	// --- Countdown instructions (resolve the window over the beat grid into
	// TEXT_DRAW numerals) ---
	for (const cd of project.countdowns) {
		const ticks = resolveCountdown(cd)
		for (let i = 0; i < ticks.length; i++) {
			const tick = ticks[i]
			const id = `countdown-${cd.id}-${i}`
			const drawInstr: TextElementDrawInstruction = {
				op: 'TEXT_DRAW',
				time: tick.time,
				id,
				text: String(tick.value),
				x: cd.x,
				y: cd.y,
				fontFamily: cd.fontFamily,
				fontWeight: cd.fontWeight,
				fontStyle: cd.fontStyle,
				fontSize: cd.fontSize,
				color: cd.color,
				outlineWidth: cd.outlineWidth,
				outlineColor: cd.outlineColor,
				opacity: cd.opacity,
				fadeIn: tick.fadeIn,
				fadeOut: tick.fadeOut,
				duration: tick.duration,
			}
			events.push(drawInstr)

			const undrawInstr: TextElementUndrawInstruction = {
				op: 'TEXT_UNDRAW',
				time: tick.time + tick.duration,
				id,
			}
			events.push(undrawInstr)
		}
	}

	// End marker
	const endInstr: EndInstruction = { op: 'END', time: mediaDuration }
	events.push(endInstr)

	// Sort events by time (stable)
	events.sort((a, b) => a.time - b.time)

	return { setup, events }
}

// ---------------------------------------------------------------------------
// Segment compilation — event-emitting slot algorithm
// ---------------------------------------------------------------------------

function compileSegments(
	segments: Segment[],
	timings: LineTiming[],
	M: number,
	B: number,
	P: number,
	Q: number,
	F: number,
	style: Project['style'],
	mediaDuration: number,
	events: TimedInstr[],
): void {
	for (let si = 0; si < segments.length; si++) {
		const segment = segments[si]
		const lines = segment.groups.flatMap((g) => g.lines)
		if (lines.length === 0) continue

		// Emit SEGMENT_START with effective slot count for this segment
		const effectiveSlots = Math.min(lines.length, M)
		const firstTimedLine = lines.find((l) => l.start !== -1)
		if (firstTimedLine) {
			const segStart: SegmentStartInstruction = {
				op: 'SEGMENT_START',
				time: firstTimedLine.start - P,
				effectiveSlots,
			}
			events.push(segStart)
		}

		compileSegment(segment, lines, timings, M, B, P, Q, F, style, mediaDuration, events)

		// Emit SEGMENT_CLEAR between segments (if there's a next segment)
		if (si < segments.length - 1) {
			const nextSegment = segments[si + 1]
			const nextLines = nextSegment.groups.flatMap((g) => g.lines)
			const firstNextLine = nextLines.find((l) => l.start !== -1)

			// Find the latest end time across all lines in the segment
			let maxEnd = -Infinity
			for (const l of lines) {
				if (l.end !== -1) maxEnd = Math.max(maxEnd, l.end)
			}

			if (maxEnd !== -Infinity && firstNextLine) {
				const clearTime = maxEnd + Q + F
				const segClear: SegmentClearInstruction = {
					op: 'SEGMENT_CLEAR',
					time: Math.min(clearTime, firstNextLine.start - P),
				}
				events.push(segClear)
			}
		}
	}
}

function compileSegment(
	segment: Segment,
	lines: DisplayLine[],
	timings: LineTiming[],
	M: number,
	B: number,
	P: number,
	Q: number,
	F: number,
	style: Project['style'],
	mediaDuration: number,
	events: TimedInstr[],
): void {
	// Use the shared slot algorithm to get the canonical event list, then
	// stamp deterministic y/height onto each event so the renderer reads
	// position directly from the DRAW instruction.
	const slotEvents = computeSegmentEvents(segment, M, B, P, Q, F)
	assignSlotPositions(slotEvents, {
		getLineHeight: (l) => computeLineHeight(l, style),
		lineSpacing: style.lineSpacing,
		canvasHeight: CANVAS_H,
		padding: style.padding,
		verticalPosition: style.verticalPosition,
	})

	for (const ev of slotEvents) {
		if (ev.line) {
			emitDraw(
				events,
				ev.drawTime,
				ev.slot,
				ev.line,
				ev.y,
				ev.height,
				timings,
				style,
				mediaDuration,
			)
		}
		// Emit UNDRAW when the line clears (if it has a finite clearTime)
		if (ev.clearTime !== -1 && ev.clearTime !== Infinity) {
			const undraw: UndrawInstruction = { op: 'UNDRAW', time: ev.clearTime, slot: ev.slot }
			events.push(undraw)
		}
	}
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function emitDraw(
	events: TimedInstr[],
	drawTime: number,
	slot: number,
	line: DisplayLine,
	y: number,
	height: number,
	timings: LineTiming[],
	style: Project['style'],
	mediaDuration: number,
): void {
	const fill = buildFillSpec(line, timings, mediaDuration)
	const instr: DrawInstruction = {
		op: 'DRAW',
		time: drawTime,
		slot,
		text: line.text,
		textColor: style.textColor,
		darkTextColor: style.darkTextColor,
		fill,
		wsDiscard: line.wsDiscard,
		gaps: line.gaps.slice(),
		sublines: line.sublines.map((s) => ({
			kind: s.kind,
			langTag: s.langTag,
			text: s.text,
			tokens: s.tokens.slice(),
		})),
		y,
		height,
	}
	events.push(instr)
}

function buildFillSpec(
	line: DisplayLine,
	timings: LineTiming[],
	_mediaDuration: number,
): FillSpec | null {
	if (line.start === -1 || line.end === -1) return null

	const lineTiming = timings.find((t) => t.lineIndex === line.index)
	const wordTimings = lineTiming?.wordTimings

	const spec: FillSpec = {
		startTime: line.start,
		endTime: line.end,
	}

	if (wordTimings && wordTimings.length > 0) {
		const words: WordFill[] = []
		for (let i = 0; i < wordTimings.length; i++) {
			const absStart = line.start + wordTimings[i].offset
			let absEnd: number
			if (wordTimings[i].duration != null) {
				absEnd = absStart + wordTimings[i].duration!
			} else if (i + 1 < wordTimings.length) {
				absEnd = line.start + wordTimings[i + 1].offset
			} else {
				absEnd = line.end
			}
			words.push({ start: absStart, end: absEnd })
		}
		spec.words = words
	}

	return spec
}
