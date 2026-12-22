/**
 * Ki-Karro-Okê acervo (catalog.json / parodies metadata.json) support.
 *
 * The acervo repository (ki-karro-o-ke-acervo) publishes a `catalog.json`
 * aggregate and per-parody `parodies/<slug>/metadata.json` files. This module
 * parses those JSON documents and maps an entry to a Kary project.
 */

import { defaultColorLayer, defaultOverlay, defaultStyle, defaultTempo } from '../defaults'
import type { BackgroundLayer, ImageLayer, LineTiming, Project } from '../kary'

export type AcervoAssetType =
	| 'karaoke_video'
	| 'sung_video'
	| 'sung_audio'
	| 'karaoke_audio'
	| 'instrumental'
	| 'original_audio'
	| 'timed_lyrics'
	| 'kary_project'
	| 'cover'
	| 'other'

export interface AcervoAsset {
	type: string
	provider?: string
	title?: string
	url?: string
	path?: string
	allowPlayback?: boolean
	allowDownload?: boolean
	rightsStatus?: string
	notes?: string
}

export interface AcervoEntry {
	catalogId?: string
	title: string
	slug?: string
	originalTitle?: string
	originalArtist?: string
	originalComposers?: string
	authors?: string
	lyrics?: string
	description?: string
	themes?: string[]
	createdDate?: string
	lyricsStatus?: string
	catalogSource?: { section?: string; page?: number }
	assets?: AcervoAsset[]
}

export interface AcervoCatalog {
	version: number
	generatedAt?: string
	entries: AcervoEntry[]
}

export interface AcervoEntryExtras {
	lyrics?: string
	timing?: LineTiming[]
	audio?: { path: string; name: string }
	cover?: { path: string; name: string }
}

export function acervoSourceId(entry: AcervoEntry): string {
	return `acervo:${entry.catalogId || entry.slug || entry.title}`
}

function asString(value: unknown): string | undefined {
	return typeof value === 'string' ? value : undefined
}

function asAsset(value: unknown): AcervoAsset | null {
	if (!value || typeof value !== 'object') return null
	const raw = value as Record<string, unknown>
	const type = asString(raw.type)
	if (!type) return null
	return {
		type,
		...(asString(raw.provider) ? { provider: asString(raw.provider) } : {}),
		...(asString(raw.title) ? { title: asString(raw.title) } : {}),
		...(asString(raw.url) ? { url: asString(raw.url) } : {}),
		...(asString(raw.path) ? { path: asString(raw.path) } : {}),
		...(typeof raw.allowPlayback === 'boolean' ? { allowPlayback: raw.allowPlayback } : {}),
		...(typeof raw.allowDownload === 'boolean' ? { allowDownload: raw.allowDownload } : {}),
		...(asString(raw.rightsStatus) ? { rightsStatus: asString(raw.rightsStatus) } : {}),
		...(asString(raw.notes) ? { notes: asString(raw.notes) } : {}),
	}
}

function asEntry(value: unknown): AcervoEntry | null {
	if (!value || typeof value !== 'object') return null
	const raw = value as Record<string, unknown>
	const title = asString(raw.title)
	if (!title) return null
	const assets = Array.isArray(raw.assets)
		? raw.assets.map(asAsset).filter((a): a is AcervoAsset => a !== null)
		: []
	const themes = Array.isArray(raw.themes)
		? raw.themes.filter((t): t is string => typeof t === 'string')
		: undefined
	const catalogSourceRaw =
		raw.catalogSource && typeof raw.catalogSource === 'object'
			? (raw.catalogSource as Record<string, unknown>)
			: null

	return {
		...(asString(raw.catalogId) ? { catalogId: asString(raw.catalogId) } : {}),
		title,
		...(asString(raw.slug) ? { slug: asString(raw.slug) } : {}),
		...(asString(raw.originalTitle) ? { originalTitle: asString(raw.originalTitle) } : {}),
		...(asString(raw.originalArtist) ? { originalArtist: asString(raw.originalArtist) } : {}),
		...(asString(raw.originalComposers)
			? { originalComposers: asString(raw.originalComposers) }
			: {}),
		...(asString(raw.authors) ? { authors: asString(raw.authors) } : {}),
		...(asString(raw.lyrics) ? { lyrics: asString(raw.lyrics) } : {}),
		...(asString(raw.description) ? { description: asString(raw.description) } : {}),
		...(themes ? { themes } : {}),
		...(asString(raw.createdDate) ? { createdDate: asString(raw.createdDate) } : {}),
		...(asString(raw.lyricsStatus) ? { lyricsStatus: asString(raw.lyricsStatus) } : {}),
		...(catalogSourceRaw
			? {
					catalogSource: {
						...(asString(catalogSourceRaw.section)
							? { section: asString(catalogSourceRaw.section) }
							: {}),
						...(typeof catalogSourceRaw.page === 'number' ? { page: catalogSourceRaw.page } : {}),
					},
				}
			: {}),
		assets,
	}
}

