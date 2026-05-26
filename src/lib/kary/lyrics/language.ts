// ---------------------------------------------------------------------------
// Monaco Language Provider for kary lyrics
// ---------------------------------------------------------------------------
//
// Provides:
//   - Diagnostics (parse errors + command validation)
//   - Hover information (command docs, parameter info)
//   - Document symbols / outline (sections + commands)
//   - Semantic token highlighting (colors, command-aware refinements)

import * as monaco from 'monaco-editor'
import type { CommandNode, Diagnostic, LyricsDocument, LyricsNode } from './ast'
import type { LayoutIssue } from '../layout-issues'
import { lookupCommand, validateDocument, COMMANDS } from './commands'
import { LANGUAGE_ID, monarchLanguage, languageConfiguration } from './monarch'
import { karyDarkTheme, THEME_NAME } from './theme'
import { isColor, parseLyrics } from './parser'

// ---------------------------------------------------------------------------
// Semantic token legend
// ---------------------------------------------------------------------------

const tokenTypes = [
	'comment',
	'keyword',
	'string',
	'number',
	'type', // section headers
	'variable', // identifiers / arguments
	'decorator', // command brackets
	'enumMember', // color values
] as const

const tokenModifiers = ['declaration', 'definition', 'deprecated'] as const

const legend: monaco.languages.SemanticTokensLegend = {
	tokenTypes: [...tokenTypes],
	tokenModifiers: [...tokenModifiers],
}

// ---------------------------------------------------------------------------
// Registration entry point
// ---------------------------------------------------------------------------

let registered = false

/**
 * Register the kary-lyrics language, theme, and all providers with Monaco.
 * Safe to call multiple times — only registers once.
 */
export function registerLyricsLanguage(): void {
	if (registered) return
	registered = true

	// Language + monarch tokenizer
	monaco.languages.register({ id: LANGUAGE_ID })
	monaco.languages.setMonarchTokensProvider(LANGUAGE_ID, monarchLanguage)
	monaco.languages.setLanguageConfiguration(LANGUAGE_ID, languageConfiguration)

	// Theme
	monaco.editor.defineTheme(THEME_NAME, karyDarkTheme)

	// Providers
	monaco.languages.registerHoverProvider(LANGUAGE_ID, hoverProvider)
	monaco.languages.registerDocumentSymbolProvider(LANGUAGE_ID, symbolProvider)
	monaco.languages.registerDocumentSemanticTokensProvider(LANGUAGE_ID, semanticTokensProvider)
}

// ---------------------------------------------------------------------------
// Shared parse cache — reparse on model version change
// ---------------------------------------------------------------------------

interface CacheEntry {
	version: number
	doc: LyricsDocument
}

const parseCache = new Map<string, CacheEntry>()

function getParsed(model: monaco.editor.ITextModel): LyricsDocument {
	const uri = model.uri.toString()
	const version = model.getVersionId()
	const cached = parseCache.get(uri)
	if (cached && cached.version === version) return cached.doc

	const doc = parseLyrics(model.getValue())
	parseCache.set(uri, { version, doc })
	return doc
}

// ---------------------------------------------------------------------------
// Diagnostics (called externally whenever the model changes)
// ---------------------------------------------------------------------------

function severityToMonaco(sev: Diagnostic['severity']): monaco.MarkerSeverity {
	switch (sev) {
		case 'error':
			return monaco.MarkerSeverity.Error
		case 'warning':
			return monaco.MarkerSeverity.Warning
		case 'info':
			return monaco.MarkerSeverity.Info
		case 'hint':
			return monaco.MarkerSeverity.Hint
	}
}

function toMonacoRange(r: import('./ast').Range): monaco.IRange {
	return {
		startLineNumber: r.start.line,
		startColumn: r.start.column + 1, // Monaco columns are 1-based
		endLineNumber: r.end.line,
		endColumn: r.end.column + 1,
	}
}

/**
 * Run diagnostics on a model and push markers.
 * Call this after every content change (debounced).
 */
export function updateDiagnostics(model: monaco.editor.ITextModel): void {
	const doc = getParsed(model)
	const allDiags: Diagnostic[] = [
		...doc.errors.map((e) => ({ ...e, code: 'parse-error' as const })),
		...validateDocument(doc.nodes),
	]

	const markers: monaco.editor.IMarkerData[] = allDiags.map((d) => ({
		severity: severityToMonaco(d.severity),
		message: d.message,
		...toMonacoRange(d.range),
		code: d.code,
		source: 'kary',
	}))

	monaco.editor.setModelMarkers(model, 'kary', markers)
}

