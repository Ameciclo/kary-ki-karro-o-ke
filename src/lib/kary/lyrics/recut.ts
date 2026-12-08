/**
 * Re-cut line timings from word timings after the user re-broke the lyric
 * text (pressing Enter at commas, verses, wherever the music asks).
 *
 * Word timings are positional anchors: a line break only re-groups words, so
 * each new line can get start = its first word, end = its last word. Old lines
 * without word timings pass through 1:1 (no basis to split them).
 */

import type { LineTiming } from '../kary'

export interface RecutOutcome {
	/** Timings for the new line structure (1-based over the new lines). */
	timings: LineTiming[]
	/** Lines that received word-accurate times. */
	wordAccurate: number
	/** Lines without any timing (beyond the old coverage). */
	untimed: number
}

function round3(value: number): number {
	return Math.round(value * 1000) / 1000
}

function wordCount(text: string): number {
	return text.split(/\s+/).filter(Boolean).length
}

/**
 * @param oldTimings timings of the PREVIOUS line structure (word timings
 *        expected from transcribe/align/LRC-with-words).
 * @param newLines the CURRENT lyric lines, in document order.
 */
export function recutLinesFromWords(oldTimings: LineTiming[], newLines: string[]): RecutOutcome {
	const old = [...oldTimings].sort((a, b) => a.lineIndex - b.lineIndex)
	const timings: LineTiming[] = []
	let wordAccurate = 0
	let untimed = 0

	let k = 0 // index of the current old line
	let wi = 0 // word cursor inside that old line

	for (let j = 0; j < newLines.length; j++) {
		const need = wordCount(newLines[j])
		if (need === 0) continue
		const oldLine = old[k]
		if (!oldLine) {
			untimed++
			continue
		}

		const words = oldLine.wordTimings
		if (words.length === 0) {
			// No anchors to split with: the next new line inherits this timing.
			timings.push({
				lineIndex: j + 1,
				start: round3(oldLine.start),
				...(oldLine.duration != null ? { duration: oldLine.duration } : {}),
				wordTimings: [],
			})
			k++
			wi = 0
			continue
		}

		// Consume `need` words starting at the cursor; clamp at the old line's
		// last word (a merge spanning old lines ends at the old line's end).
		const startIdx = Math.min(wi, words.length - 1)
		const endIdx = Math.min(wi + need - 1, words.length - 1)
		const first = words[startIdx]
		const last = words[endIdx]

		const start = oldLine.start + first.offset
		let end: number | null =
			last.duration != null ? oldLine.start + last.offset + last.duration : null
		if (end == null) {
			const nextWord = words[endIdx + 1]
			end = nextWord
				? oldLine.start + nextWord.offset
				: oldLine.duration != null
					? oldLine.start + oldLine.duration
					: null
		}

		// Slice the word anchors relative to the new line's start.
		const slice = words.slice(startIdx, endIdx + 1).map((w) => ({
			offset: round3(w.offset - first.offset),
			...(w.duration != null ? { duration: w.duration } : {}),
		}))

		timings.push({
			lineIndex: j + 1,
			start: round3(start),
			...(end != null && end - start > 0 ? { duration: round3(end - start) } : {}),
			wordTimings: slice,
		})
		wordAccurate++

		wi += need
		if (wi >= words.length) {
			k++
			wi = 0
		}
	}

	return { timings, wordAccurate, untimed }
}
