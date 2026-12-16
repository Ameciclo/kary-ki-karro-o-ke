import { describe, expect, it } from 'vitest'
import { metadataSuggestions } from './metadata-suggestions'

describe('metadataSuggestions', () => {
	it('suggests metadata and the filename independently', () => {
		expect(
			metadataSuggestions('Artista - Música.mp3', { title: ' Música ', artist: ' Artista ' }),
		).toEqual({
			titles: [
				{ value: 'Música', source: 'metadata' },
				{ value: 'Artista - Música', source: 'filename' },
			],
			artists: [{ value: 'Artista', source: 'metadata' }],
		})
	})
	it('avoids duplicates and blank suggestions', () => {
		expect(metadataSuggestions('Música.flac', { title: ' Música ', artist: ' ' })).toEqual({
			titles: [{ value: 'Música', source: 'metadata' }],
			artists: [],
		})
	})
	it('uses the filename when metadata cannot be read', () => {
		expect(metadataSuggestions('test.mp3').titles).toEqual([{ value: 'test', source: 'filename' }])
	})
})
