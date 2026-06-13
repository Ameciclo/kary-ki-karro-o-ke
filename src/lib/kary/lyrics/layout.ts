// ---------------------------------------------------------------------------
// Lyrics layout engine — segment/batch computation shared between the
// canvas renderer and the lyrics editor UI.
// ---------------------------------------------------------------------------

import type { GapKind, LyricsNode, SublineNode } from './ast'
import type { InterludeTiming, LineTiming, Style } from '../kary'
import {
	DEFAULT_INTERLUDE_COUNT,
	DEFAULT_INTERLUDE_FILL,
	DEFAULT_INTERLUDE_STYLE,
	DEFAULT_PROGRESS_SIZE,
	INTERLUDE_FILL_MODES,
	type InterludeFillMode,
	type InterludeStyle,
} from './commands'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * Compute the rendered height (px) of a primary line, accounting for any
 * attached ruby/translation sublines. Used by the slot layout pass so
 * variable-height slots can be assigned deterministic y positions.
 */
export function computeLineHeight(line: DisplayLine, style: Style): number {
	const fontSize = style.textSize
	let h = fontSize
	const hasRuby = line.sublines.some((s) => s.kind === 'ruby')
	const hasTr = line.sublines.some((s) => s.kind === 'tr')
	if (hasRuby) h += style.rubyGap + fontSize * style.rubySize
	if (hasTr) h += style.trGap + fontSize * style.trSize
	return h
}

/** A display line with its text, 1-based line index, and resolved timing. */
export interface DisplayLine {
	text: string
	/** 1-based lyric line index (used to look up LineTiming). */
	index: number
	/** Start time in seconds (Ln). -1 if untimed. */
	start: number
	/** End time in seconds (En). -1 if untimed. */
	end: number
	/** Attached sublines (ruby/translation). Empty if none. */
	sublines: SublineNode[]
	/**
	 * Whether `[whitespace discard]` is active at this line. Renderers use
	 * this to drive cell-based layout (collapse inter-token whitespace,
	 * expand cells when ruby is wider than its primary token).
	 */
	wsDiscard: boolean
	/**
	 * Per-inter-token-boundary gap kind for discard mode (length `tokens - 1`).
	 * Only consulted when `wsDiscard` is true.
	 */
	gaps: GapKind[]
}

/** A group of lines within a segment, separated by batch breaks. */
export interface BatchGroup {
	lines: DisplayLine[]
}

/**
 * A segment within a break-delimited group of lyric lines.
 * Contains one or more batch groups (separated by batch breaks).
 */
export interface Segment {
	/** Batch groups in this segment (ordered). */
	groups: BatchGroup[]
}

// ---------------------------------------------------------------------------
// prepareLines
// ---------------------------------------------------------------------------

/**
 * Build the list of display lines with resolved start/end times, split into
 * segments (at [break]) and batch groups (at [batchbreak] / section headers).
 */
