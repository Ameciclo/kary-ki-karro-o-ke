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
import type { Diagnostic, LyricsDocument, LyricsNode } from './ast'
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

function nodeAtLine(nodes: LyricsNode[], lineNumber: number): LyricsNode | undefined {
	return nodes.find((n) => n.range.start.line === lineNumber)
}

const hoverProvider: monaco.languages.HoverProvider = {
	provideHover(model, position) {
		const doc = getParsed(model)
		const node = nodeAtLine(doc.nodes, position.lineNumber)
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
		const data: number[] = []
		let prevLine = 0
		let prevChar = 0

		function push(line: number, char: number, length: number, tokenType: number, tokenMod: number) {
			data.push(
				line - prevLine,
				line === prevLine ? char - prevChar : char,
				length,
				tokenType,
				tokenMod,
			)
			prevLine = line
			prevChar = char
		}

		for (const node of doc.nodes) {
			if (node.type === 'section') {
				// Highlight section name as type.declaration
				const line = node.nameRange.start.line - 1 // 0-based for semantic tokens
				push(line, node.nameRange.start.column, node.name.length, 4 /* type */, 1 /* declaration */)
			}

			if (node.type === 'command') {
				// Command name → keyword
				const line = node.nameRange.start.line - 1
				const nameLen = node.nameRange.end.column - node.nameRange.start.column
				push(line, node.nameRange.start.column, nameLen, 1 /* keyword */, 0)

				// Arguments
				for (const arg of node.args) {
					const aLine = arg.range.start.line - 1
					const aLen = arg.range.end.column - arg.range.start.column
					switch (arg.kind) {
						case 'color':
							push(aLine, arg.range.start.column, aLen, 7 /* enumMember */, 0)
							break
						case 'number':
							push(aLine, arg.range.start.column, aLen, 3 /* number */, 0)
							break
						case 'string':
							push(aLine, arg.range.start.column, aLen, 2 /* string */, 0)
							break
						case 'ident':
							// Check if it's a color name used as ident
							if (isColor(arg.value)) {
								push(aLine, arg.range.start.column, aLen, 7 /* enumMember */, 0)
							} else {
								push(aLine, arg.range.start.column, aLen, 5 /* variable */, 0)
							}
							break
					}
				}
			}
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
