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
			continue
		}
		if (node.type === 'lyric') {
			for (const seg of node.segments) {
				if (seg.type !== 'command') continue
				diagnostics.push(...validateCommand(seg))
				if (seg.name === 'break' || seg.name === 'batchbreak') {
					diagnostics.push({
						message: `\`${seg.name}\` is only meaningful between lyric lines; it has no effect when placed inline.`,
						range: seg.nameRange,
						severity: 'warning',
						code: 'break-inside-lyric',
					})
				}
			}
		}
	}
	return diagnostics
}
