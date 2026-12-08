/**
 * Automatic line breaker: split lyric lines that are too long at their commas,
 * semicolons, periods, colons and dashes — the punctuation stays with the left
 * piece, halves are kept balanced by choosing the split point closest to the
 * middle. Lines without punctuation (or that still fit) are left untouched.
 *
 * Pure text transformation; timing redistribution is handled by the
 * split-aware reconcile (a line break only re-groups words).
 */

export interface BreakOptions {
	/** Lines longer than this (in characters) get broken. Default 46. */
	maxChars?: number
}

export interface BreakResult {
	text: string
	/** How many lines were broken (a line may yield several pieces). */
	broken: number
}

/** Punctuation that marks a natural singing pause. */
const SPLIT_CHARS = new Set([',', ';', '.', ':', '—', '–', '!'])

const NON_LYRIC_RE = /^\s*(\[[^\]]*\]|\/\/|$)/ // headers, comments, blanks

function splitPoints(line: string): number[] {
	const points: number[] = []
	for (let i = 0; i < line.length; i++) {
		if (SPLIT_CHARS.has(line[i])) {
			// Split AFTER the punctuation (it stays with the left piece).
			points.push(i + 1)
		}
	}
	return points
}

function breakOne(line: string, maxChars: number): string[] {
	if (line.length <= maxChars) return [line]

	// Prefer split points followed by a space (real pauses); fall back to any.
	const points = splitPoints(line).filter((p) => p < line.length)
	const spaced = points.filter((p) => line[p] === ' ')
	const candidates = spaced.length > 0 ? spaced : points
	if (candidates.length === 0) return [line] // nothing sensible to break at

	const middle = line.length / 2
	const best = candidates.reduce((a, b) => (Math.abs(b - middle) < Math.abs(a - middle) ? b : a))

	const left = line.slice(0, best).trim()
	const right = line.slice(best).trim()
	if (!left || !right) return [line]

	return [...breakOne(left, maxChars), ...breakOne(right, maxChars)]
}

export function breakLongLines(input: string, options: BreakOptions = {}): BreakResult {
	const maxChars = options.maxChars ?? 46
	const lines = input.split(/\r?\n/)
	let broken = 0

	const out = lines.map((line) => {
		if (line.length <= maxChars || NON_LYRIC_RE.test(line)) return line
		const pieces = breakOne(line, maxChars)
		if (pieces.length > 1) broken++
		return pieces.join('\n')
	})

	return { text: out.join('\n'), broken }
}
