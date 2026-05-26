// ---------------------------------------------------------------------------
// Lyrics Parser — token-driven, line-scoped recursive descent over the lexer.
// ---------------------------------------------------------------------------
//
// Design goals:
//   - Robust error recovery: parse as much as possible, accumulate errors.
//   - Every newline is a hard sync point so one broken line never blocks the
//     rest of the document.
//   - Position tracking for every node and segment so diagnostics can highlight
//     ranges down to the inline command.
//
// Escape sequences (usable in lyric text):
//   \\  → literal backslash
//   \[  → literal [
//   \]  → literal ]
//   \/  → literal /
//
// Line classification:
//   - A line is a LyricLineNode iff it contains at least one non-whitespace
//     character of plain text.
//   - Otherwise:
//       - exactly one bracket containing a single identifier-like content
//         (letters/digits/spaces only, no commas, no `#`, and not a registered
//         command name/alias) → SectionNode
//       - exactly one bracket otherwise (with optional trailing comment) →
//         top-level CommandNode
//       - only a comment → CommentNode
//       - multiple brackets and/or a trailing comment with no text → emit each
//         CommandNode and CommentNode as a separate top-level node
//       - blank line → BlankLineNode

import type {
	BlankLineNode,
	ColorArg,
	CommandArg,
	CommandNode,
	CommentNode,
	IdentArg,
	InlineCommentSegment,
	LyricLineNode,
	LyricSegment,
	LyricsDocument,
	LyricsNode,
	NumberArg,
	ParseError,
	Position,
	Range,
	SectionNode,
	StringArg,
	TextSegment,
} from './ast'
import { isColor } from './color'
import { lookupCommand } from './commands'
import { tokenize, type Token } from './lexer'

export { isColor, isHexColor, isNamedColor } from './color'

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

export function parseLyrics(source: string): LyricsDocument {
	const tokens = tokenize(source)
	const errors: ParseError[] = []
	const nodes: LyricsNode[] = []

	let pos = 0
	let lineStartPos: Position = { line: 1, column: 0, offset: 0 }

	while (true) {
		// Collect tokens belonging to the current line.
		const lineTokens: Token[] = []
		while (pos < tokens.length && tokens[pos].kind !== 'newline') {
			lineTokens.push(tokens[pos])
			pos++
		}

		const newlineTok = pos < tokens.length ? tokens[pos] : undefined
		const lineEndPos: Position = newlineTok
			? newlineTok.range.start
			: lineTokens.length > 0
				? lineTokens[lineTokens.length - 1].range.end
				: lineStartPos

		processLine(lineTokens, lineStartPos, lineEndPos, nodes, errors)

		if (!newlineTok) break
		// Advance past the newline; next line starts at the newline's end.
		lineStartPos = newlineTok.range.end
		pos++
	}

	return { nodes, errors }
}

// ---------------------------------------------------------------------------
// Per-line processing
// ---------------------------------------------------------------------------

interface InlineBracket {
	kind: 'bracket'
	node: CommandNode
	section: { name: string; nameRange: Range } | null
}

interface InlineText {
	kind: 'text'
	segment: TextSegment
}

interface InlineComment {
	kind: 'comment'
	segment: InlineCommentSegment
}

type RawLineItem = InlineBracket | InlineText | InlineComment

