export interface MetadataSuggestion {
	value: string
	source: 'metadata' | 'filename'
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
