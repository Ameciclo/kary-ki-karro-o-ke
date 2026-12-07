/**
 * "Create space" — shift everything that starts at/after a split point.
 *
 * Opens (or, with a negative amount, closes) a gap at a point in the timeline:
 * line timings, pinned interlude edges, text elements and countdowns that
 * start at or after the split move rigidly to the right. Word timings are
 * relative to their line, so they follow for free. Lines straddling the split
 * keep their position — pick a point between phrases, as the tool intends.
 */

import type { Project } from '$lib/kary/kary'

export interface ShiftAfterResult {
	lines: number
	texts: number
	countdowns: number
	interludeEdges: number
}

function round3(value: number): number {
	return Math.round(value * 1000) / 1000
}

function shifted(value: number, atSeconds: number, seconds: number): number | null {
	if (value < atSeconds) return null
	return round3(Math.max(0, value + seconds))
}

/** Mutates the project in place; undo snapshots are taken by the caller. */
export function shiftProjectAfter(
	project: Project,
	atSeconds: number,
	seconds: number,
): ShiftAfterResult {
	let lines = 0
	let texts = 0
	let countdowns = 0
	let interludeEdges = 0

	for (const timing of project.timing) {
		const next = shifted(timing.start, atSeconds, seconds)
		if (next == null) continue
		timing.start = next
		lines++
	}

	for (const element of project.textElements) {
		const next = shifted(element.start, atSeconds, seconds)
		if (next == null) continue
		element.start = next
		texts++
	}

	for (const countdown of project.countdowns) {
		const next = shifted(countdown.start, atSeconds, seconds)
		if (next == null) continue
		countdown.start = next
		countdown.end = round3(Math.max(0, countdown.end + seconds))
		countdown.anchor = round3(Math.max(0, countdown.anchor + seconds))
		countdowns++
	}

	for (const interlude of project.interludes) {
		if (interlude.start != null) {
			const next = shifted(interlude.start, atSeconds, seconds)
			if (next != null) {
				interlude.start = next
				interludeEdges++
			}
		}
		if (interlude.end != null) {
			const next = shifted(interlude.end, atSeconds, seconds)
			if (next != null) {
				interlude.end = next
				interludeEdges++
			}
		}
	}

	return { lines, texts, countdowns, interludeEdges }
}
