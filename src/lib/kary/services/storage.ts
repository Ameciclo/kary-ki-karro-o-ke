/**
 * Server registry persistence (localStorage) — the editor-side half of the
 * shared connection infrastructure. Keeps the list of registered servers, the
 * global default and the per-service defaults. Pure data, no Svelte.
 */

import type { ServiceServer } from './types'

const KEY = 'ki-karro-oke:servers'

/** True when a localStorage-like store exists (browser and jsdom tests). */
function hasLocalStorage(): boolean {
	try {
		return typeof localStorage !== 'undefined'
	} catch {
		return false
	}
}

export interface ServiceRegistry {
	servers: ServiceServer[]
	/** Server id used when a service has no specific default. */
	defaultServerId: string | null
	/** Service id → server id (e.g. { separate: "srv-2" }). */
	serviceDefaults: Record<string, string>
}

export function emptyRegistry(): ServiceRegistry {
	return { servers: [], defaultServerId: null, serviceDefaults: {} }
}

function sanitizeServer(raw: unknown): ServiceServer | null {
	if (typeof raw !== 'object' || raw === null) return null
	const candidate = raw as Record<string, unknown>
	if (typeof candidate.id !== 'string' || typeof candidate.name !== 'string') return null
	if (typeof candidate.url !== 'string' || !candidate.url.trim()) return null
	return {
		id: candidate.id,
		name: candidate.name,
		url: candidate.url,
		...(typeof candidate.token === 'string' && candidate.token ? { token: candidate.token } : {}),
	}
}

export function loadServiceRegistry(): ServiceRegistry {
	if (!hasLocalStorage()) return emptyRegistry()
	try {
		const raw = localStorage.getItem(KEY)
		if (!raw) return emptyRegistry()
		const parsed = JSON.parse(raw) as Record<string, unknown>
		const servers = Array.isArray(parsed.servers)
			? parsed.servers.map(sanitizeServer).filter((s): s is ServiceServer => s != null)
			: []
		const serviceDefaults: Record<string, string> = {}
		if (typeof parsed.serviceDefaults === 'object' && parsed.serviceDefaults !== null) {
			for (const [key, value] of Object.entries(parsed.serviceDefaults)) {
				if (typeof value === 'string') serviceDefaults[key] = value
			}
		}
		const defaultServerId =
			typeof parsed.defaultServerId === 'string' ? parsed.defaultServerId : null

		// Drop dangling references (removed servers).
		const ids = new Set(servers.map((s) => s.id))
		const keptServiceDefaults: Record<string, string> = {}
		for (const [serviceId, serverId] of Object.entries(serviceDefaults)) {
			if (ids.has(serverId)) keptServiceDefaults[serviceId] = serverId
		}
		return {
			servers,
			defaultServerId: defaultServerId != null && ids.has(defaultServerId) ? defaultServerId : null,
			serviceDefaults: keptServiceDefaults,
		}
	} catch {
		return emptyRegistry()
	}
}

export function saveServiceRegistry(registry: ServiceRegistry): void {
	if (!hasLocalStorage()) return
	localStorage.setItem(KEY, JSON.stringify(registry))
}