export function prepareLines(
	nodes: LyricsNode[],
	timings: LineTiming[],
	mediaDuration: number,
): Segment[] {
	const allLines: DisplayLine[] = []
	const breakAfter = new Set<number>()
	const batchBreakAfter = new Set<number>()
	let lyricIndex = 0
	let wsDiscard = false

	for (const node of nodes) {
		if (node.type === 'lyric') {
			lyricIndex++
			const timing = timings.find((t) => t.lineIndex === lyricIndex)
			allLines.push({
				text: node.text,
				index: lyricIndex,
				start: timing ? timing.start : -1,
				end: -1,
				sublines: node.sublines,
				wsDiscard,
				gaps: node.gaps,
			})
		} else if (node.type === 'command' && (node.name === 'break' || node.name === 'interlude')) {
			// An interlude implies a segment break (preceding lyrics clear,
			// next verse restarts from the top).
			if (allLines.length > 0) breakAfter.add(allLines.length - 1)
		} else if (node.type === 'command' && node.name === 'batchbreak') {
			if (allLines.length > 0) batchBreakAfter.add(allLines.length - 1)
		} else if (node.type === 'command' && node.name === 'whitespace') {
			const arg = node.args[0]
			if (arg && arg.kind === 'ident') {
				if (arg.value === 'discard') wsDiscard = true
				else if (arg.value === 'keep') wsDiscard = false
			}
		} else if (node.type === 'section') {
			if (allLines.length > 0) batchBreakAfter.add(allLines.length - 1)
		}
	}

	// Resolve end times (En)
	for (let i = 0; i < allLines.length; i++) {
		const line = allLines[i]
		if (line.start === -1) continue

		const timing = timings.find((t) => t.lineIndex === line.index)
		if (timing && timing.duration != null) {
			line.end = timing.start + timing.duration
		} else if (i + 1 < allLines.length && allLines[i + 1].start !== -1) {
			line.end = allLines[i + 1].start
		} else {
			line.end = mediaDuration
		}
	}

	// Split into segments on break boundaries, then into batch groups
	const segments: Segment[] = []
	let segStart = 0
	for (let i = 0; i < allLines.length; i++) {
		if (breakAfter.has(i) || i === allLines.length - 1) {
			const segLines = allLines.slice(segStart, i + 1)
			if (segLines.length > 0) {
				const groups: BatchGroup[] = []
				let groupStart = 0
				for (let j = 0; j < segLines.length; j++) {
					const globalIdx = segStart + j
					if (batchBreakAfter.has(globalIdx) || j === segLines.length - 1) {
						groups.push({ lines: segLines.slice(groupStart, j + 1) })
						groupStart = j + 1
					}
				}
				segments.push({ groups: groups.filter((g) => g.lines.length > 0) })
			}
			segStart = i + 1
		}
	}
	return segments.filter((s) => s.groups.length > 0)
}

// ---------------------------------------------------------------------------
// buildPaddedLines
// ---------------------------------------------------------------------------

/**
 * Build the "flat line list with batch-break padding" for a segment.
 * Null entries represent blank padding slots at batch-break boundaries.
 */
export function buildPaddedLines(segment: Segment, M: number, B: number): (DisplayLine | null)[] {
	const padded: (DisplayLine | null)[] = []
	for (let gi = 0; gi < segment.groups.length; gi++) {
		const group = segment.groups[gi]
		for (const line of group.lines) {
			padded.push(line)
		}
		if (gi < segment.groups.length - 1) {
			const scrollRegionSize = padded.length > M ? padded.length - M : 0
			const remainder = scrollRegionSize % B
			if (remainder !== 0) {
				const padding = B - remainder
				for (let p = 0; p < padding; p++) padded.push(null)
			}
		}
	}
	return padded
}

// ---------------------------------------------------------------------------
// computeBatchMap
// ---------------------------------------------------------------------------

/**
 * Compute a map from lyric line index (1-based) to 1-based batch number
 * (within its segment) for lines that start a new batch.
 *
 * Batch 1 is the initial fill (lines 0..M-1 of the padded array).
 * Subsequent batches are B lines each starting at index M, M+B, M+2B, …
 *
 * Only the first non-null lyric line at each batch boundary is included.
 * Batch numbers restart at 1 for each segment.
 *
 * @param nodes   Parsed lyric nodes (from parseLyrics)
 * @param M       Max simultaneous lines (overlay.lines)
 * @param B       Batch size (overlay.batch)
 */
export function computeBatchMap(nodes: LyricsNode[], M: number, B: number): Map<number, number> {
	// Build segments structure without timing (for structure only)
	const segments = prepareLines(nodes, [], 0)
	const result = new Map<number, number>()

	for (const segment of segments) {
		const padded = buildPaddedLines(segment, M, B)
		const N = padded.length

		// Batch 1: index 0 (initial fill)
		const firstLine = padded[0]
		if (firstLine) result.set(firstLine.index, 1)

		// Subsequent batches start at M, M+B, M+2B, …
		if (N > M) {
			let batchNum = 2
			for (let i = M; i < N; i += B, batchNum++) {
				// Find first non-null line at this batch boundary
				for (let j = i; j < Math.min(i + B, N); j++) {
					const line = padded[j]
					if (line) {
						result.set(line.index, batchNum)
						break
					}
				}
			}
		}
	}

	return result
}

// ---------------------------------------------------------------------------
// prepareInterludes
// ---------------------------------------------------------------------------

