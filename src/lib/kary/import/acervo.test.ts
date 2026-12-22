import { describe, expect, it } from 'vitest'
import {
	acervoEntryToProject,
	acervoSourceId,
	applyAcervoEntryToProject,
	findAcervoAsset,
	parseAcervoEntries,
} from './acervo'

describe('parseAcervoEntries', () => {
	it('parses catalog.json entries', () => {
		const entries = parseAcervoEntries(
			JSON.stringify({
				version: 1,
				entries: [
					{
						catalogId: 'i-will-survive',
						title: 'Eu vou sobreviver',
						slug: 'i-will-survive',
						originalTitle: 'I Will Survive',
						originalArtist: 'Gloria Gaynor',
						authors: 'Autor da paródia',
						lyrics: 'Linha 1\nLinha 2',
						assets: [{ type: 'instrumental', path: 'assets/audio.mp3' }],
					},
				],
			}),
		)

		expect(entries).toHaveLength(1)
		expect(entries[0].title).toBe('Eu vou sobreviver')
		expect(entries[0].originalTitle).toBe('I Will Survive')
		expect(entries[0].assets?.[0].path).toBe('assets/audio.mp3')
		expect(acervoSourceId(entries[0])).toBe('acervo:i-will-survive')
	})

	it('parses a single metadata.json document and skips invalid entries', () => {
		const entries = parseAcervoEntries(
			JSON.stringify({ catalogId: 'x', title: 'Paródia', slug: 'parodia' }),
		)
		expect(entries).toHaveLength(1)
		expect(entries[0].slug).toBe('parodia')

		const arrayEntries = parseAcervoEntries(
			JSON.stringify([{ title: 'A' }, { slug: 'sem-titulo' }, 'invalido']),
		)
		expect(arrayEntries.map((entry) => entry.title)).toEqual(['A'])
	})

	it('rejects invalid JSON and unrelated documents', () => {
		expect(() => parseAcervoEntries('{')).toThrow(/JSON inválido/)
		expect(() => parseAcervoEntries('{"foo":"bar"}')).toThrow(/não reconhecido/)
	})
})

describe('findAcervoAsset', () => {
	it('prefers asset types in the requested order and requires a path', () => {
		const asset = findAcervoAsset(
			{
				title: 'Paródia',
				assets: [
					{ type: 'sung_audio', path: 'sung.mp3' },
					{ type: 'instrumental', url: 'https://example.com/only-link.mp3' },
					{ type: 'instrumental', path: 'inst.mp3' },
				],
			},
			['instrumental', 'sung_audio'],
		)
		expect(asset?.path).toBe('inst.mp3')
	})
})

describe('acervoEntryToProject', () => {
	it('maps original/parody metadata and extras into a Kary project', () => {
		const entry = {
			catalogId: 'song',
			title: 'Título da paródia',
			originalTitle: 'Original Title',
			originalArtist: 'Original Artist',
			authors: 'Parodeiro',
			lyrics: 'letra do acervo',
		}
		const project = acervoEntryToProject(entry, {
			lyrics: 'letra com timing',
			timing: [{ lineIndex: 1, start: 1.5, wordTimings: [] }],
			audio: { path: 'audio.mp3', name: 'audio.mp3' },
			cover: { path: 'cover.png', name: 'cover.png' },
		})

		expect(project.metadata.title).toBe('Original Title')
		expect(project.metadata.parodyTitle).toBe('Título da paródia')
		expect(project.metadata.artist).toBe('Original Artist')
		expect(project.metadata.parodyArtist).toBe('Parodeiro')
		expect(project.metadata.creator).toBe('Parodeiro')
		expect(project.metadata.source).toBe('acervo:song')
		expect(project.lyrics).toBe('letra com timing')
		expect(project.timing).toHaveLength(1)
		expect(project.audio[0].path).toBe('audio.mp3')
		expect(project.layers.some((layer) => layer.kind === 'image')).toBe(true)
	})

	it('falls back to the parody title when the original title is missing', () => {
		const project = acervoEntryToProject({ title: 'Só paródia', lyrics: 'Oi' })
		expect(project.metadata.title).toBe('Só paródia')
		expect(project.lyrics).toBe('Oi')
		expect(project.audio).toHaveLength(0)
	})
})

describe('applyAcervoEntryToProject', () => {
	it('enriches a ready-made project with metadata and available extras', () => {
		const entry = {
			catalogId: 'song',
			title: 'Paródia',
			originalTitle: 'Original',
			originalArtist: 'Artist',
			authors: 'Autor',
		}
		const project = acervoEntryToProject({ title: 'Projeto existente', lyrics: 'letra' })
		applyAcervoEntryToProject(project, entry, {
			lyrics: 'letra do LRC',
			timing: [{ lineIndex: 1, start: 1, wordTimings: [] }],
			audio: { path: 'gravacao.mp3', name: 'gravacao.mp3' },
			cover: { path: 'cover.webp', name: 'cover.webp' },
		})

		expect(project.metadata).toMatchObject({
			title: 'Original',
			parodyTitle: 'Paródia',
			artist: 'Artist',
			creator: 'Autor',
			parodyArtist: 'Autor',
			source: 'acervo:song',
		})
		expect(project.audio).toEqual([
			{ kind: 'audio', path: 'gravacao.mp3', name: 'gravacao.mp3', volume: 1, enabled: true },
		])
		expect(project.layers.some((layer) => layer.kind === 'image')).toBe(true)
		expect(project.lyrics).toBe('letra')
		expect(project.timing).toHaveLength(1)
	})

	it('does not overwrite audio or cover already present in the project', () => {
		const project = acervoEntryToProject({ title: 'Paródia' })
		project.audio.push({
			kind: 'audio',
			path: 'existente.mp3',
			name: 'existente.mp3',
			volume: 1,
			enabled: true,
		})
		project.layers.push({
			kind: 'image',
			path: 'existente.png',
			name: 'existente.png',
			enabled: true,
			opacity: 1,
			scale: 1,
			x: 0,
			y: 0,
			rotation: 0,
		})
		applyAcervoEntryToProject(
			project,
			{ title: 'Paródia' },
			{
				audio: { path: 'novo.mp3', name: 'novo.mp3' },
				cover: { path: 'novo.webp', name: 'novo.webp' },
			},
		)
		expect(project.audio.map((entry) => entry.path)).toEqual(['existente.mp3'])
		expect(
			project.layers.filter((layer) => layer.kind === 'image').map((layer) => layer.path),
		).toEqual(['existente.png'])
	})
})
