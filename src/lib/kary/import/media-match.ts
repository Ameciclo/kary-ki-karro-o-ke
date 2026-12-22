/**
 * Heuristics for pairing karlyriceditor references with renamed media files.
 *
 * The projects store old absolute paths (often from another machine). The
 * actual asset files may have accents, different separators, extra quality
 * tags or a different extension. These helpers normalize names and compare
 * token/bigram similarity without guessing when the result is ambiguous.
 */

export type MediaKind = 'audio' | 'image' | 'video'

export interface NamedMediaCandidate<T = string> {
	name: string
	value: T
}

export interface MediaMatch<T = string> {
	name: string
	value: T
	score: number
	reason: 'exact' | 'normalized' | 'fuzzy'
	/** Difference between the best and second-best fuzzy scores (0–1). */
	margin: number
}

const KIND_BY_EXTENSION: Record<string, MediaKind> = {
	mp3: 'audio',
	m4a: 'audio',
	wav: 'audio',
	ogg: 'audio',
	oga: 'audio',
	opus: 'audio',
	flac: 'audio',
	aac: 'audio',
	wma: 'audio',
	png: 'image',
	jpg: 'image',
	jpeg: 'image',
	webp: 'image',
	gif: 'image',
	bmp: 'image',
	avif: 'image',
	mp4: 'video',
	m4v: 'video',
	webm: 'video',
	avi: 'video',
	mkv: 'video',
	mov: 'video',
}

const STOP_WORDS = new Set([
	'a',
	'o',
	'e',
	'de',
	'da',
	'do',
	'das',
	'dos',
	'em',
	'no',
	'na',
	'nos',
	'nas',
	'com',
	'pra',
	'para',
	'que',
	'the',
	'and',
	'of',
	'feat',
	'ft',
])

const MIN_FUZZY_SCORE = 0.4
const MIN_FUZZY_MARGIN = 0.08
const MIN_COVER_SCORE = 0.75

export function mediaKindOfFileName(name: string): MediaKind | null {
	const match = /\.([a-z0-9]+)$/i.exec(name.trim())
	if (!match) return null
	return KIND_BY_EXTENSION[match[1].toLowerCase()] ?? null
}

export function stemOfFileName(name: string): string {
	const base = basenameFromMediaPath(name)
	const dot = base.lastIndexOf('.')
	return dot > 0 ? base.slice(0, dot) : base
}

/** Basename of a media reference, ignoring Windows paths and `;STARTFRAME=`. */
export function basenameFromMediaPath(path: string): string {
	const withoutFrame = path.replace(/;STARTFRAME=\d+\s*$/i, '').trim()
	const normalized = withoutFrame.replace(/\\/g, '/')
	const idx = normalized.lastIndexOf('/')
	return (idx >= 0 ? normalized.slice(idx + 1) : normalized).trim()
}

/** Remove karlyriceditor `;STARTFRAME=…` suffix from a video path. */
export function cleanMediaRefPath(path: string): string {
	return path.replace(/;STARTFRAME=\d+\s*$/i, '').trim()
}

export function normalizeMatchText(value: string): string {
	return value
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, ' ')
		.trim()
}

function tokenize(value: string, filterStopWords = true): string[] {
	const tokens = normalizeMatchText(value).split(' ').filter(Boolean)
	return filterStopWords ? tokens.filter((token) => !STOP_WORDS.has(token)) : tokens
}

function uniqueTokens(value: string): string[] {
	return [...new Set(tokenize(value).filter((token) => token.length > 1))]
}

function bigramDice(a: string, b: string): number {
	const bigrams = (text: string): Map<string, number> => {
		const normalized = normalizeMatchText(text).replace(/ /g, '')
		const map = new Map<string, number>()
		for (let i = 0; i < normalized.length - 1; i++) {
			const key = normalized.slice(i, i + 2)
			map.set(key, (map.get(key) ?? 0) + 1)
		}
		return map
	}

	const left = bigrams(a)
	const right = bigrams(b)
	let leftSize = 0
	let rightSize = 0
	let intersection = 0
	for (const count of left.values()) leftSize += count
	for (const count of right.values()) rightSize += count
	for (const [key, count] of left) {
		intersection += Math.min(count, right.get(key) ?? 0)
	}
	return leftSize + rightSize > 0 ? (2 * intersection) / (leftSize + rightSize) : 0
}

function levenshtein(a: string, b: string): number {
	if (a === b) return 0
	if (!a.length) return b.length
	if (!b.length) return a.length

	let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
	for (let i = 1; i <= a.length; i++) {
		const current = [i]
		for (let j = 1; j <= b.length; j++) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1
			current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost)
		}
		previous = current
	}
	return previous[b.length]
}

function tokenSimilarity(a: string, b: string): number {
	if (a === b) return 1
	const longest = Math.max(a.length, b.length)
	if (Math.min(a.length, b.length) < 4) return 0
	const distance = levenshtein(a, b)
	const similarity = 1 - distance / longest
	return similarity >= 0.75 ? similarity : 0
}

