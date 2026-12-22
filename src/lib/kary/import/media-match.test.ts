import { describe, expect, it } from 'vitest'
import {
	basenameFromMediaPath,
	matchCoverByTitle,
	matchMediaRef,
	mediaKindOfFileName,
} from './media-match'

describe('media kind and path helpers', () => {
	it('detects media kinds and strips Windows paths / STARTFRAME', () => {
		expect(mediaKindOfFileName('song.MP3')).toBe('audio')
		expect(mediaKindOfFileName('cover.png')).toBe('image')
		expect(mediaKindOfFileName('clip.mp4')).toBe('video')
		expect(mediaKindOfFileName('notes.txt')).toBeNull()
		expect(basenameFromMediaPath('C:\\old\\folder\\bg.jpg')).toBe('bg.jpg')
		expect(basenameFromMediaPath('Z:/videos/clip.mp4;STARTFRAME=123')).toBe('clip.mp4')
	})
})

describe('matchMediaRef', () => {
	const audio = [
		{ name: 'Me Usa (Karaokê).mp3', value: 'me-usa-karaoke' },
		{ name: 'Me Usa Pedalando (Karaokê).mp3', value: 'me-usa-pedalando' },
		{
			name: 'Backstreet_Boys_I_Want_It_That_Way_Official_HD_Video_accompaniment.m4a',
			value: 'backstreet',
		},
		{ name: 'Alceu_Valença_Agalopado_1977_accompaniment_A_major_83bpm_447hz.m4a', value: 'alceu' },
		{ name: 'À Palo Seco (Karaokê).mp3', value: 'palo-mp3' },
		{ name: 'À PALO SECO - BELCHIOR     KARAOKÊ.m4a', value: 'palo-m4a' },
	]

	it('prefers exact filenames over normalized/fuzzy candidates', () => {
		const exact = matchMediaRef('Z:/old/À PALO SECO - BELCHIOR     KARAOKÊ.m4a', audio, 'audio')
		expect(exact?.value).toBe('palo-m4a')
		expect(exact?.reason).toBe('exact')

		const normalized = matchMediaRef(
			'Z:/old/Alceu Valença - Agalopado (1977)-accompaniment-A major-83bpm-447hz.m4a',
			audio,
			'audio',
		)
		expect(normalized?.value).toBe('alceu')
		expect(normalized?.reason).toBe('normalized')
	})

	it('fuzzy matches renamed accompaniment tracks and prefers the clearer winner', () => {
		const meUsa = matchMediaRef('Z:/old/Magníficos   Me Usa Karaokê.m4a', audio, 'audio')
		expect(meUsa?.value).toBe('me-usa-karaoke')
		expect(meUsa?.reason).toBe('fuzzy')
		expect(meUsa?.score).toBeGreaterThan(0.9)

		const backstreet = matchMediaRef(
			'Z:/old/Backstreet Boys - I Want It That Way (Official HD Video)-accompaniment-A major-99bpm-439hz.m4a',
			audio,
			'audio',
		)
		expect(backstreet?.value).toBe('backstreet')
		expect(backstreet?.reason).toBe('fuzzy')
	})

	it('returns null when candidates are too weak or ambiguous', () => {
		expect(matchMediaRef('Z:/old/Completely Different Song.m4a', audio, 'audio')).toBeNull()
		const ambiguous = [
			{ name: 'Tema A Karaoke.mp3', value: 'a' },
			{ name: 'Tema B Karaoke.mp3', value: 'b' },
		]
		expect(matchMediaRef('Z:/old/Tema Karaoke.mp3', ambiguous, 'audio')).toBeNull()
	})
})

describe('matchCoverByTitle', () => {
	const covers = [
		{ name: 'I want it that way - Meu IPVA.png', value: 'ipva' },
		{ name: 'Meu casamento - Tô atrasado.png', value: 'casamento' },
		{ name: 'Is this love - Meu guia.png', value: 'guia' },
		{ name: 'Até o fim - Caí do Selim.png', value: 'ate' },
		{ name: 'Estrelar - Pedalar.png', value: 'estrelar' },
		{ name: 'Bella Ciao - Não leve a mal.png', value: 'bella' },
		{ name: 'I saw you saying - # Eu não te vi.png', value: 'saw' },
		{ name: 'Pedalar - Estrelar - Kikarrookê.png_thumb.jpg', value: 'thumb' },
	]

	it('matches by title segment, including accents and fuzzy spelling', () => {
		expect(matchCoverByTitle('O Meu IPVA', covers)?.value).toBe('ipva')
		expect(matchCoverByTitle('MEU CASAMENTO - KILOUCURA', covers)?.value).toBe('casamento')
		expect(matchCoverByTitle('Pedalar (Estelar)', covers)?.value).toBe('estrelar')
		expect(matchCoverByTitle('Não Leve a Mal - Bella Ciao', covers)?.value).toBe('bella')
	})

	it('does not force a weak or unrelated match', () => {
		expect(matchCoverByTitle('Caí na Vala - Dormi Na Praça (1994)', covers)).toBeNull()
		expect(matchCoverByTitle('Menina, Amanhã de Manhã', covers)).toBeNull()
		expect(matchCoverByTitle('Não Leve a Mal - Bella Ciao', covers)?.value).not.toBe('saw')
	})
})