/** An interlude marker resolved to its auto gap window + surrounding lines. */
export interface InterludePlacement {
	/** 0-based ordinal of the marker in document order. */
	ordinal: number
	/** Indicator style. */
	style: InterludeStyle
	/** Dot count (for the `dots` style). */
	count: number
	/** Fill mode (for the `dots` style). */
	fill: InterludeFillMode
	/** Bar width as a fraction of usable width (for the `progress` style). */
	size: number
	/**
	 * Auto-derived window start (seconds): the moment the preceding lyric block
	 * has fully faded out (`prevLine.end + Q + F`), or `0` at the song start.
	 */
	autoStart: number
	/**
	 * Auto-derived window end (seconds): the moment the next lyric block begins
	 * fading in (`nextLine.start - P`), or `mediaDuration` at the song end.
	 */
	autoEnd: number
	/** 1-based index of the lyric line immediately before the marker, or null. */
	prevIndex: number | null
	/** 1-based index of the lyric line immediately after the marker, or null. */
	nextIndex: number | null
}

/**
 * Resolve every `[interlude]` marker to its auto gap window. The window spans
 * from when the preceding lyric block fully fades out to when the next block
 * begins fading in, clamped to `[0, mediaDuration]` at the song edges.
 *
 * Timing is read from the same resolved `DisplayLine` start/end that the slot
 * algorithm uses, so the gap matches what's actually on screen. When the
 * preceding line has no explicit duration its end collapses to the next line's
 * start, yielding a non-positive window — callers surface that as an error.
 *
 * @param nodes         Parsed lyric nodes.
 * @param timings       Line timings.
 * @param mediaDuration Total media duration in seconds.
 * @param P             Predraw time in seconds (overlay.predraw).
 * @param Q             Postdraw time in seconds (overlay.postdraw).
 * @param F             Fade duration in seconds (style.fadeDuration).
 */
export function prepareInterludes(
	nodes: LyricsNode[],
	timings: LineTiming[],
	mediaDuration: number,
	P: number,
	Q: number,
	F: number,
): InterludePlacement[] {
	// Resolved start/end per lyric line index, from the same layout pass.
	const segments = prepareLines(nodes, timings, mediaDuration)
	const lineByIndex = new Map<number, DisplayLine>()
	for (const seg of segments) {
		for (const group of seg.groups) {
			for (const line of group.lines) lineByIndex.set(line.index, line)
		}
	}

	const placements: InterludePlacement[] = []
	let lyricIndex = 0
	let ordinal = 0

	for (const node of nodes) {
		if (node.type === 'lyric') {
			lyricIndex++
		} else if (node.type === 'command' && node.name === 'interlude') {
			const styleArg = node.args[0]
			const numArg = node.args[1]
			const fillArg = node.args[2]
			const style: InterludeStyle =
				styleArg && styleArg.kind === 'ident'
					? (styleArg.value as InterludeStyle)
					: DEFAULT_INTERLUDE_STYLE
			const count =
				numArg && numArg.kind === 'number'
					? Math.max(1, Math.round(numArg.value))
					: DEFAULT_INTERLUDE_COUNT
			const size =
				numArg && numArg.kind === 'number'
					? Math.min(1, Math.max(0, numArg.value))
					: DEFAULT_PROGRESS_SIZE
			const fill: InterludeFillMode =
				fillArg &&
				fillArg.kind === 'ident' &&
				INTERLUDE_FILL_MODES.includes(fillArg.value as InterludeFillMode)
					? (fillArg.value as InterludeFillMode)
					: DEFAULT_INTERLUDE_FILL

			const prev = lineByIndex.get(lyricIndex) ?? null
			const next = lineByIndex.get(lyricIndex + 1) ?? null

			const autoStart = prev && prev.end !== -1 ? prev.end + Q + F : 0
			const autoEnd = next && next.start !== -1 ? next.start - P : mediaDuration

			placements.push({
				ordinal,
				style,
				count,
				fill,
				size,
				autoStart,
				autoEnd,
				prevIndex: prev ? prev.index : null,
				nextIndex: next ? next.index : null,
			})
			ordinal++
		}
	}

	return placements
}

/**
 * Resolve an interlude's effective window, applying any manual override on top
 * of the auto-derived gap. An override may pin either edge independently.
 */
export function resolveInterludeWindow(
	placement: InterludePlacement,
	override?: InterludeTiming,
): { start: number; end: number } {
	return {
		start: override?.start ?? placement.autoStart,
		end: override?.end ?? placement.autoEnd,
	}
}
