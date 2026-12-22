import { describe, expect, it } from 'vitest'
import { convertKleproj, convertKleprojLyrics, getKleprojMediaRefs, parseKleproj } from './kleproj'
import { resolveKleprojMedia } from './kleproj-media'

function encodeQString(value: string): Uint8Array {
	const bytes = new Uint8Array(4 + value.length * 2)
	const view = new DataView(bytes.buffer)
	view.setUint32(0, value.length * 2)
	for (let i = 0; i < value.length; i++) {
		view.setUint16(4 + i * 2, value.charCodeAt(i))
	}
	return bytes
}

function buildKleproj(fields: [number, string][]): Uint8Array {
	const chunks: Uint8Array[] = []
	const count = new Uint8Array(4)
	new DataView(count.buffer).setUint32(0, fields.length)
	chunks.push(count)
	for (const [key, value] of fields) {
		const header = new Uint8Array(8)
		const view = new DataView(header.buffer)
		view.setInt32(0, key)
		view.setUint32(4, value.length * 2)
		chunks.push(header, encodeQString(value).slice(4))
	}
	const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
	const result = new Uint8Array(total)
	let offset = 0
	for (const chunk of chunks) {
		result.set(chunk, offset)
		offset += chunk.length
	}
	return result
}

describe('kleproj parser', () => {
	it('reads QMap<int,QString> fields and validates the signature', () => {
		const bytes = buildKleproj([
			[0, 'BONIFACI'],
			[5, 'I Will Survive'],
			[8, '[00:06.51]First I was afraid[00:07.59]'],
		])
		const data = parseKleproj(bytes)
		expect(data.fields.get(0)).toBe('BONIFACI')
		expect(data.fields.get(5)).toBe('I Will Survive')
		expect(data.fields.get(8)).toBe('[00:06.51]First I was afraid[00:07.59]')
	})

	it('rejects files without the BONIFACI signature', () => {
		const bytes = buildKleproj([[5, 'Sem assinatura']])
		expect(() => parseKleproj(bytes)).toThrow(/assinatura/i)
	})
})

describe('convertKleprojLyrics', () => {
	it('converts LRC2 lines with closed timing into lyric text and timings', () => {
		const result = convertKleprojLyrics(
			[
				'[00:06.51]First I was afraid[00:07.59]',
				'[00:07.59]I was petrified[00:09.00]',
				'',
				'[00:10.00]Kept thinking[00:12.00]',
			].join('\n'),
			2,
		)

		expect(result.lyrics).toBe('First I was afraid\nI was petrified\n\nKept thinking')
		expect(result.timing).toHaveLength(3)
		expect(result.timing[0]).toMatchObject({ lineIndex: 1, start: 6.51, duration: 1.08 })
		expect(result.timing[1]).toMatchObject({ lineIndex: 2, start: 7.59, duration: 1.41 })
		expect(result.timing[2]).toMatchObject({ lineIndex: 3, start: 10, duration: 2 })
	})

	it('handles LRC1 leading tags and strips special tags', () => {
		const result = convertKleprojLyrics('[00:02.00]Uma {teste} linha\n[00:04.50]Outra linha', 1)
		expect(result.lyrics).toBe('Uma linha\nOutra linha')
		expect(result.timing).toHaveLength(2)
		expect(result.timing[0].start).toBe(2)
		expect(result.timing[0].duration).toBe(2.5)
		expect(result.timing[1].start).toBe(4.5)
	})

	it('merges wrapped lines and ignores special-tag-only timing lines', () => {
		const result = convertKleprojLyrics(
			[
				'[00:00.0]{ IMAGE=C:/old/bg.jpg }[00:00.0]',
				'[00:01.00]é ',
				'continua[00:03.00]',
				'[00:04.00]Fim[00:05.00]',
			].join('\n'),
			2,
		)
		expect(result.lyrics).toBe('é continua\nFim')
		expect(result.timing).toEqual([
			{ lineIndex: 1, start: 1, duration: 2, wordTimings: [] },
			{ lineIndex: 2, start: 4, duration: 1, wordTimings: [] },
		])
		expect(result.warnings).toEqual([])
	})
})

