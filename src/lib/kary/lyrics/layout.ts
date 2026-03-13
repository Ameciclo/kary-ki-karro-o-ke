// ---------------------------------------------------------------------------
// Lyrics layout engine — segment/batch computation shared between the
// canvas renderer and the lyrics editor UI.
// ---------------------------------------------------------------------------

import type { LyricsNode } from './ast'
import type { LineTiming } from '../kary'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A display line with its text, 1-based line index, and resolved timing. */
export interface DisplayLine {
	text: string
	/** 1-based lyric line index (used to look up LineTiming). */
	index: number
	/** Start time in seconds (Ln). -1 if untimed. */
	start: number
	/** End time in seconds (En). -1 if untimed. */
	end: number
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

	for (const node of nodes) {
		if (node.type === 'lyric') {
			lyricIndex++
			const timing = timings.find((t) => t.lineIndex === lyricIndex)
			allLines.push({
				text: node.text,
				index: lyricIndex,
				start: timing ? timing.start : -1,
				end: -1,
			})
		} else if (node.type === 'command' && node.name === 'break') {
			if (allLines.length > 0) breakAfter.add(allLines.length - 1)
		} else if (node.type === 'command' && node.name === 'batchbreak') {
			if (allLines.length > 0) batchBreakAfter.add(allLines.length - 1)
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
