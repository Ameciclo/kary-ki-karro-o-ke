import { describe, expect, it } from 'vitest'
import { audioChoices, resolveAudio, suggestedAudio } from './shared'
import type { AudioEntry, Project } from '../../kary'

function track(path: string, name: string, enabled = true): AudioEntry {
	return { kind: 'audio', path, name, volume: 1, enabled }
}

const project = { audio: [] } as unknown as Project

describe('audio selection', () => {
	it('suggests isolated vocals when present', () => {
		const p = {
			...project,
			audio: [
				track('a.mp3', 'original'),
				track('v.wav', 'Voz isolada'),
				track('i.wav', 'Instrumental'),
			],
		}
		expect(suggestedAudio(p)?.name).toBe('Voz isolada')
	})

	it('falls back to the first enabled track', () => {
		const p = {
			...project,
			audio: [track('a.mp3', 'original', false), track('b.mp3', 'outra', true)],
		}
		expect(suggestedAudio(p)?.path).toBe('b.mp3')
	})

	it('respects the user pick over the suggestion', () => {
		const p = {
			...project,
			audio: [track('a.mp3', 'original'), track('v.wav', 'Voz isolada')],
		}
		expect(resolveAudio(p, 'a.mp3')?.path).toBe('a.mp3')
		// pick inválido → sugestão
		expect(resolveAudio(p, 'não-existe')?.path).toBe('v.wav')
	})

	it('labels disabled tracks in the choices', () => {
		const p = {
			...project,
			audio: [track('a.mp3', 'original', false), track('v.wav', 'Voz isolada')],
		}
		const choices = audioChoices(p)
		expect(choices[0].label).toContain('(desativada)')
		expect(choices).toHaveLength(2)
	})
})
