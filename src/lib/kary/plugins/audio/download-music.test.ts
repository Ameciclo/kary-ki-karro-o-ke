import { describe, expect, it, vi } from 'vitest'
import { downloadMusicPlugin } from './download-music'
import type { PluginContext } from '../types'

describe('download search results', () => {
	it('exposes the original URL without starting a download', async () => {
		const runService = vi.fn()
		const ctx = {
			serviceCapabilities: async () => ({ services: [{ id: 'download' }] }),
			downloadSearch: async () => [
				{ title: 'Música', channel: 'Artista', url: 'https://example.com/watch' },
			],
			runService,
		} as unknown as PluginContext
		const result = await downloadMusicPlugin.run({ name: 'música' }, ctx)
		expect(result.kind).toBe('options')
		if (result.kind === 'options')
			expect(result.options[0].sourceUrl).toBe('https://example.com/watch')
		expect(runService).not.toHaveBeenCalled()
	})
})
