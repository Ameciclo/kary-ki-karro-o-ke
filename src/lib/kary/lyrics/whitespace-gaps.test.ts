import { describe, expect, it } from 'vitest'
import type { Style } from '../kary'
import { gapRendersSpace, isCJK, lineContentWidth, type MeasurableLine } from './measure'
import { parseLyrics, tokenizePrimary } from './parser'

// Mock canvas context: each char is 10px wide, plus the trailing letter-spacing
// gap canvas adds after the final glyph (which `trimTrailing` removes). This lets
// us assert the gap arithmetic deterministically without a real canvas.
function mockCtx() {
	const ctx = {
		font: '',
		letterSpacing: '0px',
		measureText(text: string) {
			const ls = parseFloat(this.letterSpacing) || 0
			return { width: text.length * 10 + ls } as TextMetrics
		},
	}
	return ctx
}

const style = {
	letterSpacing: 5,
	fontFamily: 'sans-serif',
	textSize: 100,
	fontWeight: 400,
	fontStyle: 'normal',
	rubySize: 0.5,
	rubyFontFamily: '',
	rubyFontWeight: 400,
	rubyFontStyle: 'normal',
} as Style

function line(text: string, gaps: MeasurableLine['gaps']): MeasurableLine {
	return { text, sublines: [], wsDiscard: true, gaps }
}

// ---------------------------------------------------------------------------
// tokenizePrimary — per-gap whitespace control for [whitespace discard]
// ---------------------------------------------------------------------------

describe('tokenizePrimary', () => {
	it('marker-free text is returned unchanged with all-auto gaps', () => {
		const r = tokenizePrimary('私 の Love Story')
		expect(r.text).toBe('私 の Love Story')
		expect(r.gaps).toEqual(['auto', 'auto', 'auto'])
		expect(r.malformed).toBe(false)
	})

	it('trims trailing whitespace like the prior behavior', () => {
		expect(tokenizePrimary('hello world   ').text).toBe('hello world')
	})

	it('single line with no tokens has no gaps', () => {
		expect(tokenizePrimary('word').gaps).toEqual([])
	})

	it('^ forces a tight gap, splitting tokens even without spaces', () => {
		const r = tokenizePrimary('愛^してる')
		expect(r.text).toBe('愛 してる')
		expect(r.gaps).toEqual(['tight'])
		expect(r.malformed).toBe(false)
	})

	it('| forces a space gap', () => {
		const r = tokenizePrimary('海|山')
		expect(r.text).toBe('海 山')
		expect(r.gaps).toEqual(['space'])
	})

	it('markers may sit between existing spaces', () => {
		const r = tokenizePrimary('愛 ^ してる')
		expect(r.text).toBe('愛 してる')
		expect(r.gaps).toEqual(['tight'])
	})

	it('mixes auto and explicit markers across a line', () => {
		const r = tokenizePrimary('a b^c|d e')
		expect(r.text).toBe('a b c d e')
		expect(r.gaps).toEqual(['auto', 'tight', 'space', 'auto'])
	})

	it('escaped markers become literal characters and do not split', () => {
		const r = tokenizePrimary('2\\^3 plus')
		expect(r.text).toBe('2^3 plus')
		expect(r.gaps).toEqual(['auto'])
		expect(r.malformed).toBe(false)
	})

	it('escaped pipe stays literal inside a token', () => {
		const r = tokenizePrimary('a\\|b c')
		expect(r.text).toBe('a|b c')
		expect(r.gaps).toEqual(['auto'])
	})

	it('flags a stray leading marker and ignores it', () => {
		const r = tokenizePrimary('^愛 してる')
		expect(r.text).toBe('愛 してる')
		expect(r.gaps).toEqual(['auto'])
		expect(r.malformed).toBe(true)
	})

	it('flags a stray trailing marker and ignores it', () => {
		const r = tokenizePrimary('愛 してる|')
		expect(r.text).toBe('愛 してる')
		expect(r.gaps).toEqual(['auto'])
		expect(r.malformed).toBe(true)
	})
})

describe('parseLyrics gaps propagation', () => {
	it('stores gaps on the lyric node and warns on stray markers', () => {
		const doc = parseLyrics('愛^してる|')
		const node = doc.nodes[0]
		expect(node.type).toBe('lyric')
		if (node.type === 'lyric') {
			expect(node.text).toBe('愛 してる')
			expect(node.gaps).toEqual(['tight'])
		}
		expect(doc.errors.some((e) => e.severity === 'warning')).toBe(true)
	})

	it('ruby token count still matches the cleaned primary tokens', () => {
		const doc = parseLyrics('愛^してる\n  [ruby] a i shi te ru')
		// 2 primary tokens (愛 / してる) vs 5 ruby tokens → mismatch error expected.
		expect(doc.errors.some((e) => /Ruby has 5 tokens/.test(e.message))).toBe(true)
	})
})

// ---------------------------------------------------------------------------
// measure.ts script helpers
// ---------------------------------------------------------------------------

describe('isCJK', () => {
	it('detects ideographs and kana', () => {
		expect(isCJK('愛')).toBe(true)
		expect(isCJK('の')).toBe(true) // hiragana
		expect(isCJK('カ')).toBe(true) // katakana
	})

	it('rejects latin and punctuation', () => {
		expect(isCJK('A')).toBe(false)
		expect(isCJK(' ')).toBe(false)
		expect(isCJK('!')).toBe(false)
	})
})

describe('gapRendersSpace', () => {
	it('auto collapses only between two CJK glyphs', () => {
		expect(gapRendersSpace('auto', '愛', 'の')).toBe(false)
		expect(gapRendersSpace('auto', 'Love', 'Story')).toBe(true)
		expect(gapRendersSpace('auto', '私', 'Love')).toBe(true)
		expect(gapRendersSpace('auto', 'Love', '私')).toBe(true)
	})

	it('tight and space override script detection', () => {
		expect(gapRendersSpace('tight', 'Love', 'Story')).toBe(false)
		expect(gapRendersSpace('space', '愛', 'の')).toBe(true)
	})

	it('uses the boundary glyphs, not the whole token', () => {
		// last char of left is CJK, first char of right is CJK → collapse
		expect(gapRendersSpace('auto', 'x愛', 'の y')).toBe(false)
	})
})

// ---------------------------------------------------------------------------
// lineContentWidth — gap arithmetic (mock canvas, 10px/char, letterSpacing 5)
// ---------------------------------------------------------------------------

describe('lineContentWidth discard-mode gaps', () => {
	it('latin auto gap renders a space (10px), not letter-spacing', () => {
		// cells 20 + 20, gap auto latin→latin → space glyph 10 → 50
		expect(lineContentWidth(mockCtx(), line('ab cd', ['auto']), style)).toBe(50)
	})

	it('CJK auto gap collapses to letter-spacing (5px)', () => {
		// cells 10 + 10, gap auto CJK→CJK → letterSpacing 5 → 25
		expect(lineContentWidth(mockCtx(), line('愛 の', ['auto']), style)).toBe(25)
	})

	it('tight override collapses a latin gap', () => {
		// cells 20 + 20, gap tight → letterSpacing 5 → 45
		expect(lineContentWidth(mockCtx(), line('ab cd', ['tight']), style)).toBe(45)
	})

	it('space override widens a CJK gap', () => {
		// cells 10 + 10, gap space → space glyph 10 → 30
		expect(lineContentWidth(mockCtx(), line('愛 の', ['space']), style)).toBe(30)
	})

	it('missing gap entry defaults to auto', () => {
		expect(lineContentWidth(mockCtx(), line('ab cd', []), style)).toBe(50)
	})
})
