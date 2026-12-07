/**
 * LRC writer — the export counterpart of `lrc.ts`.
 *
 * Emits `[mm:ss.xx]` line tags from Kary's shared line timing and, when word
 * timings line up with the line's words, enhanced `<mm:ss.xx>` word tags.
 * Untimed lines, section headers, comments and blank lines are kept as plain
 * text so a Kary round trip loses nothing the importer could not read back.
 */

import type { ActiveLyrics, Project } from '../kary'
import { parseLyrics } from './parser'

export interface LrcExportOptions {
	/** Embed per-word `<mm:ss.xx>` tags when word timings match the words. */
	words?: boolean
	/** Media duration in seconds, written as `[length:]` when known. */
	durationSeconds?: number
}

export interface LrcExport {
	content: string
	/** Lines that received a `[mm:ss.xx]` tag. */
	timedLines: number
	/** Lines that received enhanced word tags. */
	wordTimedLines: number
}

/** `[mm:ss.xx]` / `<mm:ss.xx>` stamp, centisecond precision. */
export function formatLrcStamp(seconds: number): string {
	const centis = Math.max(0, Math.round(seconds * 100))
	const minutes = Math.floor(centis / 6000)
	const secs = Math.floor((centis % 6000) / 100)
	const cs = centis % 100
	return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`
}

function formatLengthTag(seconds: number): string {
	const total = Math.round(seconds)
	return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

/** Serialize one lyrics version of the project to LRC text. */
export function buildLrc(
	project: Project,
	which: ActiveLyrics,
	options: LrcExportOptions = {},
): LrcExport {
	const metadata = project.metadata
	const text = which === 'parody' ? project.parodyLyrics : project.lyrics
	const timingByLine = new Map(project.timing.map((timing) => [timing.lineIndex, timing]))

	const header: string[] = []
	const title = which === 'parody' ? metadata.parodyTitle || metadata.title : metadata.title
	if (title) header.push(`[ti:${title}]`)
	if (metadata.artist) header.push(`[ar:${metadata.artist}]`)
	if (metadata.creator) header.push(`[by:${metadata.creator}]`)
	if (options.durationSeconds && options.durationSeconds > 0) {
		header.push(`[length:${formatLengthTag(options.durationSeconds)}]`)
	}

	const lines: string[] = []
	let lyricIndex = 0
	let timedLines = 0
	let wordTimedLines = 0

	for (const node of parseLyrics(text).nodes) {
		switch (node.type) {
			case 'lyric': {
				lyricIndex++
				const timing = timingByLine.get(lyricIndex)
				if (!timing) {
					lines.push(node.text)
					break
				}

				const words = node.text.split(/\s+/).filter(Boolean)
				if (options.words && words.length > 0 && timing.wordTimings.length === words.length) {
					const tagged = words.map(
						(word, i) =>
							`<${formatLrcStamp(timing.start + (timing.wordTimings[i]?.offset ?? 0))}>${word}`,
					)
					lines.push(`[${formatLrcStamp(timing.start)}]${tagged.join(' ')}`)
					timedLines++
					wordTimedLines++
					break
				}

				lines.push(`[${formatLrcStamp(timing.start)}]${node.text}`)
				timedLines++
				break
			}
			case 'section':
				lines.push(`[${node.name}]`)
				break
			case 'comment':
				lines.push(`// ${node.text}`)
				break
			case 'blank':
				lines.push('')
				break
			default:
				// Top-level commands carry no lyric text; skip them.
				break
		}
	}

	// Trim trailing blank lines so the file ends right after the last content.
	while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()

	const content = [...header, ...lines].join('\n') + (lines.length > 0 ? '\n' : '')
	return { content, timedLines, wordTimedLines }
}
