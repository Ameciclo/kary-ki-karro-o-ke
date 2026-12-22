/**
 * Reader and converter for Karaoke Lyric Editor (karlyriceditor) projects.
 *
 * `.kleproj` (sometimes written `.keproj`) files are Qt QDataStream dumps of
 * `QMap<int, QString>` saved with QDataStream::Qt_4_5. The file starts with
 * the map entry count followed by key/QString pairs (UTF-16BE strings).
 *
 * The converter produces a Kary `Project` plus the media files referenced by
 * the project, converted from the editor's bracket lyric syntax into Kary's
 * plain lyrics text + `LineTiming` entries.
 */

import {
	defaultColorLayer,
	defaultMetadata,
	defaultOverlay,
	defaultStyle,
	defaultTempo,
} from '../defaults'
import type {
	AudioEntry,
	BackgroundLayer,
	ImageLayer,
	LineTiming,
	Project,
	VideoLayer,
	WordTiming,
} from '../kary'
import { isNamedColor } from '../lyrics/color'
import { basenameFromMediaPath, cleanMediaRefPath } from './media-match'

export const KLEPROJ_EXTENSIONS = ['.kleproj', '.keproj'] as const

export interface KleprojData {
	/** Raw project fields keyed by the ids used in karlyriceditor's Project. */
	fields: Map<number, string>
}

export interface KleprojMediaRef {
	/** Project tag id, or -1 when referenced from a lyric `{IMAGE=}`/`{VIDEO=}` event. */
	field: number
	source: 'tag' | 'lyric'
	kind: 'audio' | 'video' | 'image'
	path: string
	basename: string
}

export interface KleprojConversionOptions {
	/**
	 * Maps referenced basenames (lowercase, with extension) to the actual
	 * media basenames in `media` when they differ (renamed assets).
	 */
	mediaAliases?: Map<string, string>
	/**
	 * Actual basename of an image in `media` to use as background when the
	 * project has no resolvable image reference (cover matched by title).
	 */
	cover?: string
}

export interface KleprojConversionResult {
	project: Project
	/** Media files that belong to the project, keyed by the flat OPFS filename. */
	files: Map<string, Uint8Array>
	warnings: string[]
}

// Field ids from karlyriceditor/src/project.cpp
const FIELD_MUSIC_FILE = 2
const FIELD_LYRICS_OLD = 3
const FIELD_LYRICS_TYPE = 4
const FIELD_TITLE = 5
const FIELD_ARTIST = 6
const FIELD_LYRICS_NEW = 8
const FIELD_CREATED_BY = 40
const FIELD_APPLICATION = 42
const FIELD_APPVERSION = 43
const FIELD_MP3_FILE = 52
const FIELD_COVER = 53
const FIELD_BACKGROUND = 54
const FIELD_VIDEO = 55
const FIELD_CDG_BGCOLOR = 58
const FIELD_CDG_FONT = 62
const FIELD_CDG_ACTIVE_COLOR = 60
const FIELD_CDG_INACTIVE_COLOR = 61
const FIELD_VIDEO_BGCOLOR = 66
const FIELD_VIDEO_ACTIVE_COLOR = 68
const FIELD_VIDEO_INACTIVE_COLOR = 69
const FIELD_VIDEO_FONT = 70
const FIELD_VIDEO_FONTSIZE = 71