/**
 * Push layout issues (from the canvas renderer) as Monaco markers on `model`.
 * Issues with a `lineIndex` are attached to the corresponding lyric line.
 * Issues without a `lineIndex` span the first line of the document.
 * Call this whenever `layoutIssues.list` changes.
 */
export function updateLayoutDiagnostics(
	model: monaco.editor.ITextModel,
	issues: LayoutIssue[],
): void {
	if (issues.length === 0) {
		monaco.editor.setModelMarkers(model, 'kary-layout', [])
		return
	}

	const doc = getParsed(model)

	// Build a map from 1-based lyric line index → the lyric node
	let lyricCounter = 0
	const lyricNodes = new Map<number, LyricsNode>()
	for (const node of doc.nodes) {
		if (node.type === 'lyric') {
			lyricCounter++
			lyricNodes.set(lyricCounter, node)
		}
	}

	const markers: monaco.editor.IMarkerData[] = issues.map((issue) => {
		let range: monaco.IRange
		if (issue.lineIndex != null) {
			const node = lyricNodes.get(issue.lineIndex)
			range = node
				? toMonacoRange(node.range)
				: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 }
		} else {
			range = { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 }
		}
		return {
			severity:
				issue.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
			message: issue.message + (issue.suggestion ? '\n\nHint: ' + issue.suggestion : ''),
			source: 'kary-layout',
			code: issue.id,
			...range,
		}
	})

	monaco.editor.setModelMarkers(model, 'kary-layout', markers)
}

// ---------------------------------------------------------------------------
// Hover provider
// ---------------------------------------------------------------------------

/**
 * Find the most specific node at a given Monaco position. For lyric lines this
 * descends into inline commands and inline comments so hover lights up on the
 * mid-line construct rather than the enclosing lyric line.
 */
function nodeAtPosition(
	nodes: LyricsNode[],
	lineNumber: number,
	column: number,
): CommandNode | LyricsNode | undefined {
	for (const n of nodes) {
		if (n.range.start.line > lineNumber || n.range.end.line < lineNumber) continue
		if (n.type === 'lyric') {
			for (const seg of n.segments) {
				if (seg.type === 'text') continue
				const r = seg.range
				if (r.start.line !== lineNumber && r.end.line !== lineNumber) continue
				// Monaco columns are 1-based; AST columns are 0-based.
				const startCol = r.start.column + 1
				const endCol = r.end.column + 1
				if (column >= startCol && column <= endCol) {
					if (seg.type === 'command') return seg
					// inline-comment falls through to the lyric-line hover behavior
					return n
				}
			}
			if (n.range.start.line === lineNumber) return n
			continue
		}
		if (n.range.start.line === lineNumber) return n
	}
	return undefined
}

