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
	GapKind,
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
	SublineKind,
	SublineNode,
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

	const chain: ChainState = { primary: null, indent: -1, rubyCount: 0, trCount: 0 }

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

		const prevNodeCount = nodes.length
		processLine(lineTokens, lineStartPos, lineEndPos, nodes, errors, chain)

		// Update chain state based on what was emitted (if anything).
		if (nodes.length === prevNodeCount + 1 && nodes[prevNodeCount].type === 'lyric') {
			// New primary lyric line — start a fresh chain.
			chain.primary = nodes[prevNodeCount] as LyricLineNode
			chain.indent = -1
			chain.rubyCount = 0
			chain.trCount = 0
		} else if (nodes.length > prevNodeCount) {
			// Anything else (section/command/comment/blank/multi-emit) breaks chain.
			chain.primary = null
			chain.indent = -1
			chain.rubyCount = 0
			chain.trCount = 0
		}
		// If nodes.length === prevNodeCount: subline was attached. Chain preserved.

		if (!newlineTok) break
		// Advance past the newline; next line starts at the newline's end.
		lineStartPos = newlineTok.range.end
		pos++
	}

	return { nodes, errors }
}

// ---------------------------------------------------------------------------
// Subline chain tracking
// ---------------------------------------------------------------------------

interface ChainState {
	/** Last emitted primary lyric line, or null if chain broken. */
	primary: LyricLineNode | null
	/** Indent width of first subline in chain, or -1 if no subline yet. */
	indent: number
	rubyCount: number
	trCount: number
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
	chain: ChainState,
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

	// -- Subline detection ---------------------------------------------------
	//
	// A subline candidate is a line that begins with ≥2 whitespace characters
	// AND has at least some content after the indent. 1 leading space + content
	// emits a warning (likely typo) but is otherwise treated as a primary line.

	const leadingWs = computeLeadingWhitespace(items)

	if (leadingWs.count >= 2 && hasContentAfterIndent(items, leadingWs.count)) {
		if (chain.primary === null) {
			errors.push({
				message:
					'Subline has no preceding primary lyric line. Sublines must immediately follow a lyric line.',
				range: lineRange,
				severity: 'error',
			})
			// Fall through and process as a primary lyric so the text still renders.
		} else {
			parseSubline(items, leadingWs, lineRange, chain, errors)
			return
		}
	} else if (
		leadingWs.count === 1 &&
		hasContentAfterIndent(items, leadingWs.count) &&
		chain.primary !== null
	) {
		errors.push({
			message:
				'Single leading space looks like a subline indent but is too narrow. Use 2 or more spaces. Treated as a primary lyric line.',
			range: leadingWs.range,
			severity: 'warning',
		})
	}

	// -- Classify the line -----------------------------------------------------

	// Does the line have any non-whitespace plain text?
	const hasLyricText = items.some((it) => it.kind === 'text' && it.segment.text.trim().length > 0)

