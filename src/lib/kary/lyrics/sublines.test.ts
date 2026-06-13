import { describe, expect, it } from 'vitest'
import { parseLyrics } from './parser'
import { validateDocument } from './commands'
import type { LyricLineNode, SublineNode } from './ast'

function lyricLines(source: string): LyricLineNode[] {
	return parseLyrics(source).nodes.filter((n): n is LyricLineNode => n.type === 'lyric')
}

function firstLyric(source: string): LyricLineNode {
	const ls = lyricLines(source)
	expect(ls.length).toBeGreaterThan(0)
	return ls[0]
}

describe('sublines — basic parsing', () => {
	it('parses default (bare) ruby under a primary line', () => {
		const src = '我 爱 你\n  wǒ ài nǐ'
		const line = firstLyric(src)
		expect(line.sublines).toHaveLength(1)
		const sub = line.sublines[0]
		expect(sub.kind).toBe('ruby')
		expect(sub.tokens).toEqual(['wǒ', 'ài', 'nǐ'])
		expect(sub.text).toBe('wǒ ài nǐ')
		expect(sub.indent).toBe(2)
	})

	it('parses explicit [ruby] marker', () => {
		const src = 'hello world\n  [ruby] xx yy'
		const line = firstLyric(src)
		expect(line.sublines).toHaveLength(1)
		expect(line.sublines[0].kind).toBe('ruby')
		expect(line.sublines[0].tokens).toEqual(['xx', 'yy'])
	})

	it('parses [tr en] translation marker with lang tag', () => {
		const src = '愛してる\n  [tr en] I love you'
		const line = firstLyric(src)
		expect(line.sublines).toHaveLength(1)
		const sub = line.sublines[0]
		expect(sub.kind).toBe('tr')
		expect(sub.langTag).toBe('en')
		expect(sub.text).toBe('I love you')
		expect(sub.tokens).toEqual([])
	})

	it('parses bare [tr] (no lang tag)', () => {
		const src = '愛してる\n  [tr] I love you'
		const line = firstLyric(src)
		expect(line.sublines[0].kind).toBe('tr')
		expect(line.sublines[0].langTag).toBeUndefined()
	})

	it('accepts both ruby + tr on the same primary', () => {
		const src = '我 爱 你\n  wǒ ài nǐ\n  [tr en] I love you'
		const line = firstLyric(src)
		expect(line.sublines).toHaveLength(2)
		expect(line.sublines[0].kind).toBe('ruby')
		expect(line.sublines[1].kind).toBe('tr')
	})

	it('accepts `_` as an empty ruby slot', () => {
		const src = 'a b c\n  x _ z'
		const line = firstLyric(src)
		expect(line.sublines[0].tokens).toEqual(['x', '_', 'z'])
	})

	it('rejects mismatch (ruby shorter than primary)', () => {
		const src = '我 爱 你 ！\n  wǒ ài nǐ'
		const doc = parseLyrics(src)
		expect(doc.errors).toHaveLength(1)
		expect(doc.errors[0].message).toMatch(/^Ruby has 3 tokens but primary line has 4\./)
	})
})

