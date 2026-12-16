export interface MetadataSuggestion {
	value: string
	source: 'metadata' | 'filename' | 'search'
}

/** Both fields may use any suggestion: metadata can be swapped or incorrect. */
export function combineSuggestions(...groups: MetadataSuggestion[][]): MetadataSuggestion[] {
	const seen = new Set<string>()
	return groups.flat().filter((item) => {
		const key = item.value.trim().toLocaleLowerCase()
		if (!key || seen.has(key)) return false
		seen.add(key)
		return true
	})
}

/** Keep metadata and filename suggestions distinct unless they contain the same text. */
export function metadataSuggestions(
	filename: string,
	metadata: { title?: string; artist?: string } = {},
): { titles: MetadataSuggestion[]; artists: MetadataSuggestion[] } {
	const titles: MetadataSuggestion[] = []
	const artists: MetadataSuggestion[] = []
	const title = metadata.title?.trim()
	const artist = metadata.artist?.trim()
	const filenameTitle = filename.replace(/\.[^.]+$/, '').trim()
	if (title) titles.push({ value: title, source: 'metadata' })
	if (filenameTitle && !titles.some((item) => item.value === filenameTitle))
		titles.push({ value: filenameTitle, source: 'filename' })
	if (artist) artists.push({ value: artist, source: 'metadata' })
	return { titles, artists }
}
