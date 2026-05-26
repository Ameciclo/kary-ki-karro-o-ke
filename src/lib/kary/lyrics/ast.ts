// ---------------------------------------------------------------------------
// Lyrics AST — node types for parsed lyrics documents
// ---------------------------------------------------------------------------

/** Source position for diagnostics. */
export interface Position {
	/** 1-based line number. */
	line: number
	/** 0-based column offset (in characters). */
	column: number
	/** 0-based byte offset from the start of the source text. */
	offset: number
}

/** A range within the source text (start inclusive, end exclusive). */
export interface Range {
	start: Position
	end: Position
}

// -- Argument value types ---------------------------------------------------

export interface StringArg {
	kind: 'string'
	value: string
	range: Range
}

export interface NumberArg {
	kind: 'number'
	value: number
	range: Range
}

export interface ColorArg {
	kind: 'color'
	/** Normalized hex string (e.g. "#ff0000") or a CSS named color. */
	value: string
	range: Range
}

export interface IdentArg {
	kind: 'ident'
	value: string
	range: Range
}

export type CommandArg = StringArg | NumberArg | ColorArg | IdentArg

// -- Top-level AST nodes ----------------------------------------------------

export interface CommentNode {
	type: 'comment'
	/** The comment text (without the leading `//`). */
	text: string
	range: Range
}

export interface SectionNode {
	type: 'section'
	/** Section name, e.g. "Verse", "Chorus". */
	name: string
	range: Range
	/** Range of just the name within the brackets. */
	nameRange: Range
}

export interface CommandNode {
	type: 'command'
	/** Lowercased canonical command name, e.g. "singer", "color". */
	name: string
	range: Range
	/** Range of just the command name within the brackets. */
	nameRange: Range
	/** Parsed arguments. */
	args: CommandArg[]
}

// -- Inline segments (children of LyricLineNode) ----------------------------

export interface TextSegment {
	type: 'text'
	/** Lyric text with escape sequences resolved (`\\`, `\[`, `\]`, `\/`). */
	text: string
	range: Range
}

export interface InlineCommentSegment {
	type: 'inline-comment'
	/** Comment text (without the leading `//`). */
	text: string
	range: Range
}

/**
 * A segment that may appear inside a lyric line. `CommandNode` is reused
 * for both inline and standalone (top-level) commands — the parser decides
 * which form to emit based on the surrounding line content.
 */
export type LyricSegment = TextSegment | CommandNode | InlineCommentSegment

export interface LyricLineNode {
	type: 'lyric'
	/**
	 * Concatenated plain-text content of all TextSegments, with whitespace
	 * preserved where inline commands or inline comments were stripped.
	 * Provided for backward compatibility with consumers that don't care
	 * about inline structure.
	 */
	text: string
	/** Ordered inline segments: text runs, inline commands, inline comments. */
	segments: LyricSegment[]
	range: Range
}

export interface BlankLineNode {
	type: 'blank'
	range: Range
}

export type LyricsNode = CommentNode | SectionNode | CommandNode | LyricLineNode | BlankLineNode

// -- Document ---------------------------------------------------------------

export interface LyricsDocument {
	nodes: LyricsNode[]
	errors: ParseError[]
}

// -- Errors / Diagnostics ---------------------------------------------------

export type Severity = 'error' | 'warning' | 'info' | 'hint'

export interface ParseError {
	message: string
	range: Range
	severity: Severity
}

export interface Diagnostic {
	message: string
	range: Range
	severity: Severity
	/** Optional machine-readable code (e.g. "unknown-command"). */
	code?: string
}
