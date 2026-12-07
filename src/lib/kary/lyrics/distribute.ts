/**
 * Anchor-based rough alignment: spread line starts between two timed anchors,
 * weighted by the textual syllable estimate of each line.
 *
 * Not acoustic alignment — a starting point for manual touch-up. The first
 * and last lines keep their anchor times; intermediate starts are spaced
 * proportionally to how much text each line carries.
 */

import { countLineSyllables } from './syllables'

export interface DistributeLine {
	/** 1-based lyric line index. */
	lineIndex: number
	/** Line text used for the syllable estimate. */
	text: string
	/** Existing start time in seconds, when present. */
	start?: number
}

export interface DistributeResult {
	/** New start per line index (1-based), including both anchors. */
	starts: Map<number, number>
	/** New duration per line index (up to the next start; last line omitted). */
	durations: Map<number, number>
}

function round3(value: number): number {
	return Math.round(value * 1000) / 1000
}

/**
 * Distribute `lines` (in order) between the first and last line's start
 * times. Returns null when there are fewer than two timed anchors or the
 * last anchor is not after the first.
 */
export function distributeBetweenAnchors(lines: DistributeLine[]): DistributeResult | null {
	if (lines.length < 2) return null

	const from = lines[0].start
	const to = lines[lines.length - 1].start
	if (from == null || to == null || to <= from) return null

	// Singing weight of every line except the last (the last only needs to
	// *start* at `to`, so its length does not consume the anchor window).
	const weights = lines.slice(0, -1).map((line) => Math.max(1, countLineSyllables(line.text)))
	const totalWeight = weights.reduce((a, b) => a + b, 0)
	const scale = (to - from) / totalWeight

	const starts = new Map<number, number>()
	const durations = new Map<number, number>()

	let cursor = from
	lines.forEach((line, i) => {
		starts.set(line.lineIndex, round3(cursor))
		if (i < lines.length - 1) {
			const span = weights[i] * scale
			cursor += span
			durations.set(line.lineIndex, round3(span))
		}
	})

	return { starts, durations }
}