/**
 * Parse a catalog.json, an array of entries, or a single metadata.json.
 * Throws a user-facing Error when the document does not look like an acervo.
 */
export function parseAcervoEntries(jsonText: string): AcervoEntry[] {
	let parsed: unknown
	try {
		parsed = JSON.parse(jsonText)
	} catch {
		throw new Error('JSON inválido: não foi possível ler o acervo.')
	}

	if (Array.isArray(parsed)) {
		const entries = parsed.map(asEntry).filter((e): e is AcervoEntry => e !== null)
		if (entries.length === 0) throw new Error('O acervo não contém paródias válidas.')
		return entries
	}

	if (parsed && typeof parsed === 'object') {
		const raw = parsed as Record<string, unknown>
		if (Array.isArray(raw.entries)) {
			const entries = raw.entries.map(asEntry).filter((e): e is AcervoEntry => e !== null)
			if (entries.length === 0) throw new Error('O acervo não contém paródias válidas.')
			return entries
		}
		const single = asEntry(parsed)
		if (single) return [single]
	}

	throw new Error('Arquivo não reconhecido como acervo de paródias.')
}

export function findAcervoAsset(entry: AcervoEntry, types: string[]): AcervoAsset | undefined {
	const order = new Map(types.map((type, index) => [type, index]))
	return (entry.assets ?? [])
		.filter((asset) => asset.path && order.has(asset.type))
		.sort((a, b) => (order.get(a.type) ?? 0) - (order.get(b.type) ?? 0))[0]
}

/**
 * Build a new Kary project from an acervo entry. Acervo `title` is the parody
 * title, while Kary stores the original song in `title` and the parody title
 * in `parodyTitle`; the acervo authors become `parodyArtist` / `creator`.
 */
function createCoverLayer(cover: { path: string; name: string }): ImageLayer {
	return {
		kind: 'image',
		path: cover.path,
		name: cover.name,
		enabled: true,
		opacity: 1,
		scale: 1,
		x: 0,
		y: 0,
		rotation: 0,
	}
}

function applyAcervoMetadata(project: Project, entry: AcervoEntry): void {
	const metadata = project.metadata
	metadata.title = entry.originalTitle?.trim() || entry.title || metadata.title
	metadata.artist = entry.originalArtist?.trim() || metadata.artist || ''
	metadata.creator = entry.authors?.trim() || metadata.creator || ''
	metadata.parodyTitle = entry.title || metadata.parodyTitle
	if (entry.authors?.trim()) metadata.parodyArtist = entry.authors.trim()
	metadata.source = acervoSourceId(entry)
}

/**
 * Enrich a ready-made `.kary` project from an acervo entry with the metadata
 * and extras (cover/audio/timed lyrics) available in the archive, without
 * overwriting what the project already contains.
 */
export function applyAcervoEntryToProject(
	project: Project,
	entry: AcervoEntry,
	extras: AcervoEntryExtras = {},
): void {
	applyAcervoMetadata(project, entry)

	if (!project.lyrics.trim() && extras.lyrics) project.lyrics = extras.lyrics
	if (project.timing.length === 0 && extras.timing) project.timing = extras.timing
	if (extras.audio && project.audio.length === 0) {
		project.audio.push({
			kind: 'audio',
			path: extras.audio.path,
			name: extras.audio.name,
			volume: 1,
			enabled: true,
		})
	}
	if (extras.cover && !project.layers.some((layer) => layer.kind === 'image')) {
		project.layers.push(createCoverLayer(extras.cover))
	}
}

export function acervoEntryToProject(entry: AcervoEntry, extras: AcervoEntryExtras = {}): Project {
	const layers: BackgroundLayer[] = [{ ...defaultColorLayer }]
	if (extras.cover) layers.push(createCoverLayer(extras.cover))

	return {
		metadata: {
			title: entry.originalTitle?.trim() || entry.title,
			artist: entry.originalArtist?.trim() || '',
			creator: entry.authors?.trim() || '',
			parodyTitle: entry.title,
			...(entry.authors?.trim() ? { parodyArtist: entry.authors.trim() } : {}),
			source: acervoSourceId(entry),
		},
		layers,
		audio: extras.audio
			? [
					{
						kind: 'audio',
						path: extras.audio.path,
						name: extras.audio.name,
						volume: 1,
						enabled: true,
					},
				]
			: [],
		overlay: { ...defaultOverlay },
		style: { ...defaultStyle },
		lyrics: extras.lyrics ?? entry.lyrics ?? '',
		parodyLyrics: '',
		activeLyrics: 'original',
		timing: extras.timing ?? [],
		textElements: [],
		interludes: [],
		countdowns: [],
		tempo: { ...defaultTempo },
	}
}
