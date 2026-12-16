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
