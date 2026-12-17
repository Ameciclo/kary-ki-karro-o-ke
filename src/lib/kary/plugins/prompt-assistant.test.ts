import { describe, expect, it } from 'vitest'
import { buildPrompt, defaultTemplate, makeAssistantUrl, providers } from './prompt-assistant'

describe('prompt assistants', () => {
	it('includes only selected non-empty sections', () => {
		expect(
			buildPrompt('Instructions', [
				{ label: 'Original', value: 'private lyrics', include: false },
				{ label: 'Parody', value: 'my words', include: true },
				{ label: 'Empty', value: '  ', include: true },
			]),
		).toBe('Instructions\n\nParody:\nmy words')
	})

	it('encodes special characters in the prompt', () => {
		const result = makeAssistantUrl(providers.chatgpt.url, 'Olá & música?\n🎵')
		expect(new URL(result.url).searchParams.get('q')).toBe('Olá & música?\n🎵')
		expect(result.prefilled).toBe(true)
	})

	it('supports websites without prefill and rejects unsafe protocols', () => {
		expect(makeAssistantUrl(providers.gemini.url, 'x').prefilled).toBe(false)
		expect(() => makeAssistantUrl('javascript:alert(1)', 'x')).toThrow()
	})

	it('provides separate language and style templates', () => {
		expect(defaultTemplate('image', 'pt', 'poster')).not.toBe(
			defaultTemplate('image', 'pt', 'comics'),
		)
		expect(defaultTemplate('parody', 'en', 'poster')).not.toBe(
			defaultTemplate('parody', 'pt', 'poster'),
		)
	})
})
