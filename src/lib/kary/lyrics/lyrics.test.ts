import { describe, expect, it } from 'vitest'
import { getLyricLineNumberLabels } from './line-numbers'
import { parseLyrics } from './parser'
import { validateDocument } from './commands'

// ---------------------------------------------------------------------------
// Parser tests
// ---------------------------------------------------------------------------

describe('parseLyrics', () => {
	it('parses blank lines', () => {
		const doc = parseLyrics('\n  \n')
		expect(doc.errors).toEqual([])
		expect(doc.nodes).toHaveLength(3)
		expect(doc.nodes[0].type).toBe('blank')
		expect(doc.nodes[1].type).toBe('blank')
		expect(doc.nodes[2].type).toBe('blank')
	})

	it('parses comments', () => {
		const doc = parseLyrics('// this is a comment\n//no space')
		expect(doc.errors).toEqual([])
		expect(doc.nodes).toHaveLength(2)
		const c1 = doc.nodes[0]
		const c2 = doc.nodes[1]
		expect(c1.type).toBe('comment')
		if (c1.type === 'comment') {
			expect(c1.text).toBe('this is a comment')
		}
		expect(c2.type).toBe('comment')
		if (c2.type === 'comment') {
			expect(c2.text).toBe('no space')
		}
	})

	it('allows inline comments after lyric text', () => {
		const doc = parseLyrics('hello world // note')
		expect(doc.errors).toEqual([])
		expect(doc.nodes).toHaveLength(1)
		expect(doc.nodes[0].type).toBe('lyric')
		if (doc.nodes[0].type === 'lyric') {
			expect(doc.nodes[0].text).toBe('hello world')
		}
	})

	it('allows inline comments after commands', () => {
		const doc = parseLyrics('[singer Alice] // switch singer')
		expect(doc.errors).toEqual([])
		expect(doc.nodes).toHaveLength(2)
		expect(doc.nodes[0].type).toBe('command')
		if (doc.nodes[0].type === 'command') {
			expect(doc.nodes[0].name).toBe('singer')
			expect(doc.nodes[0].args[0]).toMatchObject({ kind: 'ident', value: 'Alice' })
		}
		expect(doc.nodes[1].type).toBe('comment')
		if (doc.nodes[1].type === 'comment') {
			expect(doc.nodes[1].text).toBe('switch singer')
		}
	})

	it('does not treat # as a comment marker', () => {
		const doc = parseLyrics('# old style comment')
		expect(doc.errors).toEqual([])
		expect(doc.nodes).toHaveLength(1)
		expect(doc.nodes[0].type).toBe('lyric')
		if (doc.nodes[0].type === 'lyric') {
			expect(doc.nodes[0].text).toBe('# old style comment')
		}
	})

	it('parses section headers', () => {
		const doc = parseLyrics('[Verse]\n[Chorus]\n[Bridge 2]')
		expect(doc.errors).toEqual([])
		expect(doc.nodes).toHaveLength(3)
		for (const node of doc.nodes) {
			expect(node.type).toBe('section')
		}
		if (doc.nodes[0].type === 'section') {
			expect(doc.nodes[0].name).toBe('Verse')
		}
		if (doc.nodes[2].type === 'section') {
			expect(doc.nodes[2].name).toBe('Bridge 2')
		}
	})

	it('parses commands without arguments', () => {
		const doc = parseLyrics('[singer]')
		expect(doc.errors).toEqual([])
		expect(doc.nodes).toHaveLength(1)
		const node = doc.nodes[0]
		expect(node.type).toBe('command')
		if (node.type === 'command') {
			expect(node.name).toBe('singer')
			expect(node.args).toEqual([])
		}
	})

	it('parses commands with ident arguments', () => {
		const doc = parseLyrics('[singer Alice]')
		expect(doc.errors).toEqual([])
		const node = doc.nodes[0]
		if (node.type === 'command') {
			expect(node.name).toBe('singer')
			expect(node.args).toHaveLength(1)
			expect(node.args[0].kind).toBe('ident')
			expect(node.args[0].value).toBe('Alice')
		}
	})

	it('parses commands with comma-separated arguments', () => {
		const doc = parseLyrics('[singer Alice, blue, none]')
		expect(doc.errors).toEqual([])
		const node = doc.nodes[0]
		if (node.type === 'command') {
			expect(node.name).toBe('singer')
			expect(node.args).toHaveLength(3)
			expect(node.args[0]).toMatchObject({ kind: 'ident', value: 'Alice' })
			expect(node.args[1]).toMatchObject({ kind: 'color', value: 'blue' })
			expect(node.args[2]).toMatchObject({ kind: 'ident', value: 'none' })
		}
	})

	it('parses hex color arguments', () => {
		const doc = parseLyrics('[color #ff0000]')
		expect(doc.errors).toEqual([])
		const node = doc.nodes[0]
		if (node.type === 'command') {
			expect(node.args[0]).toMatchObject({ kind: 'color', value: '#ff0000' })
		}
	})

	it('parses number arguments', () => {
		const doc = parseLyrics('[singer Alice, 42]')
		expect(doc.errors).toEqual([])
		const node = doc.nodes[0]
		if (node.type === 'command') {
			expect(node.args[1]).toMatchObject({ kind: 'number', value: 42 })
		}
	})

	it('parses quoted string arguments', () => {
		const doc = parseLyrics('[singer "Alice Bob"]')
		expect(doc.errors).toEqual([])
		const node = doc.nodes[0]
		if (node.type === 'command') {
			expect(node.args[0]).toMatchObject({ kind: 'string', value: 'Alice Bob' })
		}
	})

	it('handles escape sequences in lyric text', () => {
		const doc = parseLyrics('hello \\[ world \\] and \\/ and \\\\')
		expect(doc.errors).toEqual([])
		const node = doc.nodes[0]
		if (node.type === 'lyric') {
			expect(node.text).toBe('hello [ world ] and / and \\')
		}
	})

	it('allows escaped forward slashes without starting comments', () => {
		const doc = parseLyrics('literal \\/\\/ slash pair // trailing note')
		expect(doc.errors).toEqual([])
		const node = doc.nodes[0]
		if (node.type === 'lyric') {
			expect(node.text).toBe('literal // slash pair')
		}
	})

	it('parses lyric lines', () => {
		const doc = parseLyrics('Lorem ipsum dolor sit amet')
		expect(doc.errors).toEqual([])
		expect(doc.nodes).toHaveLength(1)
		const node = doc.nodes[0]
		expect(node.type).toBe('lyric')
		if (node.type === 'lyric') {
			expect(node.text).toBe('Lorem ipsum dolor sit amet')
		}
	})

	it('reports error on unclosed brackets but still parses the command', () => {
		const doc = parseLyrics('[singer Alice')
		expect(doc.errors.length).toBeGreaterThanOrEqual(1)
		expect(doc.errors[0].message).toContain('Unclosed bracket')
		// Best-effort recovery: emit a degraded CommandNode.
		expect(doc.nodes).toHaveLength(1)
		expect(doc.nodes[0].type).toBe('command')
		if (doc.nodes[0].type === 'command') {
			expect(doc.nodes[0].name).toBe('singer')
			expect(doc.nodes[0].args[0]).toMatchObject({ kind: 'ident', value: 'Alice' })
		}
	})

	it('reports error on unterminated string', () => {
		const doc = parseLyrics('[singer "Alice]')
		expect(doc.errors).toHaveLength(1)
		expect(doc.errors[0].message).toContain('Unterminated string')
	})

	it('tracks line positions correctly', () => {
		const doc = parseLyrics('line one\nline two\nline three')
		expect(doc.nodes).toHaveLength(3)
		expect(doc.nodes[0].range.start.line).toBe(1)
		expect(doc.nodes[1].range.start.line).toBe(2)
		expect(doc.nodes[2].range.start.line).toBe(3)
	})

	it('parses a mixed document', () => {
		const source = [
			'// intro',
			'[Verse]',
			'[singer Alice, blue]',
			'Twinkle twinkle little star',
			'',
			'[Chorus]',
			'[color red]',
			'How I wonder what you are',
		].join('\n')

		const doc = parseLyrics(source)
		expect(doc.errors).toEqual([])
		expect(doc.nodes.map((n) => n.type)).toEqual([
			'comment',
			'section',
			'command',
			'lyric',
			'blank',
			'section',
			'command',
			'lyric',
		])
	})

	it('treats lines with uppercase + commas as commands, not sections', () => {
		// "Singer" starts uppercase but has commas → should be command
		// Actually our heuristic says: first char uppercase + no commas = section
		// So [Singer Alice, blue] has commas → parsed as command
		const doc = parseLyrics('[Singer Alice, blue]')
		// "Singer" starts with uppercase but has commas, so it's a command
		expect(doc.nodes[0].type).toBe('command')
	})

	it('uses command aliases', () => {
		const doc = parseLyrics('[s Alice]')
		expect(doc.errors).toEqual([])
		const node = doc.nodes[0]
		if (node.type === 'command') {
			expect(node.name).toBe('singer')
		}
	})

	// -------------------------------------------------------------------------
	// Inline commands / comments
	// -------------------------------------------------------------------------

	it('parses an inline command inside a lyric line', () => {
		const doc = parseLyrics('Hello [color red] world')
		expect(doc.errors).toEqual([])
		expect(doc.nodes).toHaveLength(1)
		const node = doc.nodes[0]
		expect(node.type).toBe('lyric')
		if (node.type !== 'lyric') return
		expect(node.text).toBe('Hello  world')
		expect(node.segments.map((s) => s.type)).toEqual(['text', 'command', 'text'])
		const inline = node.segments[1]
		if (inline.type === 'command') {
			expect(inline.name).toBe('color')
			expect(inline.args[0]).toMatchObject({ kind: 'color', value: 'red' })
		}
	})

	it('parses an inline comment inside a lyric line', () => {
		const doc = parseLyrics('Hello world // a note')
		expect(doc.errors).toEqual([])
		const node = doc.nodes[0]
		expect(node.type).toBe('lyric')
		if (node.type !== 'lyric') return
		expect(node.text).toBe('Hello world')
		expect(node.segments.map((s) => s.type)).toEqual(['text', 'inline-comment'])
		const inline = node.segments[1]
		if (inline.type === 'inline-comment') {
			expect(inline.text).toBe('a note')
		}
	})

	it('emits each command on a multi-command non-lyric line as its own top-level node', () => {
		const doc = parseLyrics('[break] [color red]')
		expect(doc.errors).toEqual([])
		expect(doc.nodes).toHaveLength(2)
		expect(doc.nodes[0].type).toBe('command')
		expect(doc.nodes[1].type).toBe('command')
		if (doc.nodes[0].type === 'command') expect(doc.nodes[0].name).toBe('break')
		if (doc.nodes[1].type === 'command') expect(doc.nodes[1].name).toBe('color')
		expect(doc.nodes[0].range.start.line).toBe(1)
		expect(doc.nodes[1].range.start.line).toBe(1)
	})

	it('keeps a trailing inline comment as a separate top-level comment node', () => {
		const doc = parseLyrics('[color red] // change color')
		expect(doc.errors).toEqual([])
		expect(doc.nodes.map((n) => n.type)).toEqual(['command', 'comment'])
	})

	// -------------------------------------------------------------------------
	// Section detection
	// -------------------------------------------------------------------------

	it('treats a lowercase ident-only bracket as a section', () => {
		const doc = parseLyrics('[intro]')
		expect(doc.errors).toEqual([])
		expect(doc.nodes).toHaveLength(1)
		expect(doc.nodes[0].type).toBe('section')
		if (doc.nodes[0].type === 'section') {
			expect(doc.nodes[0].name).toBe('intro')
		}
	})

	it('treats a bracket whose name matches a registered command as a command, not a section', () => {
		const doc = parseLyrics('[singer]')
		// singer requires a name argument — validate elsewhere; the parser
		// itself should still classify this as a command node.
		expect(doc.nodes).toHaveLength(1)
		expect(doc.nodes[0].type).toBe('command')
	})

	it('inline brackets are never sections even when content looks section-like', () => {
		const doc = parseLyrics('Hello [Verse] world')
		// `Verse` inline is a command (which validation will mark as unknown),
		// not a section. Sections must own their line.
		expect(doc.nodes).toHaveLength(1)
		expect(doc.nodes[0].type).toBe('lyric')
		if (doc.nodes[0].type === 'lyric') {
			const cmd = doc.nodes[0].segments.find((s) => s.type === 'command')
			expect(cmd).toBeDefined()
		}
	})

	// -------------------------------------------------------------------------
	// Error recovery
	// -------------------------------------------------------------------------

	it('recovers across newlines so later lines still parse after a syntax error', () => {
		const doc = parseLyrics('[singer\nHello world')
		expect(doc.errors.length).toBeGreaterThanOrEqual(1)
		// Line 2 must still parse cleanly as a lyric line.
		const last = doc.nodes[doc.nodes.length - 1]
		expect(last.type).toBe('lyric')
		if (last.type === 'lyric') {
			expect(last.text).toBe('Hello world')
			expect(last.range.start.line).toBe(2)
		}
	})

	it('recovers from an unterminated string and continues parsing the document', () => {
		const doc = parseLyrics('[singer "Alice]\nHello world')
		expect(doc.errors.some((e) => e.message.includes('Unterminated string'))).toBe(true)
		const last = doc.nodes[doc.nodes.length - 1]
		expect(last.type).toBe('lyric')
		if (last.type === 'lyric') expect(last.text).toBe('Hello world')
	})
})

