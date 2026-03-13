// ---------------------------------------------------------------------------
// Lyrics Parser — tokenizes raw lyrics text into an AST
// ---------------------------------------------------------------------------
//
// Design goals:
//   - Robust error recovery: parse as much as possible, accumulate errors.
//   - Position tracking for every node so diagnostics can highlight ranges.
//   - Extensible: the grammar is line-oriented, so adding new constructs is
//     straightforward.
//
// Escape sequences (usable in lyric text):
//   \\  → literal backslash
//   \[  → literal [
//   \]  → literal ]
//   \/  → literal /
//
// Line grammar:
//   BLANK          → /^\s*$/
//   COMMENT        → /^\s*\/\/\s?(.*)/
//   BRACKET_LINE   → /^\s*\[(.+)\]\s*$/   → further classified as section or command
//   LYRIC          → everything else (may contain inline escapes)

import type {
	BlankLineNode,
	ColorArg,
	CommandArg,
	CommandNode,
	CommentNode,
	IdentArg,
	LyricLineNode,
	LyricsDocument,
	LyricsNode,
	NumberArg,
	ParseError,
	Position,
	Range,
	SectionNode,
	StringArg,
} from './ast'
import { lookupCommand } from './commands'

// -- CSS named colors (lowercase set for validation) ------------------------

const CSS_NAMED_COLORS = new Set([
	'aliceblue',
	'antiquewhite',
	'aqua',
	'aquamarine',
	'azure',
	'beige',
	'bisque',
	'black',
	'blanchedalmond',
	'blue',
	'blueviolet',
	'brown',
	'burlywood',
	'cadetblue',
	'chartreuse',
	'chocolate',
	'coral',
	'cornflowerblue',
	'cornsilk',
	'crimson',
	'cyan',
	'darkblue',
	'darkcyan',
	'darkgoldenrod',
	'darkgray',
	'darkgreen',
	'darkgrey',
	'darkkhaki',
	'darkmagenta',
	'darkolivegreen',
	'darkorange',
	'darkorchid',
	'darkred',
	'darksalmon',
	'darkseagreen',
	'darkslateblue',
	'darkslategray',
	'darkslategrey',
	'darkturquoise',
	'darkviolet',
	'deeppink',
	'deepskyblue',
	'dimgray',
	'dimgrey',
	'dodgerblue',
	'firebrick',
	'floralwhite',
	'forestgreen',
	'fuchsia',
	'gainsboro',
	'ghostwhite',
	'gold',
	'goldenrod',
	'gray',
	'green',
	'greenyellow',
	'grey',
	'honeydew',
	'hotpink',
	'indianred',
	'indigo',
	'ivory',
	'khaki',
	'lavender',
	'lavenderblush',
	'lawngreen',
	'lemonchiffon',
	'lightblue',
	'lightcoral',
	'lightcyan',
	'lightgoldenrodyellow',
	'lightgray',
	'lightgreen',
	'lightgrey',
	'lightpink',
	'lightsalmon',
	'lightseagreen',
	'lightskyblue',
	'lightslategray',
	'lightslategrey',
	'lightsteelblue',
	'lightyellow',
	'lime',
	'limegreen',
	'linen',
	'magenta',
	'maroon',
	'mediumaquamarine',
	'mediumblue',
	'mediumorchid',
	'mediumpurple',
	'mediumseagreen',
	'mediumslateblue',
	'mediumspringgreen',
	'mediumturquoise',
	'mediumvioletred',
	'midnightblue',
	'mintcream',
	'mistyrose',
	'moccasin',
	'navajowhite',
	'navy',
	'oldlace',
	'olive',
	'olivedrab',
	'orange',
	'orangered',
	'orchid',
	'palegoldenrod',
	'palegreen',
	'paleturquoise',
	'palevioletred',
	'papayawhip',
	'peachpuff',
	'peru',
	'pink',
	'plum',
	'powderblue',
	'purple',
	'rebeccapurple',
	'red',
	'rosybrown',
	'royalblue',
	'saddlebrown',
	'salmon',
	'sandybrown',
	'seagreen',
	'seashell',
	'sienna',
	'silver',
	'skyblue',
	'slateblue',
	'slategray',
	'slategrey',
	'snow',
	'springgreen',
	'steelblue',
	'tan',
	'teal',
	'thistle',
	'tomato',
	'turquoise',
	'violet',
	'wheat',
	'white',
	'whitesmoke',
	'yellow',
	'yellowgreen',
])

export function isNamedColor(name: string): boolean {
	return CSS_NAMED_COLORS.has(name.toLowerCase())
}

// -- Hex color regex --------------------------------------------------------

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/

export function isHexColor(value: string): boolean {
	return HEX_COLOR_RE.test(value)
}

export function isColor(value: string): boolean {
	return isHexColor(value) || isNamedColor(value)
}

// -- Position helpers -------------------------------------------------------

