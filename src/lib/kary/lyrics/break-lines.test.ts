import { describe, expect, it } from 'vitest'
import { breakLongLines } from './break-lines'

describe('breakLongLines', () => {
	it('splits a long line at the comma closest to the middle', () => {
		const line = 'Diga seu doutor novidades, já faz tempo que eu espero mais chamada do senhor.'
		const { text, broken } = breakLongLines(line, { maxChars: 46 })

		expect(broken).toBe(1)
		expect(text).toBe(
			'Diga seu doutor novidades,\njá faz tempo que eu espero mais chamada do senhor.',
		)
	})

	it('breaks repeatedly when both halves are still too long', () => {
		const line = 'a, b, c, d, e, f, g, h, i, j, k, l, m, n, o, p, q, r, s, t, u, v, w, x'
		const { text, broken } = breakLongLines(line, { maxChars: 30 })

		expect(broken).toBe(1)
		const pieces = text.split('\n')
		expect(pieces.length).toBeGreaterThan(2)
		for (const piece of pieces) expect(piece.length).toBeLessThanOrEqual(30)
	})

	it('keeps punctuation attached to the left piece', () => {
		const { text } = breakLongLines('primeira parte, e uma segunda parte bem mais comprida', {
			maxChars: 20,
		})
		expect(text.split('\n')[0].endsWith(',')).toBe(true)
		expect(text.split('\n')[1].startsWith('e')).toBe(true)
	})

	it('leaves lines without punctuation untouched', () => {
		const line = 'sem nenhuma pontuacao para poder quebrar essa linha comprida'
		const { text, broken } = breakLongLines(line, { maxChars: 30 })
		expect(broken).toBe(0)
		expect(text).toBe(line)
	})

	it('preserves headers, comments and short lines', () => {
		const input = '[Refrão]\nlinha curta\n// nota\n\nlinha normal'
		const { text, broken } = breakLongLines(input)
		expect(broken).toBe(0)
		expect(text).toBe(input)
	})

	it('processes a whole document, breaking only the long ones', () => {
		const input = [
			'linha curtinha aqui',
			'uma linha bem comprida com virgula, que precisa ser quebrada de verdade',
			'outra curta',
		].join('\n')
		const { text, broken } = breakLongLines(input, { maxChars: 46 })
		expect(broken).toBe(1)
		expect(text.split('\n').length).toBe(4)
	})
})
