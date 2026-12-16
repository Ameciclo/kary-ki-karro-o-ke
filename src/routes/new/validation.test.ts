import { describe, expect, it } from 'vitest'
import { canCreateProject } from './validation'

describe('canCreateProject', () => {
	it('allows creating without media when title and artist are provided', () => {
		expect(canCreateProject('Música', 'Artista', false)).toBe(true)
	})
	it('requires nonblank title and artist and waits for ongoing work', () => {
		expect(canCreateProject(' ', 'Artista', false)).toBe(false)
		expect(canCreateProject('Música', '', false)).toBe(false)
		expect(canCreateProject('Música', 'Artista', true)).toBe(false)
	})
})
