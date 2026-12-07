/**
 * Lightweight Portuguese-oriented syllable estimator (text diagnostic only).
 *
 * This is NOT phonetic/acoustic timing and NOT a lyric-to-audio alignment.
 * It gives a rough syllable count to help compare original vs parody lines.
 * Users can treat it as an estimate.
 */

const VOWELS = 'aeiouáéíóúâêôãõàü'
const VOWELS_RE = /[aeiouáéíóúâêôãõàü]/i
const STRONG = new Set(['a', 'e', 'o', 'á', 'é', 'í', 'ó', 'ú', 'â', 'ê', 'ô', 'à'])
const WEAK = new Set(['i', 'u', 'ã', 'õ', 'ü'])

function isVowel(ch: string): boolean {
	return VOWELS_RE.test(ch)
}

function baseVowel(ch: string): string {
	const m: Record<string, string> = {
		á: 'a', à: 'a', â: 'a', ã: 'a',
		é: 'e', ê: 'e',
		í: 'i',
		ó: 'o', ô: 'o', õ: 'o',
		ú: 'u', ü: 'u',
	}
	const l = ch.toLowerCase()
	return m[l] ?? l
}

function isStrong(ch: string): boolean {
	return STRONG.has(ch.toLowerCase())
}

function isWeak(ch: string): boolean {
	return WEAK.has(ch.toLowerCase())
}

/** Estimate syllables for a single word (pt-BR heuristic). */
export function countWordSyllables(word: string): number {
	const letters = [...word.toLowerCase()].filter((c) => /[a-záéíóúâêôãõàü]/i.test(c))
	if (letters.length === 0) return 0

	// Find vowel groups.
	const groups: { start: number; end: number; chars: string[] }[] = []
	let i = 0
	while (i < letters.length) {
		if (!isVowel(letters[i])) {
			i++
			continue
		}
		const start = i
		const chars: string[] = []
		while (i < letters.length && isVowel(letters[i])) {
			chars.push(letters[i])
			i++
		}
		groups.push({ start, end: i, chars })
	}

	if (groups.length === 0) return 0
	let count = groups.length

	// Adjust vowel groups: hiatus/diphthong/triphthong heuristics.
	for (const g of groups) {
		const chars = g.chars
		if (chars.length === 2) {
			const [a, b] = chars
			const aStrong = isStrong(a)
			const bStrong = isStrong(b)
			const aWeak = isWeak(a)
			const bWeak = isWeak(b)
			// Two strong vowels usually form hiatus (sa-ú-de, po-e-ma) except common pairs treated as diphthong in some forms.
			if (aStrong && bStrong) {
				// accented strong vowels often indicate hiatus; keep as 2 syllables by adding 1.
				count += 1
			}
			// 'i'/'u' with accent are strong/hiatus: "sa-í-da", "ba-ú"
			if ((a.toLowerCase() === 'í' || a.toLowerCase() === 'ú') && (bWeak || bStrong)) {
				// already counted by strong+strong or handled; avoid double.
			}
			if ((b.toLowerCase() === 'í' || b.toLowerCase() === 'ú') && (aWeak || aStrong)) {
				// ensure hiatus
				if (!(aStrong && bStrong)) count += 1
			}
			// weak+weak like "uiu" split? rare; keep as one.
			void aWeak
			void bWeak
		} else if (chars.length === 3) {
			// triphthong usually 1 syllable (uai, uei, iau). If middle is strong and has accent edge cases, split.
			const [a, , c] = chars
			// "iaí" etc - accented weak at end creates hiatus
			if (c.toLowerCase() === 'í' || c.toLowerCase() === 'ú') count += 1
			if (a.toLowerCase() === 'í' || a.toLowerCase() === 'ú') count += 1
		}
		// single vowel group = one syllable.
	}

	// Handle common silent-ish endings / consonant clusters? (rough)
	// 'guia'/'que'/'qui'/'gue'/'gui' - 'u' not pronounced: subtract if counted as separate.
	const lw = word.toLowerCase()
	// qu/gu before e/i: the 'u' is not a vowel sound (usually)
	const quGu = lw.match(/[qg]u[eiéíê]/g)
	if (quGu) {
		// our vowel-group logic may have merged u+e/i as diphthong (1) which is right; sometimes it may overcount. Best-effort no-op.
	}

	// "ões", "ães", "ãos" etc are one syllable nucleus in pt-BR words usually (plural forms) - counted as 1 group already.
	// Minimum 1
	return Math.max(1, count)
}

/** Estimate syllables for a text line. */
export function countLineSyllables(text: string): number {
	// Ignore lyrics commands/markers in [...] at line start? caller should pass plain text.
	const cleaned = text
		.replace(/\[[^\]]*\]/g, ' ')
		.replace(/\/\/.*$/, ' ')
		.trim()
	if (!cleaned) return 0
	const words = cleaned.split(/\s+/).filter(Boolean)
	let total = 0
	for (const w of words) total += countWordSyllables(w)
	return total
}

export interface SyllableLineDiagnostic {
	lineNumber: number
	text: string
	original: number
	parody: number
	delta: number
}

export function diffSyllables(originalLines: string[], parodyLines: string[]): SyllableLineDiagnostic[] {
	const n = Math.max(originalLines.length, parodyLines.length)
	const out: SyllableLineDiagnostic[] = []
	for (let i = 0; i < n; i++) {
		const oText = originalLines[i] ?? ''
		const pText = parodyLines[i] ?? ''
		const o = countLineSyllables(oText)
		const p = countLineSyllables(pText)
		out.push({ lineNumber: i + 1, text: pText || oText, original: o, parody: p, delta: p - o })
	}
	return out
}
