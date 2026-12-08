/**
 * Converters between AI job results and Kary's timing model.
 *
 * The align service (stable-ts, original_split=True) returns one segment per
 * input line, so segment order maps 1:1 to lyric line order. The transcribe
 * service (faster-whisper) returns segments that BECOME the lyric lines.
 * Pure data mappers — unit-testable without canvas or network.
 */

import type { LineTiming } from '../kary'

function round3(value: number): number {
	return Math.round(value * 1000) / 1000
}

// ---------------------------------------------------------------------------
// stable-ts align.json → LineTiming[]
// ---------------------------------------------------------------------------

interface StableWord {
	word?: string
	start?: number
	end?: number
	probability?: number
}

interface StableSegment {
	text?: string
	start?: number
	end?: number
	words?: StableWord[]
}

export interface StableTsDict {
	language?: string
	text?: string
	segments?: StableSegment[]
}

export interface AlignConversion {
	/** One LineTiming per aligned input line (1-based line indexes). */
	timings: LineTiming[]
	/** 1-based line indexes whose words averaged low confidence (< 0.5). */
	lowConfidence: number[]
	/** How many input lines the aligner actually returned. */
	alignedLines: number
}

export function stableTsToTimings(dict: StableTsDict): AlignConversion {
	const timings: LineTiming[] = []
	const lowConfidence: number[] = []
	const segments = dict.segments ?? []

	segments.forEach((segment, index) => {
		const words = segment.words ?? []
		const start = segment.start ?? 0
		const end = segment.end ?? start
		if (!(segment.text ?? '').trim() && words.length === 0) return

		const wordTimings = words
			.filter((w) => w.start != null)
			.map((w) => ({
				offset: round3(Math.max(0, (w.start ?? 0) - start)),
				...(w.end != null && w.end > (w.start ?? 0)
					? { duration: round3(w.end - (w.start ?? 0)) }
					: {}),
			}))

		const probabilities = words
			.map((w) => w.probability)
			.filter((p): p is number => typeof p === 'number')
		if (probabilities.length > 0) {
			const average = probabilities.reduce((a, b) => a + b, 0) / probabilities.length
			if (average < 0.5) lowConfidence.push(index + 1)
		}

		timings.push({
			lineIndex: index + 1,
			start: round3(start),
			...(end > start ? { duration: round3(end - start) } : {}),
			wordTimings,
		})
	})

	return { timings, lowConfidence, alignedLines: timings.length }
}

// ---------------------------------------------------------------------------
// faster-whisper transcribe.json → lyrics text + LineTiming[]
// ---------------------------------------------------------------------------

interface TranscribeWord {
	word?: string
	start?: number
	end?: number
}

interface TranscribeSegment {
	text?: string
	start?: number
	end?: number
	words?: TranscribeWord[]
}

export interface TranscribeFile {
	language?: string
	segments?: TranscribeSegment[]
}

export interface TranscribeConversion {
	/** Lyric text: one line per transcribed segment. */
	text: string
	timings: LineTiming[]
	language?: string
	segmentCount: number
}

export function transcriptionToLyrics(file: TranscribeFile): TranscribeConversion {
	const segments = (file.segments ?? []).filter((s) => (s.text ?? '').trim())

	const text = segments.map((s) => (s.text ?? '').trim()).join('\n')
	const timings = segments.map((segment, index) => {
		const start = segment.start ?? 0
		const end = segment.end ?? start
		const wordTimings = (segment.words ?? [])
			.filter((w) => w.start != null)
			.map((w) => ({
				offset: round3(Math.max(0, (w.start ?? 0) - start)),
				...(w.end != null && w.end > (w.start ?? 0)
					? { duration: round3(w.end - (w.start ?? 0)) }
					: {}),
			}))
		return {
			lineIndex: index + 1,
			start: round3(start),
			...(end > start ? { duration: round3(end - start) } : {}),
			wordTimings,
		} satisfies LineTiming
	})

	return { text, timings, language: file.language, segmentCount: segments.length }
}