function fuzzyRefScore(refName: string, candidateName: string): number {
	const refStem = stemOfFileName(refName)
	const candidateStem = stemOfFileName(candidateName)
	const refTokens = new Set(tokenize(refStem, false))
	const candidateTokens = new Set(tokenize(candidateStem, false))
	if (refTokens.size === 0 || candidateTokens.size === 0) return 0

	let intersection = 0
	for (const token of refTokens) {
		if (candidateTokens.has(token)) intersection++
	}
	const containment = intersection / Math.min(refTokens.size, candidateTokens.size)
	const dice = bigramDice(refStem, candidateStem)
	return 0.75 * containment + 0.25 * dice
}

function extensionOf(name: string): string {
	const match = /\.([a-z0-9]+)$/i.exec(name.trim())
	return match ? match[1].toLowerCase() : ''
}

interface RankedMatch<T> extends MediaMatch<T> {
	rank: number
}

function compareRanked<T>(a: RankedMatch<T>, b: RankedMatch<T>): number {
	if (b.rank !== a.rank) return b.rank - a.rank
	if (b.score !== a.score) return b.score - a.score
	const aLength = a.name.length
	const bLength = b.name.length
	if (aLength !== bLength) return aLength - bLength
	return a.name.localeCompare(b.name)
}

/**
 * Find the best candidate for a project media reference. Falls back to fuzzy
 * matching only when the best result is clear enough; ambiguous cases return
 * null so the caller can warn instead of attaching the wrong file.
 */
export function matchMediaRef<T>(
	refPath: string,
	candidates: readonly NamedMediaCandidate<T>[],
	kind: MediaKind,
): MediaMatch<T> | null {
	const refName = basenameFromMediaPath(refPath)
	if (!refName) return null
	const refStemNorm = normalizeMatchText(stemOfFileName(refName))
	const refExt = extensionOf(refName)

	const ranked: RankedMatch<T>[] = []
	for (const candidate of candidates) {
		if (mediaKindOfFileName(candidate.name) !== kind) continue
		const exact = candidate.name.toLowerCase() === refName.toLowerCase()
		const normalized = normalizeMatchText(stemOfFileName(candidate.name)) === refStemNorm
		const reason = exact ? 'exact' : normalized ? 'normalized' : 'fuzzy'
		const rank = exact ? 3 : normalized ? 2 : 1
		const score = rank > 1 ? 1 : fuzzyRefScore(refName, candidate.name)
		ranked.push({
			name: candidate.name,
			value: candidate.value,
			score,
			reason,
			margin: 0,
			rank,
		})
	}
	if (ranked.length === 0) return null
	ranked.sort(compareRanked)

	const toMatch = (entry: RankedMatch<T>, margin = 0): MediaMatch<T> => ({
		name: entry.name,
		value: entry.value,
		score: entry.score,
		reason: entry.reason,
		margin,
	})

	const top = ranked[0]
	if (top.rank === 1) {
		const second = ranked[1]
		const margin = top.score - (second?.score ?? 0)
		if (top.score < MIN_FUZZY_SCORE || margin < MIN_FUZZY_MARGIN) return null
		return toMatch(top, margin)
	}

	// Prefer a matching extension when two candidates tie on rank/score.
	const sameRankAndScore = ranked.filter(
		(entry) => entry.rank === top.rank && entry.score === top.score,
	)
	if (sameRankAndScore.length > 1 && refExt) {
		const sameExtension = sameRankAndScore.find((entry) => extensionOf(entry.name) === refExt)
		if (sameExtension) return toMatch(sameExtension)
	}
	return toMatch(top)
}

/**
 * Match a project title to a cover image filename. Covers are often named
 * `Original - Paródia.png`, so the best-matching segment is compared against
 * the project title (which may include both names or just the parody name).
 */
export function matchCoverByTitle<T>(
	title: string,
	candidates: readonly NamedMediaCandidate<T>[],
): MediaMatch<T> | null {
	const titleTokens = uniqueTokens(title)
	if (titleTokens.length === 0) return null

	const ranked: MediaMatch<T>[] = []
	for (const candidate of candidates) {
		if (mediaKindOfFileName(candidate.name) !== 'image') continue
		const stem = stemOfFileName(candidate.name)
		const segments = stem
			.split(/\s+[-–—]\s+/)
			.map((segment) => segment.trim())
			.filter(Boolean)
		if (segments.length === 0) segments.push(stem)

		let best = 0
		for (const segment of segments) {
			const segmentTokens = uniqueTokens(segment)
			if (segmentTokens.length === 0) continue
			let covered = 0
			for (const token of segmentTokens) {
				let tokenBest = 0
				for (const titleToken of titleTokens) {
					tokenBest = Math.max(tokenBest, tokenSimilarity(token, titleToken))
				}
				if (tokenBest >= 0.75) covered += tokenBest
			}
			best = Math.max(best, covered / segmentTokens.length)
		}
		if (best > 0) {
			ranked.push({
				name: candidate.name,
				value: candidate.value,
				score: best,
				reason: best >= 1 ? 'normalized' : 'fuzzy',
				margin: 0,
			})
		}
	}
	if (ranked.length === 0) return null
	ranked.sort((a, b) => {
		if (b.score !== a.score) return b.score - a.score
		if (a.name.length !== b.name.length) return a.name.length - b.name.length
		return a.name.localeCompare(b.name)
	})
	const top = ranked[0]
	if (top.score < MIN_COVER_SCORE) return null
	const second = ranked.find((entry) => entry.name !== top.name)
	return { ...top, margin: top.score - (second?.score ?? 0) }
}
