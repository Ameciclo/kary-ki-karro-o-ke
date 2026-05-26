// ---------------------------------------------------------------------------
// Monarch syntax highlighting grammar for kary lyrics
// ---------------------------------------------------------------------------
//
// This provides fast, regex-based tokenization for the editor. It handles the
// structural highlighting (comments, brackets, section headers, etc.).
// Semantic tokens from the language provider overlay on top for command-aware
// coloring.

import type * as monaco from 'monaco-editor'

export const LANGUAGE_ID = 'kary-lyrics'

export const monarchLanguage: monaco.languages.IMonarchLanguage = {
	defaultToken: 'text',

	escapes: /\\[\\\[\]\/\"]/,

	tokenizer: {
		root: [
			// Blank lines
			[/^\s*$/, 'text.blank'],

			// Comments: // ... (line-leading or trailing)
			[/^\s*\/\/.*$/, 'comment'],
			[/\/\/.*$/, 'comment'],

			// Bracket: [...] — line-leading or inline within lyric text
			[/\[/, { token: 'delimiter.bracket', next: '@bracket' }],

			// Escape sequences in lyric text
			[/@escapes/, 'string.escape'],

			// Everything else is lyric text
			[/./, 'text.lyric'],
		],

		bracket: [
			// Section header — starts with uppercase letter, no comma
			[/[A-Z].*(?=\])/, { token: 'type', next: '@bracketClose' }],

			// Command name (first token)
			[/[a-z]\w*/, { token: 'keyword.command', next: '@commandArgs' }],

			// Closing bracket (e.g. empty brackets)
			[/\]/, { token: 'delimiter.bracket', next: '@pop' }],

			// Fallback
			[/./, { token: 'text', next: '@bracketClose' }],
		],

		commandArgs: [
			// Closing bracket
			[/\]/, { token: 'delimiter.bracket', next: '@popall' }],

			// Comma separator
			[/,/, 'delimiter.comma'],

			// Hex colors
			[/#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/, 'constant.color'],

			// Quoted strings
			[/"/, { token: 'string.quote', next: '@string' }],

			// Numbers
			[/\d+(\.\d+)?/, 'number'],

			// Identifiers (and named colors — semantic tokens refine these)
			[/[a-zA-Z_]\w*/, 'variable.argument'],

			// Whitespace
			[/\s+/, 'white'],
		],

		string: [
			[/[^\\"]+/, 'string'],
			[/@escapes/, 'string.escape'],
			[/"/, { token: 'string.quote', next: '@pop' }],
		],

		bracketClose: [
			[/\]/, { token: 'delimiter.bracket', next: '@popall' }],
			[/./, 'text'],
		],
	},
}

export const languageConfiguration: monaco.languages.LanguageConfiguration = {
	comments: {
		lineComment: '//',
	},
	brackets: [['[', ']']],
	autoClosingPairs: [
		{ open: '[', close: ']' },
		{ open: '"', close: '"' },
	],
	surroundingPairs: [
		{ open: '[', close: ']' },
		{ open: '"', close: '"' },
	],
}
