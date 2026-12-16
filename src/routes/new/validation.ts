/** Metadata is required, but projects may be created before adding media. */
export function canCreateProject(title: string, artist: string, busy: boolean): boolean {
	return !busy && !!title.trim() && !!artist.trim()
}
