import { describe, expect, it } from 'vitest'
import { tokenize, type Token } from './lexer'

function kinds(tokens: Token[]): string[] {
	return tokens.map((t) => t.kind)
}

function find(tokens: Token[], kind: Token['kind']): Token | undefined {
	return tokens.find((t) => t.kind === kind)
}

describe('lexer', () => {
	it('produces no tokens for empty input', () => {
		expect(tokenize('')).toEqual([])
	})

	it('tokenizes a plain text line as a single text token', () => {
		const toks = tokenize('Hello world')
		expect(kinds(toks)).toEqual(['text'])
		expect(toks[0].value).toBe('Hello world')
	})

	it('emits a newline token between lines', () => {
		const toks = tokenize('a\nb')
		expect(kinds(toks)).toEqual(['text', 'newline', 'text'])
	})

	it('resolves escape sequences in text runs', () => {
		const toks = tokenize('hello \\[ \\] \\/ \\\\')
		expect(kinds(toks)).toEqual(['text'])
		expect(toks[0].value).toBe('hello [ ] / \\')
	})

	it('tokenizes a comment with leading-space stripping', () => {
		const toks = tokenize('// a comment\n//no space')
		const comments = toks.filter((t) => t.kind === 'comment')
		expect(comments.map((c) => c.value)).toEqual(['a comment', 'no space'])
	})

	it('tokenizes a bracketed command', () => {
		const toks = tokenize('[singer Alice, blue]')
		expect(kinds(toks)).toEqual([
			'lbracket',
			'ident',
			'whitespace',
			'ident',
			'comma',
			'whitespace',
			'ident',
			'rbracket',
		])
		expect(toks[1].value).toBe('singer')
		expect(toks[3].value).toBe('Alice')
		expect(toks[6].value).toBe('blue')
	})

	it('lexes hex colors as color tokens', () => {
		const toks = tokenize('[color #fff]')
		const color = find(toks, 'color')
		expect(color?.value).toBe('#fff')
	})

	it('lexes #RRGGBBAA hex colors', () => {
		const toks = tokenize('[color #ff0000aa]')
		const color = find(toks, 'color')
		expect(color?.value).toBe('#ff0000aa')
	})

	it('flags invalid hex literals as errors', () => {
		const toks = tokenize('[color #xyz]')
		const err = find(toks, 'error')
		expect(err?.value).toContain('invalid-color')
	})

	it('lexes named colors as idents (parser promotes them)', () => {
		const toks = tokenize('[color red]')
		const idents = toks.filter((t) => t.kind === 'ident')
		expect(idents.map((t) => t.value)).toEqual(['color', 'red'])
	})

	it('lexes numeric arguments', () => {
		const toks = tokenize('[singer Alice, 42]')
		const nums = toks.filter((t) => t.kind === 'number')
		expect(nums.map((n) => n.value)).toEqual(['42'])
	})

	it('lexes quoted strings with escapes', () => {
		const toks = tokenize('[singer "Alice \\"the great\\""]')
		const str = find(toks, 'string')
		expect(str?.value).toBe('Alice "the great"')
	})

	it('emits an error token for unterminated strings', () => {
		const toks = tokenize('[singer "Alice]')
		expect(find(toks, 'error')?.value).toBe('unterminated-string')
	})

	it('emits an error token for unclosed brackets at EOL', () => {
		const toks = tokenize('[singer Alice\nnext')
		const err = find(toks, 'error')
		expect(err?.value).toBe('unclosed-bracket')
		// Lexer should recover and continue with the next line.
		const newlineIdx = toks.findIndex((t) => t.kind === 'newline')
		expect(newlineIdx).toBeGreaterThan(-1)
		expect(toks[toks.length - 1].kind).toBe('text')
	})

	it('emits an error token for unclosed brackets at EOF', () => {
		const toks = tokenize('[singer Alice')
		expect(find(toks, 'error')?.value).toBe('unclosed-bracket')
	})

	it('preserves token ranges across multiple lines', () => {
		const toks = tokenize('abc\ndef')
		const [a, _nl, d] = toks
		expect(a.range.start).toMatchObject({ line: 1, column: 0, offset: 0 })
		expect(a.range.end).toMatchObject({ line: 1, column: 3, offset: 3 })
		expect(d.range.start).toMatchObject({ line: 2, column: 0, offset: 4 })
		expect(d.range.end).toMatchObject({ line: 2, column: 3, offset: 7 })
	})

	it('lexes inline brackets and comments inside lyric text', () => {
		const toks = tokenize('Hello [color red] world // note')
		const seq = kinds(toks)
		expect(seq.slice(0, 3)).toEqual(['text', 'lbracket', 'ident'])
		expect(seq).toContain('rbracket')
		expect(seq).toContain('comment')
	})

	it('lexes trailing comment after a command', () => {
		const toks = tokenize('[singer Alice] // hi')
		expect(find(toks, 'rbracket')).toBeDefined()
		expect(find(toks, 'comment')?.value).toBe('hi')
	})

	it('flags an unexpected character inside a command', () => {
		const toks = tokenize('[singer @]')
		const err = find(toks, 'error')
		expect(err?.value).toContain('unexpected-character')
	})
})
