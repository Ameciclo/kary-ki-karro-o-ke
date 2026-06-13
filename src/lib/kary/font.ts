export function getFontString(
	fontFamily: string,
	fontSize: number,
	fontWeight: number | string,
	fontStyle: 'normal' | 'italic' | 'oblique' = 'normal',
): string {
	const families = fontFamily
		.split(',')
		.map((f) => `"${f.trim()}"`)
		.join(', ')

	return `${fontStyle} ${fontWeight} ${fontSize}px ${families}, sans-serif`
}