	if (hasLyricText) {
		emitLyricLine(items, lineRange, nodes, errors)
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

function emitLyricLine(
	items: RawLineItem[],
	lineRange: Range,
	nodes: LyricsNode[],
	errors: ParseError[],
): void {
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

	const { text, gaps, malformed } = tokenizePrimary(plainText)
	if (malformed) {
		errors.push({
			message:
				'Whitespace marker (`^`/`|`) must sit between two tokens. Stray markers are ignored; escape a literal one as `\\^` or `\\|`.',
			range: lineRange,
			severity: 'warning',
		})
	}

	nodes.push({
		type: 'lyric',
		text,
		gaps,
		segments,
		sublines: [],
		range: lineRange,
	} satisfies LyricLineNode)
}

const GAP_MARKER = /[\^|]/

/**
 * Tokenize primary lyric text for `[whitespace discard]` per-gap control.
 *
 * Splits on whitespace and the bare control markers `^` (force tight) and `|`
 * (force space), recording a `GapKind` per inter-token boundary. Escaped
 * markers `\^` / `\|` are treated as literal `^` / `|` and never split.
 * Returns the cleaned text (markers removed; marker-bearing separators become a
 * single space, plain whitespace separators preserved) plus the gap array.
 *
 * Fast path: text with no `^`/`|` at all is returned unchanged (trailing
 * whitespace trimmed) with all-`auto` gaps — identical to the prior behavior.
 */
export function tokenizePrimary(raw: string): {
	text: string
	gaps: GapKind[]
	malformed: boolean
} {
	const trimmed = raw.replace(/\s+$/, '')

	if (!trimmed.includes('^') && !trimmed.includes('|')) {
		const n = trimmed.split(/\s+/).filter((s) => s.length > 0).length
		return { text: trimmed, gaps: new Array(Math.max(0, n - 1)).fill('auto'), malformed: false }
	}

	// Protect escaped markers so they read as literal token characters.
	const PROT_C = ''
	const PROT_P = ''
	const s = trimmed.replace(/\\\^/g, PROT_C).replace(/\\\|/g, PROT_P)
	const restore = (t: string) => t.replaceAll(PROT_C, '^').replaceAll(PROT_P, '|')

	const isSep = (ch: string) => /\s/.test(ch) || ch === '^' || ch === '|'
	const tokens: string[] = []
	const seps: string[] = []
	let malformed = false

	let idx = 0
	const len = s.length
	let leading = ''
	while (idx < len && isSep(s[idx])) leading += s[idx++]
	if (GAP_MARKER.test(leading)) malformed = true

	while (idx < len) {
		let tok = ''
		while (idx < len && !isSep(s[idx])) tok += s[idx++]
		tokens.push(tok)
		let sep = ''
		while (idx < len && isSep(s[idx])) sep += s[idx++]
		if (idx < len) seps.push(sep)
		else if (GAP_MARKER.test(sep)) malformed = true // trailing marker
	}

	const gaps: GapKind[] = seps.map((sep) =>
		sep.includes('^') ? 'tight' : sep.includes('|') ? 'space' : 'auto',
	)

	let text = leading.replace(GAP_MARKER, '')
	tokens.forEach((tok, i) => {
		text += restore(tok)
		if (i < seps.length) text += GAP_MARKER.test(seps[i]) ? ' ' : seps[i]
	})

	return { text, gaps, malformed }
}

// ---------------------------------------------------------------------------
// Subline parsing
// ---------------------------------------------------------------------------

interface LeadingWs {
	count: number
	range: Range
}

/**
 * Count leading whitespace characters (spaces and tabs) on the line.
 * Returns 0 if the first item is not a text segment.
 */
function computeLeadingWhitespace(items: RawLineItem[]): LeadingWs {
	if (items.length === 0 || items[0].kind !== 'text') {
		// No leading text — indent counted as 0 even if a bracket starts the line.
		const r =
			items.length > 0 && items[0].kind !== 'text'
				? items[0].kind === 'bracket'
					? items[0].node.range
					: items[0].segment.range
				: { start: { line: 1, column: 0, offset: 0 }, end: { line: 1, column: 0, offset: 0 } }
		return { count: 0, range: { start: r.start, end: r.start } }
	}
	const seg = items[0].segment
	let count = 0
	while (count < seg.text.length) {
		const c = seg.text[count]
		if (c === ' ' || c === '\t') count++
		else break
	}
	const start = seg.range.start
	const end: Position = {
		line: start.line,
		column: start.column + count,
		offset: start.offset + count,
	}
	return { count, range: { start, end } }
}

/**
 * Check if there is any non-whitespace content after the leading indent.
 * A whitespace-only line is not a subline candidate (it's blank).
 */
function hasContentAfterIndent(items: RawLineItem[], indent: number): boolean {
	if (items.length === 0) return false
	if (items[0].kind === 'text') {
		const rest = items[0].segment.text.slice(indent)
		if (rest.trim().length > 0) return true
		if (items.length > 1) return true
		return false
	}
	return true
}

/**
 * Parse a subline candidate. Attaches a SublineNode to chain.primary or
 * emits errors. Expects chain.primary !== null and leadingWs.count >= 2.
 */
function parseSubline(
	items: RawLineItem[],
	leadingWs: LeadingWs,
	lineRange: Range,
	chain: ChainState,
	errors: ParseError[],
): void {
	const parent = chain.primary as LyricLineNode

	// Sibling indent check.
	if (chain.indent !== -1 && chain.indent !== leadingWs.count) {
		errors.push({
			message: `Sibling subline indent must match (chain uses ${chain.indent}, this line uses ${leadingWs.count}).`,
			range: leadingWs.range,
			severity: 'error',
		})
	}

	// Strip leading whitespace from the first text item.
	const stripped: RawLineItem[] = []
	if (items.length > 0 && items[0].kind === 'text') {
		const seg = items[0].segment
		const restText = seg.text.slice(leadingWs.count)
		if (restText.length > 0) {
			const newStart: Position = {
				line: seg.range.start.line,
				column: seg.range.start.column + leadingWs.count,
				offset: seg.range.start.offset + leadingWs.count,
			}
			stripped.push({
				kind: 'text',
				segment: { type: 'text', text: restText, range: { start: newStart, end: seg.range.end } },
			})
		}
		for (let k = 1; k < items.length; k++) stripped.push(items[k])
	} else {
		for (const it of items) stripped.push(it)
	}

	// Detect optional kind marker at the head: [ruby] or [tr] / [tr <lang>].
	let kind: SublineKind = 'ruby'
	let langTag: string | undefined
	let bodyStart = 0
	let kindMarkerSeen = false

	// Skip a leading whitespace-only text item (between indent and first bracket).
	if (
		stripped.length > 0 &&
		stripped[0].kind === 'text' &&
		stripped[0].segment.text.trim() === ''
	) {
		bodyStart = 1
	}

	if (bodyStart < stripped.length && stripped[bodyStart].kind === 'bracket') {
		const b = stripped[bodyStart] as InlineBracket
		const cmdName = b.node.name
		if (cmdName === 'ruby') {
			kindMarkerSeen = true
			if (b.node.args.length > 0) {
				errors.push({
					message: '`[ruby]` takes no arguments.',
					range: b.node.args[0].range,
					severity: 'error',
				})
			}
			kind = 'ruby'
			bodyStart++
		} else if (cmdName === 'tr') {
			kindMarkerSeen = true
			kind = 'tr'
			if (b.node.args.length > 1) {
				errors.push({
					message: '`[tr]` accepts at most one language tag argument.',
					range: b.node.args[1].range,
					severity: 'error',
				})
			}
			const arg = b.node.args[0]
			if (arg) {
				if (arg.kind === 'ident' || arg.kind === 'string') {
					langTag = arg.value.toLowerCase()
				} else {
					errors.push({
						message: '`[tr]` language tag must be an identifier (e.g. `en`).',
						range: arg.range,
						severity: 'error',
					})
				}
			}
			bodyStart++
		}
	}

	// Skip a single whitespace-only text item between the marker and the body.
	if (
		kindMarkerSeen &&
		bodyStart < stripped.length &&
		stripped[bodyStart].kind === 'text' &&
		(stripped[bodyStart] as InlineText).segment.text.length > 0 &&
		(stripped[bodyStart] as InlineText).segment.text.replace(/^\s+/, '').length <
			(stripped[bodyStart] as InlineText).segment.text.length
	) {
		// Strip leading whitespace from the body's first text segment in-place.
		const t = (stripped[bodyStart] as InlineText).segment
		const trimmed = t.text.replace(/^\s+/, '')
		if (trimmed.length === 0) {
			bodyStart++
		} else {
			const dropped = t.text.length - trimmed.length
			const newStart: Position = {
				line: t.range.start.line,
				column: t.range.start.column + dropped,
				offset: t.range.start.offset + dropped,
			}
			;(stripped[bodyStart] as InlineText).segment = {
				type: 'text',
				text: trimmed,
				range: { start: newStart, end: t.range.end },
			}
		}
	}

	// Body: concat text, ignore inline comments (kept as comments only,
	// not part of body text), reject inline brackets.
	let bodyText = ''
	const bodyStartPos: Position | null =
		bodyStart < stripped.length
			? stripped[bodyStart].kind === 'text'
				? (stripped[bodyStart] as InlineText).segment.range.start
				: stripped[bodyStart].kind === 'bracket'
					? (stripped[bodyStart] as InlineBracket).node.range.start
					: (stripped[bodyStart] as InlineComment).segment.range.start
			: null
	let bodyEndPos: Position | null = bodyStartPos

	for (let k = bodyStart; k < stripped.length; k++) {
		const it = stripped[k]
		if (it.kind === 'text') {
			bodyText += it.segment.text
			bodyEndPos = it.segment.range.end
		} else if (it.kind === 'comment') {
			// Trailing or inline comments are allowed per design; not part of body text.
			bodyEndPos = it.segment.range.end
		} else if (it.kind === 'bracket') {
			errors.push({
				message: 'Inline commands are not allowed inside a subline body.',
				range: it.node.range,
				severity: 'error',
			})
			bodyEndPos = it.node.range.end
		}
	}

	const bodyTextTrimmed = bodyText.replace(/\s+$/, '')

	// Validate and build tokens for ruby; tr has no tokenization.
	const tokens = kind === 'ruby' ? bodyTextTrimmed.split(/\s+/).filter((s) => s.length > 0) : []

	if (kind === 'ruby') {
		const primaryTokens = parent.text.split(/\s+/).filter((s) => s.length > 0)
		if (tokens.length !== primaryTokens.length) {
			let message = `Ruby has ${tokens.length} tokens but primary line has ${primaryTokens.length}. They must match exactly (use \`_\` to skip slots).`

			if (
				tokens.length > 1 &&
				primaryTokens.length === 1 &&
				/[\p{Ideographic}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(parent.text)
			) {
				message = `Ruby has ${tokens.length} tokens but primary line has 1. For CJK lyrics, add spaces between characters in the primary line (e.g. "漢 字").`
			}

			errors.push({
				message,
				range: bodyStartPos && bodyEndPos ? { start: bodyStartPos, end: bodyEndPos } : lineRange,
				severity: 'error',
			})
		}
	}

	// Chain count enforcement.
	if (kind === 'ruby') {
		chain.rubyCount++
		if (chain.rubyCount > 1) {
			errors.push({
				message: 'Only one ruby subline is allowed per primary line.',
				range: lineRange,
				severity: 'error',
			})
		}
	} else {
		chain.trCount++
		if (chain.trCount > 1) {
			errors.push({
				message: 'Only one translation (`[tr]`) subline is allowed per primary line.',
				range: lineRange,
				severity: 'error',
			})
		}
	}

	if (chain.indent === -1) chain.indent = leadingWs.count

	const subline: SublineNode = {
		type: 'subline',
		kind,
		langTag,
		text: bodyTextTrimmed,
		tokens,
		indent: leadingWs.count,
		range: lineRange,
	}
	parent.sublines.push(subline)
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