export function isKleprojFile(name: string): boolean {
	const lower = name.toLowerCase()
	return KLEPROJ_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

export function parseKleproj(bytes: Uint8Array): KleprojData {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	let offset = 0

	const need = (count: number) => {
		if (offset + count > bytes.length) {
			throw new Error('Arquivo .kleproj inválido: dados truncados.')
		}
	}

	need(4)
	const count = view.getUint32(offset)
	offset += 4

	if (count > 100_000) {
		throw new Error('Arquivo .kleproj inválido: quantidade de campos inesperada.')
	}

	const fields = new Map<number, string>()

	for (let i = 0; i < count; i++) {
		need(8)
		const key = view.getInt32(offset)
		offset += 4
		const byteLength = view.getUint32(offset)
		offset += 4

		if (byteLength === 0xffffffff) {
			// Null QString
			continue
		}
		if (byteLength % 2 !== 0) {
			throw new Error('Arquivo .kleproj inválido: texto mal codificado.')
		}
		need(byteLength)
		let value = ''
		for (let j = 0; j < byteLength; j += 2) {
			value += String.fromCharCode(view.getUint16(offset + j))
		}
		offset += byteLength
		fields.set(key, value)
	}

	if (fields.get(0) !== 'BONIFACI') {
		throw new Error('Arquivo .kleproj inválido: assinatura não reconhecida.')
	}

	return { fields }
}

function basename(path: string): string {
	return basenameFromMediaPath(path)
}

function mediaKindForField(field: number): KleprojMediaRef['kind'] {
	if (field === FIELD_VIDEO) return 'video'
	if (field === FIELD_COVER || field === FIELD_BACKGROUND) return 'image'
	return 'audio'
}

const MEDIA_EVENT_RE = /\{\s*(IMAGE|VIDEO)\s*=\s*([^}]+?)\s*\}/gi

export function getKleprojMediaRefs(data: KleprojData): KleprojMediaRef[] {
	const refs: KleprojMediaRef[] = []
	const seen = new Set<string>()

	const add = (
		field: number,
		source: KleprojMediaRef['source'],
		kind: KleprojMediaRef['kind'],
		rawPath: string | undefined,
	) => {
		const path = cleanMediaRefPath(rawPath ?? '')
		if (!path) return
		const name = basename(path)
		if (!name) return
		const dedupe = `${kind}:${name.toLowerCase()}`
		if (seen.has(dedupe)) return
		seen.add(dedupe)
		refs.push({ field, source, kind, path, basename: name })
	}

	add(FIELD_MUSIC_FILE, 'tag', 'audio', data.fields.get(FIELD_MUSIC_FILE))
	add(FIELD_MP3_FILE, 'tag', 'audio', data.fields.get(FIELD_MP3_FILE))
	add(FIELD_COVER, 'tag', 'image', data.fields.get(FIELD_COVER))
	add(FIELD_BACKGROUND, 'tag', 'image', data.fields.get(FIELD_BACKGROUND))
	add(FIELD_VIDEO, 'tag', 'video', data.fields.get(FIELD_VIDEO))

	for (const field of [FIELD_LYRICS_NEW, FIELD_LYRICS_OLD]) {
		const lyrics = data.fields.get(field)
		if (!lyrics) continue
		for (const match of lyrics.matchAll(MEDIA_EVENT_RE)) {
			const kind = match[1].toUpperCase() === 'VIDEO' ? 'video' : 'image'
			add(-1, 'lyric', kind, match[2])
		}
	}

	return refs
}

// ---------------------------------------------------------------------------
// Lyrics conversion
// ---------------------------------------------------------------------------

const TIME_TAG_RE = /\[([^\]]*)\]/g
const SPECIAL_TAG_RE = /\{[^}]*\}/g

function round3(value: number): number {
	return Math.round(value * 1000) / 1000
}

function parseTimeTag(raw: string): number | null {
	const cleaned = raw.trim()
	const match = /^(\d+):(\d+)(?:[.:](\d+))?$/.exec(cleaned)
	if (!match) return null
	const minutes = Number(match[1])
	const seconds = Number(match[2])
	const fraction = match[3] ?? ''
	const divisor = fraction.length === 0 ? 1 : 10 ** fraction.length
	return minutes * 60 + seconds + (fraction ? Number(fraction) / divisor : 0)
}

interface RawChunk {
	time: number
	text: string
}

interface ParsedLine {
	text: string
	timed: boolean
	start: number
	closingTime?: number
	chunks: RawChunk[]
}