function processLine(
	lineTokens: Token[],
	lineStart: Position,
	lineEnd: Position,
	nodes: LyricsNode[],
	errors: ParseError[],
): void {
	const lineRange: Range = { start: lineStart, end: lineEnd }

	const items: RawLineItem[] = []

	let i = 0
	while (i < lineTokens.length) {
		const t = lineTokens[i]
		if (t.kind === 'text') {
			items.push({ kind: 'text', segment: { type: 'text', text: t.value, range: t.range } })
			i++
			continue
		}
		if (t.kind === 'comment') {
			items.push({
				kind: 'comment',
				segment: { type: 'inline-comment', text: t.value, range: t.range },
			})
			i++
			continue
		}
		if (t.kind === 'lbracket') {
			const parsed = parseBracket(lineTokens, i, errors)
			items.push({ kind: 'bracket', node: parsed.node, section: parsed.section })
			i = parsed.next
			continue
		}
		if (t.kind === 'error') {
			pushErrorFromToken(t, errors)
			i++
			continue
		}
		// Defensive: skip any token kind we didn't expect at line scope.
		i++
	}

	// -- Classify the line -----------------------------------------------------

	// Does the line have any non-whitespace plain text?
	const hasLyricText = items.some((it) => it.kind === 'text' && it.segment.text.trim().length > 0)

	if (hasLyricText) {
		emitLyricLine(items, lineRange, nodes)
		return
	}

	// Non-lyric line. Filter out whitespace-only text items entirely (they only
	// existed when sandwiched between commands like `  [break]  [color red]  `).
	const meaningful = items.filter((it) => {
		if (it.kind === 'text') return false
		return true
	})

	if (meaningful.length === 0) {
		nodes.push({ type: 'blank', range: lineRange } satisfies BlankLineNode)
		return
	}

	// Exactly one bracket + optional trailing comment?
	const brackets = meaningful.filter((it): it is InlineBracket => it.kind === 'bracket')
	const comments = meaningful.filter((it): it is InlineComment => it.kind === 'comment')

	if (brackets.length === 1 && comments.length === 0) {
		const b = brackets[0]
		if (b.section) {
			nodes.push({
				type: 'section',
				name: b.section.name,
				nameRange: b.section.nameRange,
				range: b.node.range,
			} satisfies SectionNode)
			return
		}
		nodes.push(b.node)
		return
	}

	if (brackets.length === 1 && comments.length === 1) {
		// Single command + trailing inline comment.
		// Emit the command as top-level (matching prior behavior where trailing
		// comments are dropped from the CommandNode), and the comment as its own
		// top-level node so it isn't lost.
		const b = brackets[0]
		if (b.section) {
			nodes.push({
				type: 'section',
				name: b.section.name,
				nameRange: b.section.nameRange,
				range: b.node.range,
			} satisfies SectionNode)
		} else {
			nodes.push(b.node)
		}
		const c = comments[0]
		nodes.push({
			type: 'comment',
			text: c.segment.text,
			range: c.segment.range,
		} satisfies CommentNode)
		return
	}

	if (brackets.length === 0 && comments.length === 1) {
		const c = comments[0]
		nodes.push({
			type: 'comment',
			text: c.segment.text,
			range: c.segment.range,
		} satisfies CommentNode)
		return
	}

	// Multiple brackets and/or multiple comments — emit each in source order.
	for (const it of meaningful) {
		if (it.kind === 'bracket') {
			// Inline brackets in a multi-bracket non-lyric line cannot be sections,
			// because sections must own their line.
			nodes.push(it.node)
		} else if (it.kind === 'comment') {
			nodes.push({
				type: 'comment',
				text: it.segment.text,
				range: it.segment.range,
			} satisfies CommentNode)
		}
	}
}

function emitLyricLine(items: RawLineItem[], lineRange: Range, nodes: LyricsNode[]): void {
	const segments: LyricSegment[] = []
	let plainText = ''
	for (const it of items) {
		if (it.kind === 'text') {
			segments.push(it.segment)
			plainText += it.segment.text
		} else if (it.kind === 'bracket') {
			segments.push(it.node)
			// Preserve a single space placeholder in the concatenated text so words
			// on either side of an inline command don't run together when the text
			// is consumed by downstream renderers that ignore segments.
			if (plainText.length > 0 && !plainText.endsWith(' ')) plainText += ' '
		} else if (it.kind === 'comment') {
			segments.push(it.segment)
		}
	}

	nodes.push({
		type: 'lyric',
		text: plainText.replace(/\s+$/, ''),
		segments,
		range: lineRange,
	} satisfies LyricLineNode)
}

// ---------------------------------------------------------------------------
// Bracket / command parsing
// ---------------------------------------------------------------------------

