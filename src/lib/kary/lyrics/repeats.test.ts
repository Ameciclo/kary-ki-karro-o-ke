import { describe, expect, it } from 'vitest'
import { expandRepeats } from './repeats'

describe('expandRepeats', () => {
	it('expands a [Refrão 2x] header into two full blocks', () => {
		const input = '[Refrão 2x]\npedala pedala\nchega no fim\n\n[Verse]\nagora outra parte'
		const result = expandRepeats(input)

		expect(result.headers).toBe(1)
		expect(result.lines).toBe(0)
		expect(result.text).toBe(
			[
				'[Refrão]',
				'pedala pedala',
				'chega no fim',
				'[Refrão]',
				'pedala pedala',
				'chega no fim',
				'',
				'[Verse]',
				'agora outra parte',
			].join('\n'),
		)
	})

	it('stops the block at the next bracket line', () => {
		const input = '[Chorus 3x]\nna na na\n[Verse]\nrest'
		const result = expandRepeats(input)

		expect(result.headers).toBe(1)
		expect(result.text).toBe(
			[
				'[Chorus]',
				'na na na',
				'[Chorus]',
				'na na na',
				'[Chorus]',
				'na na na',
				'[Verse]',
				'rest',
			].join('\n'),
		)
	})

	it('expands a (2x) line suffix into two lines', () => {
		const result = expandRepeats('vou de bike (2x)')

		expect(result.lines).toBe(1)
		expect(result.text).toBe('vou de bike\nvou de bike')
	})

	it('passes plain content and unknown brackets through untouched', () => {
		const input = '[Verse]\nlinha normal\n[interlude]\n[Chorus]\nfim'
		const result = expandRepeats(input)

		expect(result.headers).toBe(0)
		expect(result.lines).toBe(0)
		expect(result.text).toBe(input)
	})

	it('handles an Nx header with an empty block', () => {
		const result = expandRepeats('[Refrão 2x]\n\nverso')

		expect(result.headers).toBe(1)
		expect(result.text).toBe('[Refrão]\n[Refrão]\n\nverso')
	})
})