describe('convertKleproj', () => {
	it('builds a Project and attaches referenced media', () => {
		const bytes = buildKleproj([
			[0, 'BONIFACI'],
			[2, 'C:\\musicas\\song.mp3'],
			[4, '2'],
			[5, 'Song Title'],
			[6, 'Original Artist'],
			[8, '[00:01.00]Hello[00:02.00]'],
			[40, 'Parody Author'],
			[42, 'karlyriceditor'],
			[43, '4.0'],
		])
		const data = parseKleproj(bytes)
		const media = new Map([['song.mp3', new Uint8Array([1, 2, 3])]])
		const result = convertKleproj(data, media)

		expect(result.project.metadata.title).toBe('Song Title')
		expect(result.project.metadata.artist).toBe('Original Artist')
		expect(result.project.metadata.creator).toBe('Parody Author')
		expect(result.project.metadata.source).toContain('karlyriceditor')
		expect(result.project.lyrics).toBe('Hello')
		expect(result.project.timing).toHaveLength(1)
		expect(result.project.audio).toHaveLength(1)
		expect(result.project.audio[0].path).toBe('song.mp3')
		expect(result.files.get('song.mp3')).toEqual(new Uint8Array([1, 2, 3]))
		expect(result.warnings).toHaveLength(0)
	})

	it('warns when referenced media is missing', () => {
		const data = parseKleproj(
			buildKleproj([
				[0, 'BONIFACI'],
				[2, 'missing.mp3'],
				[5, 'Título'],
			]),
		)
		const result = convertKleproj(data)
		expect(result.warnings.join(' ')).toContain('missing.mp3')
		expect(result.project.audio).toHaveLength(0)
	})

	it('uses CDG appearance fields, lyric image events and media aliases', () => {
		const data = parseKleproj(
			buildKleproj([
				[0, 'BONIFACI'],
				[2, 'Z:/old/song-old.mp3'],
				[5, 'Título'],
				[8, '[00:00.0]{ IMAGE=C:/old/bg-old.jpg }[00:00.0]\n[00:01.00]Oi[00:02.00]'],
				[58, 'black'],
				[60, '#c000c0'],
				[61, '#00c0c0'],
				[62, 'Droid Sans'],
			]),
		)
		expect(getKleprojMediaRefs(data)).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ kind: 'image', source: 'lyric', basename: 'bg-old.jpg' }),
			]),
		)
		const media = new Map<string, Uint8Array>([
			['song-new.mp3', new Uint8Array([1])],
			['bg-new.jpg', new Uint8Array([2])],
		])
		const result = convertKleproj(data, media, undefined, {
			mediaAliases: new Map([
				['song-old.mp3', 'song-new.mp3'],
				['bg-old.jpg', 'bg-new.jpg'],
			]),
		})
		expect(result.project.audio[0].path).toBe('song-new.mp3')
		expect(result.project.layers.find((layer) => layer.kind === 'image')).toMatchObject({
			path: 'bg-new.jpg',
		})
		expect(result.project.style).toMatchObject({
			fontFamily: 'Droid Sans',
			textColor: '#00c0c0',
			darkTextColor: '#c000c0',
		})
		expect(result.project.layers.find((layer) => layer.kind === 'color')).toMatchObject({
			color: 'black',
		})
		expect(result.warnings).toEqual([])
	})

	it('uses a title-matched cover when the referenced image is unavailable', () => {
		const data = parseKleproj(
			buildKleproj([
				[0, 'BONIFACI'],
				[5, 'Título'],
				[8, '[00:00.0]{ IMAGE=C:/old/missing.jpg }[00:00.0]\n[00:01.00]Oi[00:02.00]'],
			]),
		)
		const media = new Map([['cover.png', new Uint8Array([9])]])
		const result = convertKleproj(data, media, undefined, { cover: 'cover.png' })
		expect(result.project.layers.filter((layer) => layer.kind === 'image')).toEqual([
			expect.objectContaining({ path: 'cover.png' }),
		])
		expect(result.files.get('cover.png')).toEqual(new Uint8Array([9]))
		expect(result.warnings).toEqual([])
	})
})

describe('resolveKleprojMedia', () => {
	it('matches renamed audio and cover by title, ignoring thumbnails', () => {
		const data = parseKleproj(
			buildKleproj([
				[0, 'BONIFACI'],
				[2, 'Z:/old/Magníficos   Me Usa Karaokê.m4a'],
				[5, 'O Meu IPVA'],
				[8, '[00:01.00]Oi[00:02.00]'],
			]),
		)
		const aux = new Map<string, string>([
			['Me Usa (Karaokê).mp3', 'audio-path'],
			['Me Usa Pedalando (Karaokê).mp3', 'other-audio'],
			['I want it that way - Meu IPVA.png', 'cover-path'],
			['I want it that way - Meu IPVA.png_thumb.jpg', 'thumb-path'],
			['Is this love - Meu guia.png', 'other-cover'],
		])
		const resolved = resolveKleprojMedia(data, aux)
		expect(resolved.media.get('Me Usa (Karaokê).mp3')).toBe('audio-path')
		expect(resolved.cover).toBe('I want it that way - Meu IPVA.png')
		expect(resolved.media.get('I want it that way - Meu IPVA.png')).toBe('cover-path')
		expect(resolved.aliases.get('magníficos   me usa karaokê.m4a')).toBe('Me Usa (Karaokê).mp3')
		expect(resolved.matches.map((match) => match.source)).toEqual(
			expect.arrayContaining(['reference', 'cover']),
		)
	})
})