function pos(line: number, column: number, offset: number): Position {
	return { line, column, offset }
}

function range(start: Position, end: Position): Range {
	return { start, end }
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

export function parseLyrics(source: string): LyricsDocument {
	const nodes: LyricsNode[] = []
	const errors: ParseError[] = []

	// Split into lines, preserving line endings for offset tracking.
	const rawLines = source.split(/\n/)
	let offset = 0

	for (let i = 0; i < rawLines.length; i++) {
		const lineText = rawLines[i]
		const lineNum = i + 1 // 1-based
		const lineStart = offset
		const lineEnd = offset + lineText.length

		// Advance offset past this line and the newline character.
		offset = lineEnd + 1 // +1 for the \n separator

		const commentStartCol = findCommentStart(lineText)
		const codeText =
			commentStartCol >= 0 ? lineText.slice(0, commentStartCol).replace(/\s+$/, '') : lineText
		const codeEndPos = pos(lineNum, codeText.length, lineStart + codeText.length)
		const codeRange = range(pos(lineNum, 0, lineStart), codeEndPos)

		// -- Blank line --
		if (/^\s*$/.test(codeText)) {
			if (commentStartCol >= 0) {
				const commentText = lineText.slice(commentStartCol + 2).replace(/^\s?/, '')
				nodes.push({
					type: 'comment',
					text: commentText,
					range: range(
						pos(lineNum, commentStartCol, lineStart + commentStartCol),
						pos(lineNum, lineText.length, lineEnd),
					),
				} satisfies CommentNode)
			} else {
				nodes.push({
					type: 'blank',
					range: range(pos(lineNum, 0, lineStart), pos(lineNum, lineText.length, lineEnd)),
				} satisfies BlankLineNode)
			}
			continue
		}

		// -- Bracket line (command / section) --
		const bracketMatch = codeText.match(/^(\s*)\[(.+)\]\s*$/)
		if (bracketMatch) {
			const leadingLen = bracketMatch[1].length
			const innerText = bracketMatch[2]
			const bracketOpenCol = leadingLen
			const innerCol = bracketOpenCol + 1

			// Determine if this is a section header: first non-space char is uppercase letter.
			const firstContentChar = innerText.trimStart()[0]
			const isSection =
				firstContentChar !== undefined &&
				firstContentChar === firstContentChar.toUpperCase() &&
				/[A-Z]/.test(firstContentChar) &&
				// Section headers have no commas or spaces that look like arguments
				!innerText.includes(',')

			if (isSection) {
				const nameRange = range(
					pos(lineNum, innerCol, lineStart + innerCol),
					pos(lineNum, innerCol + innerText.length, lineStart + innerCol + innerText.length),
				)
				nodes.push({
					type: 'section',
					name: innerText.trim(),
					range: range(pos(lineNum, bracketOpenCol, lineStart + bracketOpenCol), codeEndPos),
					nameRange,
				} satisfies SectionNode)
			} else {
				// Parse as command
				const cmdNode = parseCommand(
					innerText,
					lineNum,
					lineStart,
					innerCol,
					bracketOpenCol,
					codeEndPos,
					errors,
				)
				if (cmdNode) {
					nodes.push(cmdNode)
				}
			}
			continue
		}

		// Bracket line that's not properly closed
		const partialBracket = codeText.match(/^(\s*)\[(.*)$/)
		if (partialBracket) {
			errors.push({
				message: 'Unclosed bracket — expected closing `]`.',
				range: codeRange,
				severity: 'error',
			})
			// Recover: treat as a lyric line
			nodes.push({
				type: 'lyric',
				text: resolveEscapes(codeText),
				range: codeRange,
			} satisfies LyricLineNode)
			continue
		}

		// -- Lyric line --
		nodes.push({
			type: 'lyric',
			text: resolveEscapes(codeText),
			range: codeRange,
		} satisfies LyricLineNode)
	}

	return { nodes, errors }
}

// ---------------------------------------------------------------------------
// Command argument parsing
// ---------------------------------------------------------------------------

/**
 * Parse the content inside brackets as a command.
 * Format: `commandName ARG1, ARG2, ...`
 * The command name is the first whitespace-delimited token (lowercased).
 * Arguments are comma-separated after the name.
 */
function parseCommand(
	inner: string,
	lineNum: number,
	lineStart: number,
	innerCol: number,
	bracketOpenCol: number,
	lineEndPos: Position,
	errors: ParseError[],
): CommandNode | null {
	// Split command name from argument text.
	const nameMatch = inner.match(/^(\s*)(\S+)(.*)$/)
	if (!nameMatch) {
		errors.push({
			message: 'Empty command.',
			range: range(pos(lineNum, bracketOpenCol, lineStart + bracketOpenCol), lineEndPos),
			severity: 'error',
		})
		return null
	}

	const leadingSpaces = nameMatch[1].length
	const rawName = nameMatch[2].toLowerCase()
	const def = lookupCommand(rawName)
	const cmdName = def ? def.name : rawName
	const cmdNameStart = innerCol + leadingSpaces
	const cmdNameEnd = cmdNameStart + nameMatch[2].length
	const nameRange = range(
		pos(lineNum, cmdNameStart, lineStart + cmdNameStart),
		pos(lineNum, cmdNameEnd, lineStart + cmdNameEnd),
	)

	const argText = nameMatch[3] // everything after command name
	const argStartCol = cmdNameEnd

	const args = parseArgList(argText, lineNum, lineStart, argStartCol, errors)

	return {
		type: 'command',
		name: cmdName,
		range: range(pos(lineNum, bracketOpenCol, lineStart + bracketOpenCol), lineEndPos),
		nameRange,
		args,
	}
}

/**
 * Parse a comma-separated argument list.
 *
 * Supported value types:
 *   - Number: integer or float (e.g. 42, 3.14)
 *   - Color: #hex or CSS named color
 *   - String: "quoted" (with \" and \\ escapes)
 *   - Ident: unquoted identifier (e.g. `none`, a singer name, etc.)
 */
function parseArgList(
	text: string,
	lineNum: number,
	lineStart: number,
	baseCol: number,
	errors: ParseError[],
): CommandArg[] {
	const args: CommandArg[] = []
	if (text.trim().length === 0) return args

	// Split on commas, tracking positions.
	let cursor = 0

	// Skip optional leading whitespace
	while (cursor < text.length && text[cursor] === ' ') cursor++

	while (cursor < text.length) {
		// Skip whitespace
		while (cursor < text.length && text[cursor] === ' ') cursor++
		if (cursor >= text.length) break

		const argStartCol = baseCol + cursor
		const char = text[cursor]

		if (char === ',') {
			// Skip comma separator
			cursor++
			continue
		}

		// -- Quoted string --
		if (char === '"') {
			const strStart = cursor
			cursor++ // skip opening quote
			let value = ''
			let closed = false
			while (cursor < text.length) {
				if (text[cursor] === '\\' && cursor + 1 < text.length) {
					const next = text[cursor + 1]
					if (next === '"' || next === '\\') {
						value += next
						cursor += 2
						continue
					}
				}
				if (text[cursor] === '"') {
					closed = true
					cursor++ // skip closing quote
					break
				}
				value += text[cursor]
				cursor++
			}
			if (!closed) {
				errors.push({
					message: 'Unterminated string argument.',
					range: range(
						pos(lineNum, argStartCol, lineStart + argStartCol),
						pos(lineNum, baseCol + cursor, lineStart + baseCol + cursor),
					),
					severity: 'error',
				})
			}
			args.push({
				kind: 'string',
				value,
				range: range(
					pos(lineNum, argStartCol, lineStart + argStartCol),
					pos(lineNum, baseCol + cursor, lineStart + baseCol + cursor),
				),
			} satisfies StringArg)
			continue
		}

		// -- Unquoted token (number, color, or ident) --
		const tokenStart = cursor
		while (cursor < text.length && text[cursor] !== ',' && text[cursor] !== ' ') {
			cursor++
		}
		const token = text.slice(tokenStart, cursor).trim()
		if (token.length === 0) continue

		const tokenRange = range(
			pos(lineNum, argStartCol, lineStart + argStartCol),
			pos(lineNum, argStartCol + token.length, lineStart + argStartCol + token.length),
		)

		// Try number
		const num = Number(token)
		if (!Number.isNaN(num) && token !== '') {
			args.push({ kind: 'number', value: num, range: tokenRange } satisfies NumberArg)
			continue
		}

		// Try color (#hex or named)
		if (isColor(token)) {
			args.push({ kind: 'color', value: token.toLowerCase(), range: tokenRange } satisfies ColorArg)
			continue
		}

		// Fall through to ident
		args.push({ kind: 'ident', value: token, range: tokenRange } satisfies IdentArg)
	}

	return args
}

// ---------------------------------------------------------------------------
// Escape sequence handling
// ---------------------------------------------------------------------------

/** Resolve escape sequences in lyric text: \\ \[ \] \/ */
function resolveEscapes(text: string): string {
	let result = ''
	for (let i = 0; i < text.length; i++) {
		if (text[i] === '\\' && i + 1 < text.length) {
			const next = text[i + 1]
			if (next === '\\' || next === '[' || next === ']' || next === '/') {
				result += next
				i++ // skip next char
				continue
			}
		}
		result += text[i]
	}
	return result
}

function findCommentStart(text: string): number {
	let inString = false

	for (let i = 0; i < text.length - 1; i++) {
		const char = text[i]

		if (char === '\\') {
			i++
			continue
		}

		if (char === '"') {
			inString = !inString
			continue
		}

		if (!inString && char === '/' && text[i + 1] === '/') {
			return i
		}
	}

	return -1
}
