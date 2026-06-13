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

			// Indented subline (≥2 leading spaces/tabs). Switch to subline state
			// so the body tokenizes as `text.subline` for editor color distinction.
			[/^[ \t]{2,}/, { token: 'white.indent.subline', next: '@subline' }],

			// Bracket: [...] — line-leading or inline within lyric text
			[/\[/, { token: 'delimiter.bracket', next: '@bracket' }],

			// Escape sequences in lyric text
			[/@escapes/, 'string.escape'],

			// Everything else is lyric text
			[/./, 'text.lyric'],
		],

		subline: [
			// Pop back to root at start of line (if previous line didn't clean up)
			[/^/, { token: '', next: '@popall' }],

			// Pop back to root at end of line so the next line starts cleanly.
			[/$/, { token: '', next: '@popall' }],

			// Trailing comment inside subline.
			[/\/\/.*$/, 'comment'],

			// Bracket — typically the subline kind marker [ruby] or [tr <lang>].
			[/\[/, { token: 'delimiter.bracket', next: '@sublineBracket' }],

			// Escape sequences in subline body.
			[/@escapes/, 'string.escape'],

			// Body text.
			[/[^\[\/]+/, 'text.subline'],

			// Lone `/` (not start of comment).
			[/./, 'text.subline'],
		],

		// Bracket parser used when inside a subline. Single flat state so the
		// closing `]` only needs one `@pop` to return to the `subline` state.
		sublineBracket: [
			[/^/, { token: '', next: '@popall' }],
			[/\]/, { token: 'delimiter.bracket', next: '@pop' }],
			[/,/, 'delimiter.comma'],
			[/#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/, 'constant.color'],
			[/"/, { token: 'string.quote', next: '@string' }],
			[/\d+(\.\d+)?/, 'number'],
			[/[a-zA-Z_]\w*/, 'keyword.command'],
			[/\s+/, 'white'],
		],

		bracket: [
			[/^/, { token: '', next: '@popall' }],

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
			[/^/, { token: '', next: '@popall' }],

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
			[/^/, { token: '', next: '@popall' }],
			[/[^\\"]+/, 'string'],
			[/@escapes/, 'string.escape'],
			[/"/, { token: 'string.quote', next: '@pop' }],
		],

		bracketClose: [
			[/^/, { token: '', next: '@popall' }],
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
