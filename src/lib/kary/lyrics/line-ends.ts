import type { LineTiming } from '$lib/kary/kary'

export interface FillLineEndsResult {
	timings: LineTiming[]
	filled: number
}

function round3(value: number): number {
	return Math.round(value * 1000) / 1000
}

/**
 * Derive an explicit end for timed lines that don't have one.
 *
 * A line ends where the next *later* line starts. Overlapping starts (back
 * vocals, alternate lines) are skipped so one line never gets a zero or
 * negative duration. The last line ends at the media duration when known.
 * Lines that already have an explicit duration are preserved.
 */
export function fillMissingLineEnds(
	timings: LineTiming[],
	mediaDuration: number,
): FillLineEndsResult {
	const sorted = [...timings].sort((a, b) => a.start - b.start)
	const result = timings.map((timing) => ({
		...timing,
		wordTimings: timing.wordTimings.map((word) => ({ ...word })),
	}))
	let filled = 0

	for (const timing of result) {
		if (timing.duration != null) continue

		const next = sorted.find((candidate) => candidate.start > timing.start + 0.001)
		const end = next ? next.start : mediaDuration
		if (!Number.isFinite(end) || end <= timing.start + 0.001) continue

		timing.duration = round3(end - timing.start)
		filled++
	}

	return { timings: result, filled }
}