function splitLine(line: string): { prefix: string; chunks: RawChunk[]; closingTime?: number } {
	const tags: { index: number; end: number; time: number }[] = []
	for (const match of line.matchAll(TIME_TAG_RE)) {
		const time = parseTimeTag(match[1])
		if (time == null) continue
		const index = match.index ?? 0
		tags.push({ index, end: index + match[0].length, time })
	}

	if (tags.length === 0) {
		return {
			prefix: line.replace(SPECIAL_TAG_RE, ''),
			chunks: [],
		}
	}

	const prefix = line.slice(0, tags[0].index).replace(SPECIAL_TAG_RE, '')
	const chunks: RawChunk[] = []
	let closingTime: number | undefined

	for (let i = 0; i < tags.length; i++) {
		const tag = tags[i]
		const to = i + 1 < tags.length ? tags[i + 1].index : line.length
		const text = line.slice(tag.end, to).replace(SPECIAL_TAG_RE, '')
		const isLast = i === tags.length - 1
		if (isLast && text.trim() === '' && chunks.length > 0) {
			closingTime = tag.time
		} else {
			chunks.push({ time: tag.time, text })
		}
	}

	if (prefix && chunks.length > 0) {
		chunks[0] = { ...chunks[0], text: prefix + chunks[0].text }
	}

	return { prefix, chunks, closingTime }
}

function normalizeWithMap(raw: string): { text: string; rawIndex: number[] } {
	let text = ''
	const rawIndex: number[] = []
	let lastWasSpace = true

	for (let i = 0; i < raw.length; i++) {
		const ch = raw[i]
		if (/\s/.test(ch)) {
			if (!lastWasSpace) {
				text += ' '
				rawIndex.push(i)
				lastWasSpace = true
			}
			continue
		}
		text += ch
		rawIndex.push(i)
		lastWasSpace = false
	}

	if (text.endsWith(' ')) {
		text = text.slice(0, -1)
		rawIndex.pop()
	}
	return { text, rawIndex }
}

interface ParsedDocLine extends ParsedLine {
	lineIndex?: number
}

function hasLeadingTimeTag(line: string): boolean {
	const match = /^\[([^\]]*)\]/.exec(line.trimStart())
	return match ? parseTimeTag(match[1]) !== null : false
}

/**
 * Merge malformed wrapped lines where the opening timestamp is on one line
 * and the text + closing timestamp are on the next line without an opening
 * tag (e.g. `[01:12.29]é \n esse combustível...[01:15.64]`).
 */
function mergeContinuedLines(text: string): string[] {
	const merged: string[] = []
	for (const rawLine of text.split(/\r?\n/)) {
		const previous = merged[merged.length - 1]
		if (
			previous !== undefined &&
			rawLine.trim() !== '' &&
			!previous.trim().startsWith('#') &&
			!hasLeadingTimeTag(rawLine) &&
			/\[\d+:\d+(?:\.\d+)?\]/.test(rawLine)
		) {
			const previousInfo = splitLine(previous)
			if (previousInfo.chunks.length > 0 && previousInfo.closingTime == null) {
				merged[merged.length - 1] = `${previous.trimEnd()} ${rawLine.trimStart()}`
				continue
			}
		}
		merged.push(rawLine)
	}
	return merged
}

function parseEditedLyrics(text: string): ParsedDocLine[] {
	const lines: ParsedDocLine[] = []

	for (const rawLine of mergeContinuedLines(text)) {
		const trimmed = rawLine.trim()
		if (!trimmed) {
			lines.push({ text: '', timed: false, start: 0, chunks: [] })
			continue
		}
		if (trimmed.startsWith('#')) {
			lines.push({ text: `// ${trimmed.replace(/^#\s*/, '')}`, timed: false, start: 0, chunks: [] })
			continue
		}

		const { chunks, closingTime } = splitLine(rawLine)
		const plain = rawLine.replace(TIME_TAG_RE, '').replace(SPECIAL_TAG_RE, '')
		const normalizedPlain = normalizeWithMap(plain).text

		if (chunks.length === 0) {
			lines.push({ text: normalizedPlain, timed: false, start: 0, chunks: [] })
			continue
		}

		const rawJoined = chunks.map((c) => c.text).join('')
		const normalized = normalizeWithMap(rawJoined)
		const onlySpecial = normalized.text === '' && /\{[^}]*\}/.test(rawLine)
		lines.push({
			text: normalized.text,
			timed: !onlySpecial,
			start: chunks[0].time,
			closingTime,
			chunks,
		})
	}

	return lines
}