describe('sublines — diagnostics', () => {
	it('rejects ruby longer than primary', () => {
		const src = 'a b\n  x y z'
		const doc = parseLyrics(src)
		expect(doc.errors.some((e) => e.message.toLowerCase().includes('ruby'))).toBe(true)
	})

	it('rejects two ruby sublines on one primary', () => {
		const src = 'a b\n  x y\n  p q'
		const doc = parseLyrics(src)
		expect(doc.errors.some((e) => e.message.toLowerCase().includes('only one ruby'))).toBe(true)
	})

	it('rejects two tr sublines on one primary', () => {
		const src = '愛\n  [tr en] love\n  [tr es] amor'
		const doc = parseLyrics(src)
		expect(doc.errors.some((e) => e.message.toLowerCase().includes('only one translation'))).toBe(
			true,
		)
	})

	it('rejects orphan subline (no preceding primary)', () => {
		const src = '  ruby ish text'
		const doc = parseLyrics(src)
		expect(doc.errors.some((e) => e.message.toLowerCase().includes('no preceding'))).toBe(true)
	})

	it('rejects subline whose chain was broken by a blank line', () => {
		const src = 'hello world\n\n  orphan ruby'
		const doc = parseLyrics(src)
		expect(doc.errors.some((e) => e.message.toLowerCase().includes('no preceding'))).toBe(true)
	})

	it('rejects subline whose chain was broken by a standalone comment', () => {
		const src = 'hello world\n// comment\n  orphan'
		const doc = parseLyrics(src)
		expect(doc.errors.some((e) => e.message.toLowerCase().includes('no preceding'))).toBe(true)
	})

	it('warns on 1-space leading whitespace (treats as primary)', () => {
		const src = 'hello\n looks like subline'
		const doc = parseLyrics(src)
		const warn = doc.errors.find((e) => e.severity === 'warning')
		expect(warn).toBeDefined()
		expect(warn?.message.toLowerCase()).toContain('too narrow')
		// Still parsed as primary lyric — count = 2
		const lyrics = doc.nodes.filter((n) => n.type === 'lyric')
		expect(lyrics).toHaveLength(2)
	})

	it('rejects mismatched sibling indent', () => {
		const src = '愛してる\n  [tr en] love\n    [ruby] xx'
		const doc = parseLyrics(src)
		expect(doc.errors.some((e) => e.message.toLowerCase().includes('indent'))).toBe(true)
	})

	it('rejects inline commands inside subline body', () => {
		const src = 'hello world\n  [ruby] xx [color red] yy'
		const doc = parseLyrics(src)
		expect(
			doc.errors.some((e) => e.message.toLowerCase().includes('inline commands are not allowed')),
		).toBe(true)
	})
})

describe('sublines — interaction with commands.validateDocument', () => {
	it('warns when [ruby] appears inline in a primary line', () => {
		const doc = parseLyrics('hello [ruby] world')
		const diags = validateDocument(doc.nodes)
		expect(diags.some((d) => d.code === 'subline-marker-inline')).toBe(true)
	})

	it('warns when [tr] is used on its own top-level line', () => {
		const doc = parseLyrics('[tr en]')
		const diags = validateDocument(doc.nodes)
		expect(diags.some((d) => d.code === 'subline-marker-standalone')).toBe(true)
	})

	it('rejects unknown whitespace mode', () => {
		const doc = parseLyrics('[whitespace banana]')
		const diags = validateDocument(doc.nodes)
		expect(diags.some((d) => d.code === 'whitespace-mode')).toBe(true)
	})
})

describe('sublines — whitespace discard wiring via layout', () => {
	it('propagates [whitespace discard] sticky state to subsequent lines', async () => {
		const { prepareLines } = await import('./layout')
		const src = '[whitespace discard]\nhello\nworld\n[whitespace keep]\nfoo'
		const doc = parseLyrics(src)
		const segs = prepareLines(doc.nodes, [], 0)
		const allLines = segs.flatMap((s) => s.groups.flatMap((g) => g.lines))
		expect(allLines).toHaveLength(3)
		expect(allLines[0].wsDiscard).toBe(true)
		expect(allLines[1].wsDiscard).toBe(true)
		expect(allLines[2].wsDiscard).toBe(false)
	})

	it('attaches sublines into DisplayLine.sublines', async () => {
		const { prepareLines } = await import('./layout')
		const src = 'a b\n  x y'
		const doc = parseLyrics(src)
		const segs = prepareLines(doc.nodes, [], 0)
		const line = segs[0].groups[0].lines[0]
		expect(line.sublines).toHaveLength(1)
		const sub: SublineNode = line.sublines[0]
		expect(sub.kind).toBe('ruby')
	})
})
