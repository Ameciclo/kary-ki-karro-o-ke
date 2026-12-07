/**
 * Small LRC reader for plugin imports.
 *
 * Supports line timestamps `[mm:ss.xx]` (repeated timestamps duplicate the
 * line, matching how Kary stores every sung occurrence) and enhanced word
 * timestamps `<mm:ss.xx>`. Word timings stay relative to the line start.
 */

import type { LineTiming, WordTiming } from '$lib/kary/kary'

export interface LrcLine {
	start: number
	text: string
	wordTimings: WordTiming[]
	/** False for untagged lines, which carry no reliable timing. */
	timed: boolean
}

export interface LrcDocument {
	/** Plain Kary lyrics text (one physical line per timed occurrence). */
	text: string
	/** Line timings aligned to `text`, 1-based like the rest of Kary. */
	timings: LineTiming[]
	/** True when at least one enhanced word timestamp was found. */
	hasWordTimings: boolean
}

const LINE_TAG_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g
const WORD_TAG_RE = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g
const METADATA_TAG_RE = /^\[[a-z]+:[^\]]*\]$/i

function tagSeconds(min: string, sec: string, fraction?: string): number {
	const rawFraction = fraction ?? '0'
	const divisor = rawFraction.length === 1 ? 10 : 100
	return Number(min) * 60 + Number(sec) + Number(rawFraction) / divisor
}

function cleanText(raw: string): string {
	return raw.replace(/\\n/g, '\n').replace(/\s+/g, ' ').trim()
}

/** Avoid float noise like 0.6999999999999993 in imported durations. */
function round3(value: number): number {
	return Math.round(value * 1000) / 1000
}

/** Parse LRC text into Kary lyrics text and line timings. */
export function parseLrc(input: string): LrcDocument {
	const lines: LrcLine[] = []
	let hasWordTimings = false

	for (const sourceLine of input.split(/\r?\n/)) {
		const line = sourceLine.trim()
		if (!line || METADATA_TAG_RE.test(line)) continue

		const stamps = [...line.matchAll(LINE_TAG_RE)]
		if (stamps.length === 0) {
			// Untagged text is kept as plain lyric text so nothing is silently lost.
			const text = cleanText(line.replace(WORD_TAG_RE, ''))
			if (text) lines.push({ start: 0, text, wordTimings: [], timed: false })
			continue
		}

		// Text starts after the last line tag. Earlier tags are duplicate starts.
		const body = line.slice(stamps[stamps.length - 1].index! + stamps[stamps.length - 1][0].length)
		const wordTags = [...body.matchAll(WORD_TAG_RE)]
		let bodyText = body
		let words: { offset: number; text: string }[] = []

		if (wordTags.length > 0) {
			hasWordTimings = true
			// Text before the first word tag belongs to the line start.
			const prefix = cleanText(body.slice(0, wordTags[0].index!))
			if (prefix) words.push({ offset: -1, text: prefix })
			for (let i = 0; i < wordTags.length; i++) {
				const tag = wordTags[i]
				const from = tag.index! + tag[0].length
				const to = i + 1 < wordTags.length ? wordTags[i + 1].index! : body.length
				const text = cleanText(body.slice(from, to))
				if (!text) continue
				words.push({ offset: tagSeconds(tag[1], tag[2], tag[3]), text })
			}
			bodyText = words.map((w) => w.text).join(' ')
		}

		const text = cleanText(bodyText.replace(LINE_TAG_RE, ''))
		if (!text) continue

		for (const stamp of stamps) {
			const start = Math.max(0, tagSeconds(stamp[1], stamp[2], stamp[3]))
			// Word timestamps are absolute; Kary stores them relative to the line,
			// so duplicated chorus lines get their own offsets. `-1` marks text
			// that starts with the line itself.
			const absolute = words.map((word) => (word.offset < 0 ? start : word.offset))
			const wordTimings: WordTiming[] = words.map((word, i) => {
				const duration = i + 1 < words.length ? absolute[i + 1] - absolute[i] : 0
				return {
					offset: round3(Math.max(0, absolute[i] - start)),
					...(duration > 0 ? { duration: round3(duration) } : {}),
				}
			})
			lines.push({ start, text, wordTimings, timed: true })
		}
	}

	lines.sort((a, b) => a.start - b.start)

	// Only stamped lines get timings; untagged text stays untimed at its real
	// line index so the mapping back to `text` remains correct.
	const timings: LineTiming[] = []
	lines.forEach((line, i) => {
		if (!line.timed) return
		timings.push({ lineIndex: i + 1, start: line.start, wordTimings: line.wordTimings })
	})

	return {
		text: lines.map((line) => line.text).join('\n'),
		timings,
		hasWordTimings,
	}
}

/** True when the text looks like LRC rather than plain lyrics. */
export function looksLikeLrc(input: string): boolean {
	return (
		/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/.test(input) || /<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/.test(input)
	)
}