const hoverProvider: monaco.languages.HoverProvider = {
	provideHover(model, position) {
		const doc = getParsed(model)
		const node = nodeAtPosition(doc.nodes, position.lineNumber, position.column)
		if (!node) return null

		if (node.type === 'command') {
			const def = lookupCommand(node.name)
			if (!def) return null

			// Check if hovering over an argument
			for (let i = 0; i < node.args.length; i++) {
				const arg = node.args[i]
				const r = toMonacoRange(arg.range)
				if (
					position.lineNumber === r.startLineNumber &&
					position.column >= r.startColumn &&
					position.column <= r.endColumn
				) {
					const param = def.params[i]
					if (!param) break
					return {
						range: r,
						contents: [
							{
								value: `**${param.name}**: \`${param.types.join(' | ')}\`${param.description ? ` — ${param.description}` : ''}`,
							},
						],
					}
				}
			}

			// Hovering over the command name
			const paramDoc = def.params
				.map((p) => {
					const opt = p.optional ? '?' : ''
					return `- **${p.name}${opt}**: \`${p.types.join(' | ')}\` — ${p.description ?? ''}`
				})
				.join('\n')

			const aliases =
				def.aliases.length > 0
					? `\n\nAliases: ${def.aliases.map((a) => `\`${a}\``).join(', ')}`
					: ''

			return {
				range: toMonacoRange(node.nameRange),
				contents: [
					{
						value: `**[${def.name}]** — ${def.description}${aliases}\n\n${paramDoc}`,
					},
				],
			}
		}

		if (node.type === 'section') {
			return {
				range: toMonacoRange(node.nameRange),
				contents: [{ value: `**Section**: ${node.name}` }],
			}
		}

		if (node.type === 'comment') {
			return {
				range: toMonacoRange(node.range),
				contents: [{ value: '_Comment_' }],
			}
		}

		return null
	},
}

// ---------------------------------------------------------------------------
// Document symbol provider (outline)
// ---------------------------------------------------------------------------

const symbolProvider: monaco.languages.DocumentSymbolProvider = {
	provideDocumentSymbols(model) {
		const doc = getParsed(model)
		const symbols: monaco.languages.DocumentSymbol[] = []

		for (const node of doc.nodes) {
			if (node.type === 'section') {
				symbols.push({
					name: node.name,
					detail: 'Section',
					kind: monaco.languages.SymbolKind.Namespace,
					range: toMonacoRange(node.range),
					selectionRange: toMonacoRange(node.nameRange),
					tags: [],
				})
			} else if (node.type === 'command') {
				const argsStr = node.args.map((a) => a.value).join(', ')
				symbols.push({
					name: `[${node.name}${argsStr ? ' ' + argsStr : ''}]`,
					detail: 'Command',
					kind: monaco.languages.SymbolKind.Function,
					range: toMonacoRange(node.range),
					selectionRange: toMonacoRange(node.nameRange),
					tags: [],
				})
			}
		}

		return symbols
	},
}

// ---------------------------------------------------------------------------
// Semantic tokens provider
// ---------------------------------------------------------------------------

const semanticTokensProvider: monaco.languages.DocumentSemanticTokensProvider = {
	getLegend() {
		return legend
	},

	provideDocumentSemanticTokens(model) {
		const doc = getParsed(model)

		interface RawTok {
			line: number
			char: number
			length: number
			type: number
			mod: number
		}
		const raw: RawTok[] = []

		function addCommand(cmd: CommandNode): void {
			const line = cmd.nameRange.start.line - 1
			const nameLen = cmd.nameRange.end.column - cmd.nameRange.start.column
			if (nameLen > 0) {
				raw.push({
					line,
					char: cmd.nameRange.start.column,
					length: nameLen,
					type: 1 /* keyword */,
					mod: 0,
				})
			}
			for (const arg of cmd.args) {
				const aLine = arg.range.start.line - 1
				const aLen = arg.range.end.column - arg.range.start.column
				let typeIdx: number | undefined
				switch (arg.kind) {
					case 'color':
						typeIdx = 7 /* enumMember */
						break
					case 'number':
						typeIdx = 3 /* number */
						break
					case 'string':
						typeIdx = 2 /* string */
						break
					case 'ident':
						typeIdx = isColor(arg.value) ? 7 /* enumMember */ : 5 /* variable */
						break
				}
				if (typeIdx != null && aLen > 0) {
					raw.push({
						line: aLine,
						char: arg.range.start.column,
						length: aLen,
						type: typeIdx,
						mod: 0,
					})
				}
			}
		}

		for (const node of doc.nodes) {
			if (node.type === 'section') {
				raw.push({
					line: node.nameRange.start.line - 1,
					char: node.nameRange.start.column,
					length: node.nameRange.end.column - node.nameRange.start.column,
					type: 4 /* type */,
					mod: 1 /* declaration */,
				})
				continue
			}
			if (node.type === 'command') {
				addCommand(node)
				continue
			}
			if (node.type === 'comment') {
				const r = node.range
				if (r.start.line === r.end.line) {
					raw.push({
						line: r.start.line - 1,
						char: r.start.column,
						length: r.end.column - r.start.column,
						type: 0 /* comment */,
						mod: 0,
					})
				}
				continue
			}
			if (node.type === 'lyric') {
				for (const seg of node.segments) {
					if (seg.type === 'command') {
						addCommand(seg)
					} else if (seg.type === 'inline-comment') {
						const r = seg.range
						if (r.start.line === r.end.line) {
							raw.push({
								line: r.start.line - 1,
								char: r.start.column,
								length: r.end.column - r.start.column,
								type: 0 /* comment */,
								mod: 0,
							})
						}
					}
				}
			}
		}

		raw.sort((a, b) => (a.line === b.line ? a.char - b.char : a.line - b.line))

		const data: number[] = []
		let prevLine = 0
		let prevChar = 0
		for (const t of raw) {
			data.push(
				t.line - prevLine,
				t.line === prevLine ? t.char - prevChar : t.char,
				t.length,
				t.type,
				t.mod,
			)
			prevLine = t.line
			prevChar = t.char
		}

		return {
			data: new Uint32Array(data),
		}
	},

	releaseDocumentSemanticTokens() {
		// nothing to clean up
	},
}

// ---------------------------------------------------------------------------
// Completions (scaffold for future expansion)
// ---------------------------------------------------------------------------

// TODO: Add completion provider for command names, color names, etc.
