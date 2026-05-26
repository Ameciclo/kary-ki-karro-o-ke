// ---------------------------------------------------------------------------
// Lyrics Lexer — produces a stream of tokens for the parser
// ---------------------------------------------------------------------------
//
// Design:
//   - Hand-rolled state machine; one pass; no backtracking.
//   - Two top-level states: LYRIC (line content) and COMMAND (inside `[...]`).
//   - A STRING substate handles `"..."` inside COMMAND.
//   - Lexer never aborts on a malformed input. It emits `error` tokens with a
//     message and resyncs:
//       - In COMMAND, an unrecognized character becomes an `error` token and
//         the lexer advances one character.
//       - An unterminated string emits an `error` token and the lexer treats
//         the rest of the string up to `\n` / `]` as having ended.
//       - An unclosed `[` (line ends before `]`) emits an `error` token and
//         the lexer drops back to LYRIC for the next line.
//   - Escape sequences (`\\`, `\[`, `\]`, `\/`) inside LYRIC text are resolved
//     into the corresponding character on the `text` token's `value` field.
//     The `range` always reflects the source span (including the backslash).

import type { Position, Range } from './ast'

export type TokenKind =
	| 'newline'
	| 'lbracket'
	| 'rbracket'
	| 'comma'
	| 'whitespace'
	| 'ident'
	| 'number'
	| 'color'
	| 'string'
	| 'text'
	| 'comment'
	| 'error'

export interface Token {
	kind: TokenKind
	/** Source range. */
	range: Range
	/**
	 * Lexed value:
	 *   - `text`: escape-resolved text run
	 *   - `comment`: comment text (without the leading `//`, leading single space stripped)
	 *   - `string`: string body with escapes resolved
	 *   - `number`: the parsed number as a string (parsed by the parser)
	 *   - `color`: the normalized color (lowercase hex / named)
	 *   - `ident`: the identifier as written
	 *   - `error`: error message
	 *   - others: the raw matched text
	 */
	value: string
}

// Hex color regex (anchored): #RGB | #RRGGBB | #RRGGBBAA
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/

function isIdentStart(ch: string): boolean {
	return /[a-zA-Z_]/.test(ch)
}

function isIdentCont(ch: string): boolean {
	return /[a-zA-Z0-9_-]/.test(ch)
}

function isDigit(ch: string): boolean {
	return ch >= '0' && ch <= '9'
}

function isHexDigit(ch: string): boolean {
	return /[0-9a-fA-F]/.test(ch)
}

// ---------------------------------------------------------------------------
// Lexer state
// ---------------------------------------------------------------------------

type State = 'lyric' | 'command'

class Lexer {
	private source: string
	private offset = 0
	private line = 1
	/** 0-based column within the current line. */
	private column = 0
	private state: State = 'lyric'
	private tokens: Token[] = []

	constructor(source: string) {
		this.source = source
	}

	tokenize(): Token[] {
		while (this.offset < this.source.length) {
			if (this.state === 'lyric') this.lexLyric()
			else this.lexCommand()
		}
		// EOF reached inside a command: signal unclosed bracket so the parser
		// can attach a diagnostic. The error token is zero-width at EOF.
		if (this.state === 'command') {
			const eof = this.pos()
			this.tokens.push({
				kind: 'error',
				range: { start: eof, end: eof },
				value: 'unclosed-bracket',
			})
			this.state = 'lyric'
		}
		return this.tokens
	}

	// -- Position helpers ----------------------------------------------------

	private pos(): Position {
		return { line: this.line, column: this.column, offset: this.offset }
	}

	private peek(n = 0): string {
		return this.source[this.offset + n] ?? ''
	}

	private advance(): string {
		const ch = this.source[this.offset++]
		if (ch === '\n') {
			this.line++
			this.column = 0
		} else {
			this.column++
		}
		return ch
	}

	private emit(kind: TokenKind, start: Position, value: string): void {
		this.tokens.push({ kind, range: { start, end: this.pos() }, value })
	}

	// -- LYRIC state ---------------------------------------------------------
	//
	// Recognized: \n, `[`, `//`, escape sequences, text runs.

	private lexLyric(): void {
		const ch = this.peek()

		if (ch === '\n') {
			const start = this.pos()
			this.advance()
			this.emit('newline', start, '\n')
			return
		}

		if (ch === '[') {
			const start = this.pos()
			this.advance()
			this.emit('lbracket', start, '[')
			this.state = 'command'
			return
		}

		if (ch === '/' && this.peek(1) === '/') {
			this.lexComment()
			return
		}

		this.lexTextRun()
	}

	private lexComment(): void {
		const start = this.pos()
		this.advance() // first /
		this.advance() // second /
		// Strip a single leading space, mirroring the previous parser behavior.
		if (this.peek() === ' ') this.advance()
		const textStartOffset = this.offset
		while (this.offset < this.source.length && this.peek() !== '\n') {
			this.advance()
		}
		const text = this.source.slice(textStartOffset, this.offset)
		this.emit('comment', start, text)
	}