describe('getLyricLineNumberLabels', () => {
	it('numbers only lyric lines', () => {
		const source = [
			'[Verse 1]',
			'Foo bar baz',
			'Foo bar baz',
			'',
			'[Chorus]',
			'This is the chorus',
		].join('\n')

		const { labels, maxDigits } = getLyricLineNumberLabels(source)

		expect(Array.from(labels.entries())).toEqual([
			[2, '1'],
			[3, '2'],
			[6, '3'],
		])
		expect(maxDigits).toBe(2)
	})
})

// ---------------------------------------------------------------------------
// Validation tests
// ---------------------------------------------------------------------------

describe('validateDocument', () => {
	it('returns no diagnostics for valid commands', () => {
		const doc = parseLyrics('[singer Alice, blue]\n[color red]')
		const diags = validateDocument(doc.nodes)
		expect(diags).toEqual([])
	})

	it('reports unknown commands', () => {
		// A trailing comma forces command interpretation; ident-only brackets are
		// now treated as section headers (see section-detection tests above).
		const doc = parseLyrics('[unknown,]')
		const diags = validateDocument(doc.nodes)
		expect(diags).toHaveLength(1)
		expect(diags[0].code).toBe('unknown-command')
	})

	it('reports missing required arguments', () => {
		const doc = parseLyrics('[color]')
		const diags = validateDocument(doc.nodes)
		expect(diags).toHaveLength(1)
		expect(diags[0].code).toBe('missing-argument')
	})

	it('reports extra arguments', () => {
		const doc = parseLyrics('[color red, blue, green, purple]')
		const diags = validateDocument(doc.nodes)
		const extras = diags.filter((d) => d.code === 'extra-argument')
		expect(extras.length).toBeGreaterThan(0)
	})

	it('reports type mismatches', () => {
		const doc = parseLyrics('[color 42]')
		const diags = validateDocument(doc.nodes)
		expect(diags.some((d) => d.code === 'type-mismatch')).toBe(true)
	})

	it('allows aliases', () => {
		const doc = parseLyrics('[s Alice]\n[c blue]')
		const diags = validateDocument(doc.nodes)
		expect(diags).toEqual([])
	})

	it('does not report on sections or lyrics', () => {
		const doc = parseLyrics('[Verse]\nHello world\n// comment')
		const diags = validateDocument(doc.nodes)
		expect(diags).toEqual([])
	})

	it('validates inline commands inside lyric lines', () => {
		const doc = parseLyrics('Hello [unknown] world')
		const diags = validateDocument(doc.nodes)
		expect(diags.some((d) => d.code === 'unknown-command')).toBe(true)
	})

	it('warns about inline break / batchbreak', () => {
		const doc = parseLyrics('Hello [break] world')
		const diags = validateDocument(doc.nodes)
		const warn = diags.find((d) => d.code === 'break-inside-lyric')
		expect(warn).toBeDefined()
		expect(warn?.severity).toBe('warning')
	})

	it('does not warn about break / batchbreak on their own line', () => {
		const doc = parseLyrics('Hello world\n[break]\nMore lyrics')
		const diags = validateDocument(doc.nodes)
		expect(diags.some((d) => d.code === 'break-inside-lyric')).toBe(false)
	})
})
