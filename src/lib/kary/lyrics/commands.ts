// ---------------------------------------------------------------------------
// Command Registry — known commands and their signatures
// ---------------------------------------------------------------------------

import type { CommandArg, LyricsNode } from './ast'

/** Describes the type of a command parameter. */
export type ParamType = 'string' | 'number' | 'color' | 'ident'

/** A single parameter in a command signature. */
export interface ParamDef {
	/** Display name for the parameter (used in hovers / diagnostics). */
	name: string
	/** Accepted types for this parameter. Multiple means "any of these". */
	types: ParamType[]
	/** Whether this parameter is optional. */
	optional?: boolean
	/** Optional description shown in hovers. */
	description?: string
}

/** Full definition of a known command. */
export interface CommandDef {
	/** Canonical name (lowercase). */
	name: string
	/** Shorthand aliases (e.g. "s" for "singer"). */
	aliases: string[]
	/** Human-readable description. */
	description: string
	/** Ordered parameter list. Optional params must come last. */
	params: ParamDef[]
}

// ---------------------------------------------------------------------------
// Interlude widget constants
// ---------------------------------------------------------------------------

/** Valid interlude indicator styles. */
export const INTERLUDE_STYLES = ['dots', 'progress'] as const
export type InterludeStyle = (typeof INTERLUDE_STYLES)[number]

/** Default indicator style when none is given. */
export const DEFAULT_INTERLUDE_STYLE: InterludeStyle = 'dots'

/** Default dot count for the `dots` style. */
export const DEFAULT_INTERLUDE_COUNT = 4

/** Fill modes for the `dots` style. `fade` = per-dot color blend, `wipe` = row-wide sharp boundary. */
export const INTERLUDE_FILL_MODES = ['fade', 'wipe'] as const
export type InterludeFillMode = (typeof INTERLUDE_FILL_MODES)[number]

/** Default fill mode for the `dots` style. */
export const DEFAULT_INTERLUDE_FILL: InterludeFillMode = 'fade'

/** Default bar width (fraction of usable width) for the `progress` style. */
export const DEFAULT_PROGRESS_SIZE = 0.5

/**
 * Gaps shorter than this (seconds) trigger a warning — an interlude widget
 * doesn't make sense for a brief breath between lines.
 */
export const MIN_INTERLUDE_GAP = 3

// ---------------------------------------------------------------------------
// Built-in command definitions
// ---------------------------------------------------------------------------

export const COMMANDS: CommandDef[] = [
	{
		name: 'singer',
		aliases: ['s'],
		description: 'Change the active singer and optionally set text colors.',
		params: [
			{
				name: 'name',
				types: ['string', 'ident'],
				description: "The singer's name.",
			},
			{
				name: 'color',
				types: ['color'],
				optional: true,
				description: 'Text fill color (hex or CSS name).',
			},
			{
				name: 'outline_color',
				types: ['color', 'ident'],
				optional: true,
				description: 'Text outline color (hex, CSS name, or "none").',
			},
		],
	},
	{
		name: 'color',
		aliases: ['c'],
		description: 'Change the text color without changing the singer.',
		params: [
			{
				name: 'color',
				types: ['color'],
				description: 'Text fill color (hex or CSS name).',
			},
			{
				name: 'outline_color',
				types: ['color', 'ident'],
				optional: true,
				description: 'Text outline color (hex, CSS name, or "none").',
			},
		],
	},
	{
		name: 'break',
		aliases: ['br'],
		description:
			'Insert a lyric break at this point. The screen is cleared and the next lyrics start from the top again. Lines before and after the break will never appear on the screen at the same time.',
		params: [],
	},
	{
		name: 'batchbreak',
		aliases: ['bbr'],
		description:
			"Insert a batch lyric break. Ends a line batch here and inserts blank lines to fill the rest of the batch, so that the next line batch starts at a better point. Useful for sections with lines that don't fit well into the batch size.\n\nSection headers automatically trigger batch breaks, so this is mainly for manual control over batch breaks within verses.",
		params: [],
	},
	{
		name: 'interlude',
		aliases: [],
		description:
			'Insert an interlude widget that fills the instrumental gap between the surrounding lyric blocks with a centered indicator (default: progress dots). Implies a `break` — preceding lyrics clear and the next verse restarts from the top. The window is auto-derived from the gap (last fade-out → next fade-in) and clamped to the media bounds at song edges; it can be overridden by dragging its handles on the timeline.\n\nStyles: `dots` (a row of dots; second arg = count, third arg = fill mode `fade`|`wipe`) and `progress` (a horizontal bar; second arg = width as a fraction of the usable width, 0–1).',
		params: [
			{
				name: 'style',
				types: ['ident'],
				optional: true,
				description: 'Indicator style: `dots` or `progress`.',
			},
			{
				name: 'count | size',
				types: ['number'],
				optional: true,
				description:
					'For `dots`: number of dots. For `progress`: bar width as a fraction of usable width (0–1).',
			},
			{
				name: 'fill',
				types: ['ident'],
				optional: true,
				description: 'For `dots` only: fill mode `fade` (color blend) or `wipe` (sharp boundary).',
			},
		],
	},
	{
		name: 'whitespace',
		aliases: ['ws'],
		description:
			'Toggle inter-token whitespace rendering for subsequent lyric lines. `discard` collapses whitespace between primary tokens (useful for CJK scripts with ruby annotation); `keep` restores normal spacing. In `discard` mode a gap is kept (a real space) at any non-CJK boundary and collapsed only between two CJK characters; override per-gap with `^` (force tight) or `|` (force space), e.g. `愛^してる`, `海|山`. Escape a literal marker as `\\^` / `\\|`. Sticky — persists until the opposite mode is set.',
		params: [
			{
				name: 'mode',
				types: ['ident'],
				description: '`discard` or `keep`.',
			},
		],
	},
	{
		name: 'ruby',
		aliases: [],
		description:
			'Subline marker for ruby annotations (e.g. pinyin or furigana). Must appear at the start of an indented subline directly under a primary lyric line. Ruby tokens are bound by whitespace index to primary tokens; use `_` to skip a slot. Inheriting word timings, ruby wipes in lockstep with the primary karaoke fill.',
		params: [],
	},
	{
		name: 'tr',
		aliases: [],
		description:
			'Subline marker for an untimed translation. Must appear at the start of an indented subline directly under a primary lyric line. Optional language tag (e.g. `[tr en]`) is parsed and preserved on the AST but currently does not affect rendering.',
		params: [
			{
				name: 'lang',
				types: ['ident'],
				optional: true,
				description: 'Language tag (BCP 47 short code such as `en`, `ja`, `zh`).',
			},
		],
	},
]

