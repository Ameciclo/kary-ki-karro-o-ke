/** Only allow ordinary web links, never executable URL schemes or credentials. */
export function safeExternalUrl(value: string): string | null {
	try {
		const url = new URL(value.trim())
		if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
		return url.href
	} catch {
		return null
	}
}

/** Open a registered server without carrying query parameters or fragments. */
export function serverPageUrl(value: string): string | null {
	const safe = safeExternalUrl(value)
	if (!safe) return null
	const url = new URL(safe)
	url.search = ''
	url.hash = ''
	return url.href
}
