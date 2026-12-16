import { describe, expect, it, vi } from 'vitest'
import type { PluginContext } from '../types'
import { importLyricsFilePlugin } from './import-file'
import { lrclibPlugin } from './lrclib'

function context() {
	return { activeLyrics: 'original', applyLyrics: vi.fn() } as unknown as PluginContext
}

describe('lyrics import confirmation', () => {
	it('does not replace lyrics from a file until confirmed', async () => {
		const ctx = context()
		const file = { name: 'letra.txt', type: 'text/plain', text: async () => 'Letra nova' } as File
		const result = await importLyricsFilePlugin.run({}, ctx, file)
		expect(ctx.applyLyrics).not.toHaveBeenCalled()
		expect(result.kind).toBe('options')
		if (result.kind !== 'options') return
		await importLyricsFilePlugin.choose!(result.options[0], ctx)
		expect(ctx.applyLyrics).toHaveBeenCalledWith('original', 'Letra nova', undefined)
	})

	it('previews an LRCLIB result before applying', async () => {
		const ctx = context()
		const result = await lrclibPlugin.choose!(
			{
				id: 'result',
				title: 'Song',
				data: { id: 42, plainLyrics: 'Letra encontrada' },
			},
			ctx,
		)
		expect(ctx.applyLyrics).not.toHaveBeenCalled()
		expect(result.kind).toBe('options')
		if (result.kind !== 'options') return
		await lrclibPlugin.choose!(result.options[0], ctx)
		expect(ctx.applyLyrics).toHaveBeenCalledWith(
			'original',
			'Letra encontrada',
			undefined,
			'https://lrclib.net/api/get/42',
		)
	})
})