// ---------------------------------------------------------------------------
// Lookup helpers
// ---------------------------------------------------------------------------

/** Map command names and aliases → CommandDef for O(1) lookup. */
const commandIndex = new Map<string, CommandDef>()
for (const cmd of COMMANDS) {
	commandIndex.set(cmd.name, cmd)
	for (const alias of cmd.aliases) {
		commandIndex.set(alias, cmd)
	}
}

/** Look up a command definition by name or alias (case-insensitive). */
export function lookupCommand(name: string): CommandDef | undefined {
	return commandIndex.get(name.toLowerCase())
}

// ---------------------------------------------------------------------------
// Type compatibility check
// ---------------------------------------------------------------------------

function argMatchesType(arg: CommandArg, type: ParamType): boolean {
	// An ident can satisfy a string slot (unquoted strings).
	if (type === 'string' && (arg.kind === 'string' || arg.kind === 'ident')) return true
	// A color arg can satisfy an ident slot (e.g. "none" is both).
	if (type === 'ident' && (arg.kind === 'ident' || arg.kind === 'color')) return true
	return arg.kind === type
}

function argMatchesAnyType(arg: CommandArg, types: ParamType[]): boolean {
	return types.some((t) => argMatchesType(arg, t))
}

// -- Human-readable type lists ----------------------------------------------