function parseBracket(
	tokens: Token[],
	startIdx: number,
	errors: ParseError[],
): { node: CommandNode; section: { name: string; nameRange: Range } | null; next: number } {
	const lbracket = tokens[startIdx]
	let i = startIdx + 1
	let rbracket: Token | undefined
	const inner: Token[] = []

	while (i < tokens.length) {
		const t = tokens[i]
		if (t.kind === 'rbracket') {
			rbracket = t
			i++
			break
		}
		if (t.kind === 'error' && t.value === 'unclosed-bracket') {
			errors.push({
				message: 'Unclosed bracket — expected closing `]`.',
				range: { start: lbracket.range.start, end: t.range.start },
				severity: 'error',
			})
			// Don't consume the synthetic error token; it never advances offset.
			i++
			break
		}
		inner.push(t)
		i++
	}

	const bracketEnd: Position = rbracket
		? rbracket.range.end
		: inner.length > 0
			? inner[inner.length - 1].range.end
			: lbracket.range.end

	const bracketRange: Range = { start: lbracket.range.start, end: bracketEnd }

	// Skip leading whitespace inside brackets.
	let j = 0
	while (j < inner.length && inner[j].kind === 'whitespace') j++

	if (j >= inner.length) {
		errors.push({
			message: 'Empty command.',
			range: bracketRange,
			severity: 'error',
		})
		return {
			node: {
				type: 'command',
				name: '',
				range: bracketRange,
				nameRange: { start: lbracket.range.end, end: lbracket.range.end },
				args: [],
			},
			section: null,
			next: i,
		}
	}

	// Command name (first non-whitespace token; must be an ident).
	const nameTok = inner[j]
	let rawName = ''
	let nameRange: Range = { start: nameTok.range.start, end: nameTok.range.start }

	if (nameTok.kind === 'ident') {
		rawName = nameTok.value
		nameRange = nameTok.range
		j++
	} else {
		errors.push({
			message: 'Expected command name.',
			range: nameTok.range,
			severity: 'error',
		})
	}

	const def = lookupCommand(rawName)
	const canonicalName = def ? def.name : rawName.toLowerCase()

	// -- Section eligibility --------------------------------------------------

	let sectionEligible = rawName.length > 0 && !def
	let sectionNameEnd: Position = nameRange.end

	for (let k = j; k < inner.length && sectionEligible; k++) {
		const t = inner[k]
		if (t.kind === 'whitespace') continue
		if (t.kind === 'ident' || t.kind === 'number') {
			sectionNameEnd = t.range.end
			continue
		}
		sectionEligible = false
	}

	let section: { name: string; nameRange: Range } | null = null
	if (sectionEligible) {
		// Section name = first ident's value + space-joined remaining ident/number values.
		const parts: string[] = [rawName]
		for (let k = j; k < inner.length; k++) {
			const t = inner[k]
			if (t.kind === 'whitespace') continue
			if (t.kind === 'ident' || t.kind === 'number') parts.push(t.value)
		}
		section = {
			name: parts.join(' '),
			nameRange: { start: nameRange.start, end: sectionNameEnd },
		}
	}

	// -- Argument parsing -----------------------------------------------------

	const args = parseArgs(inner.slice(j), errors)

	return {
		node: {
			type: 'command',
			name: canonicalName,
			range: bracketRange,
			nameRange,
			args,
		},
		section,
		next: i,
	}
}

function parseArgs(tokens: Token[], errors: ParseError[]): CommandArg[] {
	const args: CommandArg[] = []
	let i = 0
	while (i < tokens.length) {
		const t = tokens[i]
		if (t.kind === 'whitespace' || t.kind === 'comma') {
			i++
			continue
		}
		if (t.kind === 'error') {
			pushErrorFromToken(t, errors)
			i++
			continue
		}
		const arg = tokenToArg(t)
		if (arg) args.push(arg)
		else
			errors.push({
				message: `Unexpected token in command arguments: ${t.kind}.`,
				range: t.range,
				severity: 'error',
			})
		i++
	}
	return args
}

function tokenToArg(t: Token): CommandArg | null {
	switch (t.kind) {
		case 'string':
			return { kind: 'string', value: t.value, range: t.range } satisfies StringArg
		case 'number': {
			const num = Number(t.value)
			if (Number.isNaN(num)) return null
			return { kind: 'number', value: num, range: t.range } satisfies NumberArg
		}
		case 'color':
			return { kind: 'color', value: t.value, range: t.range } satisfies ColorArg
		case 'ident':
			if (isColor(t.value)) {
				return { kind: 'color', value: t.value.toLowerCase(), range: t.range } satisfies ColorArg
			}
			return { kind: 'ident', value: t.value, range: t.range } satisfies IdentArg
		default:
			return null
	}
}

// ---------------------------------------------------------------------------
// Error formatting
// ---------------------------------------------------------------------------

function pushErrorFromToken(t: Token, errors: ParseError[]): void {
	if (t.kind !== 'error') return
	if (t.value === 'unclosed-bracket') {
		errors.push({
			message: 'Unclosed bracket — expected closing `]`.',
			range: t.range,
			severity: 'error',
		})
		return
	}
	if (t.value === 'unterminated-string') {
		errors.push({
			message: 'Unterminated string argument.',
			range: t.range,
			severity: 'error',
		})
		return
	}
	if (t.value.startsWith('invalid-color:')) {
		const raw = t.value.slice('invalid-color:'.length).trim()
		errors.push({
			message: `Invalid color literal \`${raw}\`.`,
			range: t.range,
			severity: 'error',
		})
		return
	}
	if (t.value.startsWith('unexpected-character:')) {
		errors.push({
			message: `Unexpected character ${t.value.slice('unexpected-character:'.length).trim()} in command.`,
			range: t.range,
			severity: 'error',
		})
		return
	}
	errors.push({
		message: t.value,
		range: t.range,
		severity: 'error',
	})
}