export interface KleprojLyricsResult {
	lyrics: string
	timing: LineTiming[]
	warnings: string[]
}

/**
 * Convert karlyriceditor lyric text into Kary lyrics and timings.
 *
 * The editor stores lines as `[start]chunk[start]chunk...[end]` where every
 * bracket starts the text that follows it and a final empty chunk closes the
 * line (LRC2). LRC1 lines only carry the start tag. Word/syllable timings are
 * interpolated across the characters of each chunk so both syllable splits and
 * multi-word chunks align with Kary's whitespace-delimited words.
 */
export function convertKleprojLyrics(text: string, lyricType: number): KleprojLyricsResult {
	void lyricType
	const warnings: string[] = []
	const parsed = parseEditedLyrics(text)
	const timing: LineTiming[] = []

	// Trim trailing blank lines but preserve interior paragraph separators.
	while (parsed.length > 0 && !parsed[parsed.length - 1].text.trim()) parsed.pop()

	let lyricIndex = 0
	for (let i = 0; i < parsed.length; i++) {
		const line = parsed[i]
		if (!line.text.trim()) continue
		lyricIndex++
		if (!line.timed || line.chunks.length === 0) continue

		const start = line.start
		let lineEnd = line.closingTime
		if (lineEnd == null) {
			const nextTimed = parsed.slice(i + 1).find((l) => l.timed && l.chunks.length > 0)
			if (nextTimed && nextTimed.start > start) lineEnd = nextTimed.start
		}

		const wordTimings: WordTiming[] = []
		if (line.chunks.length > 1) {
			const rawText = line.chunks.map((c) => c.text).join('')
			const chunks: { startChar: number; endChar: number; startTime: number; endTime: number }[] =
				[]
			let cursor = 0
			for (let c = 0; c < line.chunks.length; c++) {
				const chunk = line.chunks[c]
				const startChar = cursor
				cursor += chunk.text.length
				const next = line.chunks[c + 1]
				const endTime = next ? next.time : (lineEnd ?? chunk.time)
				chunks.push({
					startChar,
					endChar: cursor,
					startTime: chunk.time,
					endTime: Math.max(chunk.time, endTime),
				})
			}

			const timeAt = (rawPos: number): number => {
				if (rawPos >= rawText.length) return lineEnd ?? start
				const chunk = chunks.find((c) => rawPos < c.endChar)
				if (!chunk) return lineEnd ?? start
				const length = Math.max(1, chunk.endChar - chunk.startChar)
				const fraction = (rawPos - chunk.startChar) / length
				return chunk.startTime + (chunk.endTime - chunk.startTime) * fraction
			}

			const { text: normalizedText, rawIndex } = normalizeWithMap(rawText)
			const wordRegex = /\S+/g
			for (const match of normalizedText.matchAll(wordRegex)) {
				const charStart = match.index ?? 0
				const charEnd = charStart + match[0].length
				const rawStart = rawIndex[charStart] ?? 0
				const rawEnd = charEnd < rawIndex.length ? rawIndex[charEnd] : rawText.length
				const wordStart = timeAt(rawStart)
				const wordEnd = timeAt(rawEnd)
				const offset = round3(Math.max(0, wordStart - start))
				const duration = round3(Math.max(0, wordEnd - wordStart))
				wordTimings.push({
					offset,
					...(duration > 0 ? { duration } : {}),
				})
			}
		}

		const duration = lineEnd != null && lineEnd > start ? round3(lineEnd - start) : undefined
		timing.push({
			lineIndex: lyricIndex,
			start: round3(start),
			...(duration != null ? { duration } : {}),
			wordTimings,
		})
	}

	if (parsed.some((l) => l.timed && l.text.trim() === '')) {
		warnings.push('Algumas linhas de tempo vazias foram ignoradas.')
	}

	return {
		lyrics: parsed
			.map((l) => l.text)
			.join('\n')
			.trim(),
		timing,
		warnings,
	}
}

// ---------------------------------------------------------------------------
// Project conversion
// ---------------------------------------------------------------------------