	private lexTextRun(): void {
		const start = this.pos()
		let value = ''
		while (this.offset < this.source.length) {
			const ch = this.peek()
			if (ch === '\n') break
			if (ch === '[') break
			if (ch === '/' && this.peek(1) === '/') break
			if (ch === '\\') {
				const next = this.peek(1)
				if (next === '\\' || next === '[' || next === ']' || next === '/') {
					value += next
					this.advance() // backslash
					this.advance() // escaped char
					continue
				}
			}
			value += ch
			this.advance()
		}
		// If we advanced past at least one char, emit a text token. Otherwise
		// the dispatcher will handle the next character on the next loop.
		if (this.offset !== start.offset) {
			this.emit('text', start, value)
		}
	}

	// -- COMMAND state -------------------------------------------------------

	private lexCommand(): void {
		const ch = this.peek()

		if (ch === '\n') {
			// Unclosed bracket: emit a synthetic error covering the newline
			// position and exit the COMMAND state so subsequent lines parse.
			const start = this.pos()
			this.emit('error', start, 'unclosed-bracket')
			this.state = 'lyric'
			return
		}

		if (ch === ']') {
			const start = this.pos()
			this.advance()
			this.emit('rbracket', start, ']')
			this.state = 'lyric'
			return
		}

		if (ch === ',') {
			const start = this.pos()
			this.advance()
			this.emit('comma', start, ',')
			return
		}

		if (ch === ' ' || ch === '\t') {
			const start = this.pos()
			while (this.peek() === ' ' || this.peek() === '\t') this.advance()
			this.emit('whitespace', start, this.source.slice(start.offset, this.offset))
			return
		}

		if (ch === '"') {
			this.lexString()
			return
		}

		if (ch === '#') {
			this.lexHashToken()
			return
		}

		if (isDigit(ch) || (ch === '-' && isDigit(this.peek(1)))) {
			this.lexNumber()
			return
		}

		if (isIdentStart(ch)) {
			this.lexIdent()
			return
		}

		// Unrecognized — single-char error, advance to avoid infinite loop.
		const start = this.pos()
		this.advance()
		this.emit('error', start, `unexpected-character: ${JSON.stringify(ch)}`)
	}

	private lexString(): void {
		const start = this.pos()
		this.advance() // opening "
		let value = ''
		let closed = false
		while (this.offset < this.source.length) {
			const ch = this.peek()
			// Strings cannot span newlines; if we hit one, treat it as unterminated and emit an error.
			if (ch === '\n') break
			if (ch === '\\' && this.offset + 1 < this.source.length) {
				const next = this.peek(1)
				if (next === '"' || next === '\\') {
					value += next
					this.advance()
					this.advance()
					continue
				}
			}
			if (ch === '"') {
				this.advance()
				closed = true
				break
			}
			value += ch
			this.advance()
		}
		if (!closed) {
			this.emit('error', start, 'unterminated-string')
			return
		}
		this.emit('string', start, value)
	}

	private lexHashToken(): void {
		const start = this.pos()
		this.advance() // #
		const hexStart = this.offset
		while (this.offset < this.source.length && isHexDigit(this.peek())) {
			this.advance()
		}
		const raw = '#' + this.source.slice(hexStart, this.offset)
		if (HEX_COLOR_RE.test(raw)) {
			this.emit('color', start, raw.toLowerCase())
		} else {
			// Not a valid hex color — consume any trailing identifier characters
			// so the whole malformed token is one unit, then emit an error.
			while (this.offset < this.source.length && isIdentCont(this.peek())) {
				this.advance()
			}
			const text = this.source.slice(start.offset, this.offset)
			this.emit('error', start, `invalid-color: ${text}`)
		}
	}

	private lexNumber(): void {
		const start = this.pos()
		if (this.peek() === '-') this.advance()
		while (isDigit(this.peek())) this.advance()
		if (this.peek() === '.' && isDigit(this.peek(1))) {
			this.advance()
			while (isDigit(this.peek())) this.advance()
		}
		// If the token is followed by ident chars (e.g. `42px`), it's not a
		// pure number — fall back to ident and gobble the rest.
		if (isIdentStart(this.peek())) {
			while (isIdentCont(this.peek())) this.advance()
			this.emit('ident', start, this.source.slice(start.offset, this.offset))
			return
		}
		this.emit('number', start, this.source.slice(start.offset, this.offset))
	}

	private lexIdent(): void {
		const start = this.pos()
		while (isIdentCont(this.peek())) this.advance()
		const text = this.source.slice(start.offset, this.offset)
		this.emit('ident', start, text)
	}
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

export function tokenize(source: string): Token[] {
	return new Lexer(source).tokenize()
}