function typeListStr(types: ParamType[]): string {
	if (types.length === 1) return types[0]
	return types.slice(0, -1).join(', ') + ' or ' + types[types.length - 1]
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

import type { CommandNode, Diagnostic } from './ast'

/**
 * Validate a single command node against the command registry.
 * Returns diagnostics (does NOT stop early — always checks everything).
 */
export function validateCommand(node: CommandNode): Diagnostic[] {
	const diagnostics: Diagnostic[] = []

	const def = lookupCommand(node.name)
	if (!def) {
		diagnostics.push({
			message: `Unknown command: \`${node.name}\`.`,
			range: node.nameRange,
			severity: 'error',
			code: 'unknown-command',
		})
		return diagnostics
	}

	const requiredParams = def.params.filter((p) => !p.optional)
	const maxParams = def.params.length

	// Too few arguments
	if (node.args.length < requiredParams.length) {
		const missing = requiredParams[node.args.length]
		diagnostics.push({
			message: `Missing required argument \`${missing.name}\` (${typeListStr(missing.types)}).`,
			range: node.nameRange,
			severity: 'error',
			code: 'missing-argument',
		})
	}

	// Too many arguments
	if (node.args.length > maxParams) {
		for (let i = maxParams; i < node.args.length; i++) {
			diagnostics.push({
				message: `Unexpected extra argument — \`${def.name}\` accepts at most ${maxParams} argument(s).`,
				range: node.args[i].range,
				severity: 'error',
				code: 'extra-argument',
			})
		}
	}

	// Type check each argument against its parameter
	const checkCount = Math.min(node.args.length, maxParams)
	for (let i = 0; i < checkCount; i++) {
		const arg = node.args[i]
		const param = def.params[i]
		if (!argMatchesAnyType(arg, param.types)) {
			diagnostics.push({
				message: `Argument \`${param.name}\` expects ${typeListStr(param.types)}, got ${arg.kind}.`,
				range: arg.range,
				severity: 'error',
				code: 'type-mismatch',
			})
		}
	}

	return diagnostics
}

/** Validate the style-specific positional args of an `[interlude]` command. */
function validateInterludeArgs(args: CommandArg[]): Diagnostic[] {
	const diagnostics: Diagnostic[] = []
	const styleArg = args[0]
	const style: InterludeStyle =
		styleArg && styleArg.kind === 'ident'
			? (styleArg.value as InterludeStyle)
			: DEFAULT_INTERLUDE_STYLE

	if (styleArg && styleArg.kind === 'ident' && !INTERLUDE_STYLES.includes(style)) {
		diagnostics.push({
			message: `\`interlude\` style must be one of ${INTERLUDE_STYLES.map((s) => `\`${s}\``).join(', ')}, got \`${styleArg.value}\`.`,
			range: styleArg.range,
			severity: 'error',
			code: 'interlude-style',
		})
		return diagnostics
	}

	if (style === 'progress') {
		const sizeArg = args[1]
		if (sizeArg && sizeArg.kind === 'number' && (sizeArg.value <= 0 || sizeArg.value > 1)) {
			diagnostics.push({
				message: `\`progress\` size must be in the range (0, 1], got \`${sizeArg.value}\`.`,
				range: sizeArg.range,
				severity: 'error',
				code: 'interlude-size',
			})
		}
	} else {
		const fillArg = args[2]
		if (
			fillArg &&
			fillArg.kind === 'ident' &&
			!INTERLUDE_FILL_MODES.includes(fillArg.value as InterludeFillMode)
		) {
			diagnostics.push({
				message: `\`dots\` fill mode must be one of ${INTERLUDE_FILL_MODES.map((s) => `\`${s}\``).join(', ')}, got \`${fillArg.value}\`.`,
				range: fillArg.range,
				severity: 'error',
				code: 'interlude-fill',
			})
		}
	}

	return diagnostics
}

/**
 * Validate an entire parsed lyrics document.
 * Returns all diagnostics across every command node, including inline commands
 * found within lyric lines. Inline `break`/`batchbreak` produce a warning.
 */
export function validateDocument(nodes: LyricsNode[]): Diagnostic[] {
	const diagnostics: Diagnostic[] = []
	for (const node of nodes) {
		if (node.type === 'command') {
			diagnostics.push(...validateCommand(node))
			if (node.name === 'ruby' || node.name === 'tr') {
				diagnostics.push({
					message: `\`${node.name}\` is a subline marker; it must appear at the start of an indented subline directly under a primary lyric line, not on its own line.`,
					range: node.nameRange,
					severity: 'warning',
					code: 'subline-marker-standalone',
				})
			}
			if (node.name === 'whitespace' && node.args[0]) {
				const a = node.args[0]
				if (a.kind === 'ident' && a.value !== 'discard' && a.value !== 'keep') {
					diagnostics.push({
						message: `\`whitespace\` mode must be \`discard\` or \`keep\`, got \`${a.value}\`.`,
						range: a.range,
						severity: 'error',
						code: 'whitespace-mode',
					})
				}
			}
			if (node.name === 'interlude') {
				diagnostics.push(...validateInterludeArgs(node.args))
			}
			continue
		}
		if (node.type === 'lyric') {
			for (const seg of node.segments) {
				if (seg.type !== 'command') continue
				diagnostics.push(...validateCommand(seg))
				if (seg.name === 'break' || seg.name === 'batchbreak' || seg.name === 'interlude') {
					diagnostics.push({
						message: `\`${seg.name}\` is only meaningful between lyric lines; it has no effect when placed inline.`,
						range: seg.nameRange,
						severity: 'warning',
						code: 'break-inside-lyric',
					})
				}
				if (seg.name === 'ruby' || seg.name === 'tr') {
					diagnostics.push({
						message: `\`${seg.name}\` is a subline marker; place it at the start of an indented subline under this primary line, not inline.`,
						range: seg.nameRange,
						severity: 'warning',
						code: 'subline-marker-inline',
					})
				}
			}
		}
	}
	return diagnostics
}
