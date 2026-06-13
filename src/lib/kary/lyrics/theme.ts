// ---------------------------------------------------------------------------
// Monaco editor theme matching the kary dark UI (zinc-900 palette)
// ---------------------------------------------------------------------------

import type * as monaco from 'monaco-editor'

export const THEME_NAME = 'kary-dark'

export const karyDarkTheme: monaco.editor.IStandaloneThemeData = {
	base: 'vs-dark',
	inherit: true,
	rules: [
		// Lyrics text
		{ token: 'text.lyric', foreground: 'e4e4e7' }, // zinc-200
		{ token: 'text.blank', foreground: '71717a' }, // zinc-500
		{ token: 'text.subline', foreground: '94a3b8', fontStyle: 'italic' }, // slate-400
		{ token: 'white.indent.subline', foreground: '52525b' }, // zinc-600

		// Comments
		{ token: 'comment', foreground: '71717a', fontStyle: 'italic' }, // zinc-500

		// Brackets
		{ token: 'delimiter.bracket', foreground: 'a1a1aa' }, // zinc-400

		// Section headers
		{ token: 'type.declaration', foreground: 'fbbf24', fontStyle: 'bold' }, // amber-400

		// Commands
		{ token: 'keyword.command', foreground: '818cf8' }, // indigo-400

		// Command arguments
		{ token: 'variable.argument', foreground: '67e8f9' }, // cyan-300
		{ token: 'constant.color', foreground: 'f9a8d4' }, // pink-300
		{ token: 'number', foreground: 'a78bfa' }, // violet-400
		{ token: 'string', foreground: '86efac' }, // green-300
		{ token: 'string.quote', foreground: '6ee7b7' }, // emerald-300
		{ token: 'string.escape', foreground: 'fdba74' }, // orange-300

		// Comma / delimiters
		{ token: 'delimiter.comma', foreground: 'a1a1aa' }, // zinc-400
	],
	colors: {
		'editor.background': '#18181b', // zinc-900
		'editor.foreground': '#d4d4d8', // zinc-300
		'editor.lineHighlightBackground': '#27272a', // zinc-800
		'editor.selectionBackground': '#3f3f4680', // zinc-700/50
		'editorCursor.foreground': '#e4e4e7', // zinc-200
		'editorLineNumber.foreground': '#52525b', // zinc-600
		'editorLineNumber.activeForeground': '#a1a1aa', // zinc-400
		'editorIndentGuide.background': '#27272a',
		'editorWidget.background': '#27272a',
		'editorWidget.border': '#3f3f46',
		'editorHoverWidget.background': '#27272a',
		'editorHoverWidget.border': '#3f3f46',
		'editorSuggestWidget.background': '#27272a',
		'editorSuggestWidget.border': '#3f3f46',
		'editorSuggestWidget.selectedBackground': '#3f3f46',
		'input.background': '#27272a',
		'input.border': '#3f3f46',
		'input.foreground': '#d4d4d8',
		focusBorder: '#52525b',
		'scrollbar.shadow': '#00000000',
		'scrollbarSlider.background': '#52525b40',
		'scrollbarSlider.hoverBackground': '#52525b80',
		'scrollbarSlider.activeBackground': '#52525bcc',
	},
}
