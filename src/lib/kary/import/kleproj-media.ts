/**
 * Pairs karlyriceditor project references with available auxiliary files.
 *
 * Projects often hold old absolute paths; users bring only the actual media
 * files (often renamed). This resolves each reference against the available
 * candidates, adds aliases for renamed files and falls back to a cover image
 * matched by the project title when the referenced image is unavailable.
 */

import { getKleprojMediaRefs, type KleprojData } from './kleproj'
import {
	matchCoverByTitle,
	matchMediaRef,
	type MediaKind,
	type NamedMediaCandidate,
} from './media-match'

export interface KleprojMediaMatch {
	kind: MediaKind
	source: 'reference' | 'cover'
	reference?: string
	matched: string
	score: number
	reason: 'exact' | 'normalized' | 'fuzzy'
}

export interface ResolvedKleprojMedia<T> {
	/** Matched actual files, keyed by actual basename. */
	media: Map<string, T>
	/** Referenced basename (lowercase) → actual basename, for converter lookup. */
	aliases: Map<string, string>
	/** Actual basename of a title-matched cover image, when used. */
	cover?: string
	matches: KleprojMediaMatch[]
}

export function resolveKleprojMedia<T>(
	data: KleprojData,
	auxMedia: Map<string, T>,
	options: { title?: string } = {},
): ResolvedKleprojMedia<T> {
	const candidates: NamedMediaCandidate<T>[] = [...auxMedia.entries()].map(([name, value]) => ({
		name,
		value,
	}))
	const resolved: ResolvedKleprojMedia<T> = {
		media: new Map(),
		aliases: new Map(),
		matches: [],
	}

	let matchedImageRef = false
	for (const ref of getKleprojMediaRefs(data)) {
		const match = matchMediaRef(ref.path, candidates, ref.kind)
		if (!match) continue
		resolved.media.set(match.name, match.value)
		resolved.aliases.set(ref.basename.toLowerCase(), match.name)
		resolved.matches.push({
			kind: ref.kind,
			source: 'reference',
			reference: ref.path,
			matched: match.name,
			score: match.score,
			reason: match.reason,
		})
		if (ref.kind === 'image') matchedImageRef = true
	}

	if (!matchedImageRef) {
		const title = options.title?.trim() || (data.fields.get(5) ?? '').trim()
		if (title) {
			const imageCandidates = candidates.filter(
				(candidate) => !/_thumb(?:\.|$)/i.test(candidate.name),
			)
			const cover = matchCoverByTitle(title, imageCandidates)
			if (cover) {
				resolved.cover = cover.name
				if (!resolved.media.has(cover.name)) {
					resolved.media.set(cover.name, cover.value)
				}
				resolved.matches.push({
					kind: 'image',
					source: 'cover',
					matched: cover.name,
					score: cover.score,
					reason: cover.reason,
				})
			}
		}
	}

	return resolved
}
