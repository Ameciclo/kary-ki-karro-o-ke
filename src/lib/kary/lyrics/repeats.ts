/**
 * Expand abbreviated chorus repeats into full lines, one occurrence per line,
 * so each repetition gets its own timing slot.
 *
 * Supported conventions (case-insensitive, N = 2..9):
 *   - Section header:  `[Refrão 2x]` → the block that follows (up to a blank
 *     line, another `[...]` line or the end) is written out N times, each copy
 *     under a plain `[Refrão]` header. N counts TOTAL occurrences.
 *   - Line suffix:      `linha (2x)` → the line is written out N times.
 *
 * `Nx` on a line that is already plain text is left alone; unknown patterns
 * pass through untouched.
 */

export interface ExpandRepeatsResult {
	text: string
	/** Number of `[... Nx]` headers expanded. */
	headers: number
	/** Number of `(Nx)` line suffixes expanded. */
	lines: number
}

const HEADER_RE = /^\[(.+?)\s*([2-9])\s*x\]$/i
const LINE_SUFFIX_RE = /\(([2-9])\s*x\)\s*$/i

function isBlockTerminator(line: string): boolean {
	const trimmed = line.trim()
	return trimmed === '' || trimmed.startsWith('[')
}

export function expandRepeats(input: string): ExpandRepeatsResult {
	const source = input.split(/\r?\n/)
	const out: string[] = []
	let headers = 0
	let lines = 0

	for (let i = 0; i < source.length; i++) {
		const raw = source[i]
		const trimmed = raw.trim()

		const headerMatch = trimmed.match(HEADER_RE)
		if (headerMatch && raw.trim() === trimmed) {
			const name = headerMatch[1].trim()
			const count = Number(headerMatch[2])

			// Collect the block that follows.
			const block: string[] = []
			let j = i + 1
			while (j < source.length && !isBlockTerminator(source[j])) {
				block.push(source[j])
				j++
			}

			if (block.length === 0) {
				// Nothing to repeat — emit the plain header N times.
				for (let c = 0; c < count; c++) out.push(`[${name}]`)
			} else {
				for (let c = 0; c < count; c++) {
					out.push(`[${name}]`)
					out.push(...block)
				}
			}
			headers++
			i = j - 1
			continue
		}

		const suffixMatch = trimmed.match(LINE_SUFFIX_RE)
		if (suffixMatch && trimmed !== '') {
			const count = Number(suffixMatch[1])
			const body = trimmed.slice(0, trimmed.length - suffixMatch[0].length).trimEnd()
			for (let c = 0; c < count; c++) out.push(body)
			lines++
			continue
		}

		out.push(raw)
	}

	return { text: out.join('\n'), headers, lines }
}