function validColor(value: string | undefined): string | null {
	if (!value) return null
	const color = value.trim()
	if (/^#[0-9a-f]{3}$/i.test(color)) {
		return (
			'#' +
			color
				.slice(1)
				.split('')
				.map((c) => c + c)
				.join('')
		)
	}
	if (/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(color)) return color
	if (isNamedColor(color)) return color.toLowerCase()
	return null
}

function sanitizeFlatName(name: string): string {
	const base = basename(name)
		.replace(/[\u0000-\u001f]/g, '')
		.trim()
	return base || 'media'
}

export function convertKleproj(
	data: KleprojData,
	media: Map<string, Uint8Array> = new Map(),
	fallbackTitle?: string,
	options: KleprojConversionOptions = {},
): KleprojConversionResult {
	const warnings: string[] = []
	const fields = data.fields
	const lyricType = Number(fields.get(FIELD_LYRICS_TYPE) ?? 2)
	const lyricsSource = fields.get(FIELD_LYRICS_NEW) ?? fields.get(FIELD_LYRICS_OLD) ?? ''
	const lyricResult = convertKleprojLyrics(lyricsSource, lyricType)
	warnings.push(...lyricResult.warnings)

	const mediaByBasename = new Map<string, { name: string; bytes: Uint8Array }>()
	for (const [name, bytes] of media) {
		mediaByBasename.set(basename(name).toLowerCase(), { name: sanitizeFlatName(name), bytes })
	}

	const aliases = new Map<string, string>()
	if (options.mediaAliases) {
		for (const [from, to] of options.mediaAliases) {
			aliases.set(basename(from).toLowerCase(), basename(to))
		}
	}

	const files = new Map<string, Uint8Array>()
	const usedNames = new Map<string, string>()

	const resolveMedia = (path: string): { name: string; bytes: Uint8Array } | null => {
		const clean = cleanMediaRefPath(path)
		const refName = basename(clean).toLowerCase()
		if (!refName) return null
		const alias = aliases.get(refName)
		const lookupName = (alias ?? refName).toLowerCase()
		const entry = mediaByBasename.get(lookupName)
		if (!entry) return null
		const lower = entry.name.toLowerCase()
		const existing = usedNames.get(lower)
		const name = existing ?? entry.name
		usedNames.set(lower, name)
		if (!files.has(name)) files.set(name, entry.bytes)
		return { name, bytes: entry.bytes }
	}

	const layers: BackgroundLayer[] = []
	const audio: AudioEntry[] = []
	const imagePaths = new Set<string>()
	const videoPaths = new Set<string>()

	const background =
		validColor(fields.get(FIELD_VIDEO_BGCOLOR)) ??
		validColor(fields.get(FIELD_CDG_BGCOLOR)) ??
		defaultColorLayer.color
	layers.push({ ...defaultColorLayer, color: background })

	const addImageLayer = (path: string): boolean => {
		if (!path.trim()) return false
		const resolved = resolveMedia(path)
		if (!resolved) return false
		if (imagePaths.has(resolved.name)) return true
		imagePaths.add(resolved.name)
		const layer: ImageLayer = {
			kind: 'image',
			path: resolved.name,
			name: resolved.name,
			enabled: true,
			opacity: 1,
			scale: 1,
			x: 0,
			y: 0,
			rotation: 0,
		}
		layers.push(layer)
		return true
	}

	const addVideoLayer = (path: string): boolean => {
		if (!path.trim()) return false
		const resolved = resolveMedia(path)
		if (!resolved) return false
		if (videoPaths.has(resolved.name)) return true
		videoPaths.add(resolved.name)
		const layer: VideoLayer = {
			kind: 'video',
			path: resolved.name,
			name: resolved.name,
			volume: 0,
			enabled: true,
			opacity: 1,
			startTime: 0,
		}
		layers.push(layer)
		return true
	}

	const addAudioEntry = (path: string): boolean => {
		if (!path.trim()) return false
		const resolved = resolveMedia(path)
		if (!resolved) return false
		if (audio.some((entry) => entry.path === resolved.name)) return true
		audio.push({
			kind: 'audio',
			path: resolved.name,
			name: resolved.name,
			volume: 1,
			enabled: true,
		})
		return true
	}

	const missingImages: string[] = []
	const attachImageRef = (path: string | undefined) => {
		const clean = cleanMediaRefPath(path ?? '')
		if (!clean) return false
		if (addImageLayer(clean)) return true
		missingImages.push(basename(clean))
		return false
	}

	const attachVideoRef = (path: string | undefined) => {
		const clean = cleanMediaRefPath(path ?? '')
		if (!clean) return
		if (!addVideoLayer(clean)) warnings.push(`Vídeo não encontrado: ${basename(clean)}`)
	}

	attachImageRef(fields.get(FIELD_BACKGROUND))
	attachImageRef(fields.get(FIELD_COVER))
	attachVideoRef(fields.get(FIELD_VIDEO))

	for (const ref of getKleprojMediaRefs(data)) {
		if (ref.source !== 'lyric') continue
		if (ref.kind === 'image') attachImageRef(ref.path)
		else if (ref.kind === 'video') attachVideoRef(ref.path)
	}

	let coverUsed = false
	if (options.cover) {
		const coverPath = cleanMediaRefPath(options.cover)
		if (!coverPath) {
			// ignore
		} else if (imagePaths.size === 0 && addImageLayer(coverPath)) {
			coverUsed = true
		} else if (imagePaths.size === 0) {
			warnings.push(`Capa não encontrada: ${basename(coverPath)}`)
		}
	}
	if (!coverUsed) {
		for (const missing of missingImages) {
			warnings.push(`Imagem não encontrada: ${missing}`)
		}
	}

	const musicCandidates = [fields.get(FIELD_MUSIC_FILE), fields.get(FIELD_MP3_FILE)].filter(
		(path): path is string => !!path?.trim(),
	)
	if (musicCandidates.length === 0) {
		// no audio
	} else {
		let added = false
		for (const musicPath of musicCandidates) {
			if (addAudioEntry(musicPath)) {
				added = true
				break
			}
		}
		if (!added) {
			warnings.push(`Áudio não encontrado: ${basename(musicCandidates[0])}`)
		}
	}

	const style = { ...defaultStyle }
	const fontFamily = fields.get(FIELD_VIDEO_FONT)?.trim() || fields.get(FIELD_CDG_FONT)?.trim()
	if (fontFamily) style.fontFamily = fontFamily
	const sungColor =
		validColor(fields.get(FIELD_VIDEO_INACTIVE_COLOR)) ??
		validColor(fields.get(FIELD_CDG_INACTIVE_COLOR))
	const unsungColor =
		validColor(fields.get(FIELD_VIDEO_ACTIVE_COLOR)) ??
		validColor(fields.get(FIELD_CDG_ACTIVE_COLOR))
	if (sungColor) style.textColor = sungColor
	if (unsungColor) style.darkTextColor = unsungColor
	const fontSize = Number(fields.get(FIELD_VIDEO_FONTSIZE) ?? '')
	if (Number.isFinite(fontSize) && fontSize >= 8 && fontSize <= 400) {
		style.textSize = fontSize
	}

	const title = (fields.get(FIELD_TITLE) ?? '').trim()
	const artist = (fields.get(FIELD_ARTIST) ?? '').trim()
	const creator = (fields.get(FIELD_CREATED_BY) ?? '').trim()
	const application = fields.get(FIELD_APPLICATION)?.trim()
	const appVersion = fields.get(FIELD_APPVERSION)?.trim()
	const source = application
		? `karlyriceditor:${application}${appVersion ? ` ${appVersion}` : ''}`
		: 'karlyriceditor'

	const metadata = {
		...defaultMetadata,
		title: title || fallbackTitle || '',
		artist,
		creator,
		source,
	}

	const project: Project = {
		metadata,
		layers,
		audio,
		overlay: { ...defaultOverlay },
		style,
		lyrics: lyricResult.lyrics,
		parodyLyrics: '',
		activeLyrics: 'original',
		timing: lyricResult.timing,
		textElements: [],
		interludes: [],
		countdowns: [],
		tempo: { ...defaultTempo },
	}

	return { project, files, warnings }
}
