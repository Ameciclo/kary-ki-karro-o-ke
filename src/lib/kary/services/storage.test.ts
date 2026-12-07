import { beforeEach, describe, expect, it } from 'vitest'
import { emptyRegistry, loadServiceRegistry, saveServiceRegistry } from './storage'

const KEY = 'ki-karro-oke:servers'

beforeEach(() => {
	localStorage.clear()
})

describe('service registry storage', () => {
	it('round-trips servers, default and per-service defaults', () => {
		saveServiceRegistry({
			servers: [
				{ id: 'a', name: 'Local', url: 'http://localhost:8000' },
				{ id: 'b', name: 'Ameciclo', url: 'https://ameciclo.example', token: 't' },
			],
			defaultServerId: 'a',
			serviceDefaults: { separate: 'b' },
		})

		const loaded = loadServiceRegistry()
		expect(loaded.servers).toHaveLength(2)
		expect(loaded.defaultServerId).toBe('a')
		expect(loaded.serviceDefaults.separate).toBe('b')
		expect(loaded.servers[1].token).toBe('t')
		expect(loaded.servers[0].token).toBeUndefined()
	})

	it('drops dangling defaults when servers are removed', () => {
		saveServiceRegistry({
			servers: [{ id: 'a', name: 'Local', url: 'http://localhost:8000' }],
			defaultServerId: 'removed',
			serviceDefaults: { separate: 'removed', align: 'a' },
		})

		const loaded = loadServiceRegistry()
		expect(loaded.defaultServerId).toBeNull()
		expect(loaded.serviceDefaults).toEqual({ align: 'a' })
	})

	it('falls back to an empty registry on corrupt or missing data', () => {
		expect(loadServiceRegistry()).toEqual(emptyRegistry())

		localStorage.setItem(KEY, '{not json')
		expect(loadServiceRegistry().servers).toEqual([])

		localStorage.setItem(
			KEY,
			JSON.stringify({ servers: [{ id: 1, name: 2, url: null }, 'junk'], defaultServerId: 'x' }),
		)
		const loaded = loadServiceRegistry()
		expect(loaded.servers).toEqual([])
		expect(loaded.defaultServerId).toBeNull()
	})
})
