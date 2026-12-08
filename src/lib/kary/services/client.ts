/**
 * HTTP client for ki-karro-oke-server.
 *
 * Pure fetch wrappers — no Svelte, no DOM beyond fetch/FormData — so the whole
 * client is unit-testable with a mocked fetch. The REST contract:
 *
 *   GET    /capabilities              → ServerCapabilities
 *   POST   /jobs                      (multipart) → { jobId, reused }
 *   GET    /jobs                      → JobInfo[]
 *   GET    /jobs/:id                  → JobInfo
 *   DELETE /jobs/:id                  → cancel
 *   GET    /jobs/:id/files/:name      → bytes
 *
 * The hash header/form field lets the server skip reprocessing files it has
 * already seen. Progress is polled (simple, works everywhere); the server
 * may also offer SSE later without changing this client.
 */

import type {
	CreateJobRequest,
	CreateJobResult,
	DownloadSearchResult,
	JobInfo,
	ServerCapabilities,
	ServiceServer,
} from './types'
import { isTerminal } from './types'

function baseUrl(server: ServiceServer): string {
	return server.url.trim().replace(/\/+$/, '')
}

function authHeaders(server: ServiceServer): Record<string, string> {
	return server.token ? { Authorization: `Bearer ${server.token}` } : {}
}

async function requestJson<T>(server: ServiceServer, path: string, init?: RequestInit): Promise<T> {
	const res = await fetch(`${baseUrl(server)}${path}`, {
		...init,
		headers: { ...authHeaders(server), ...(init?.headers ?? {}) },
	})
	if (!res.ok) throw new Error(await errorMessage(res))
	return (await res.json()) as T
}

/** Human-friendly error: prefers the server's `detail` over a bare status. */
async function errorMessage(res: Response): Promise<string> {
	try {
		const body = (await res.json()) as { detail?: unknown }
		if (typeof body?.detail === 'string') return `HTTP ${res.status}: ${body.detail}`
	} catch {
		/* corpo não-JSON */
	}
	return `HTTP ${res.status} ${res.statusText}`.trim()
}

/** Search downloadable sources by term (yt-dlp ytsearch, no download). */
export async function searchSources(
	server: ServiceServer,
	query: string,
): Promise<DownloadSearchResult[]> {
	const res = await fetch(`${baseUrl(server)}/search?q=${encodeURIComponent(query)}`, {
		headers: authHeaders(server),
	})
	if (!res.ok) throw new Error(await errorMessage(res))
	const data = (await res.json()) as { results?: DownloadSearchResult[] }
	return data.results ?? []
}

export async function fetchCapabilities(
	server: ServiceServer,
	options: { timeoutMs?: number } = {},
): Promise<ServerCapabilities> {
	const controller = new AbortController()
	const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 6000)
	try {
		const res = await fetch(`${baseUrl(server)}/capabilities`, {
			headers: authHeaders(server),
			signal: controller.signal,
		})
		if (!res.ok) throw new Error(await errorMessage(res))
		return (await res.json()) as ServerCapabilities
	} finally {
		clearTimeout(timer)
	}
}

export interface ServerTestResult {
	ok: boolean
	/** Round-trip latency in ms, when ok. */
	latencyMs?: number
	capabilities?: ServerCapabilities
	error?: string
}

export async function testServer(server: ServiceServer): Promise<ServerTestResult> {
	const started = performance.now()
	try {
		const capabilities = await fetchCapabilities(server)
		return { ok: true, latencyMs: Math.round(performance.now() - started), capabilities }
	} catch (error) {
		return { ok: false, error: error instanceof Error ? error.message : String(error) }
	}
}

export async function createJob(
	server: ServiceServer,
	req: CreateJobRequest,
): Promise<CreateJobResult> {
	const form = new FormData()
	form.set('service', req.service)
	if (req.model) form.set('model', req.model)
	if (req.params) form.set('params', JSON.stringify(req.params))
	if (req.fileHash) form.set('hash', req.fileHash)
	if (req.file) form.set('file', req.file, req.file.name)

	const data = await requestJson<{ jobId?: string; id?: string; reused?: boolean }>(
		server,
		'/jobs',
		{ method: 'POST', body: form },
	)
	const jobId = data.jobId ?? data.id
	if (jobId == null) throw new Error('Resposta sem jobId')
	return { jobId: String(jobId), reused: !!data.reused }
}

export async function getJob(server: ServiceServer, jobId: string): Promise<JobInfo> {
	return requestJson<JobInfo>(server, `/jobs/${encodeURIComponent(jobId)}`)
}

export async function listJobs(server: ServiceServer): Promise<JobInfo[]> {
	const data = await requestJson<JobInfo[] | { jobs: JobInfo[] }>(server, '/jobs')
	return Array.isArray(data) ? data : (data.jobs ?? [])
}

/** Cancel a job. A 404/409 (already finished/gone) is not an error. */
export async function cancelJob(server: ServiceServer, jobId: string): Promise<void> {
	const res = await fetch(`${baseUrl(server)}/jobs/${encodeURIComponent(jobId)}`, {
		method: 'DELETE',
		headers: authHeaders(server),
	})
	if (!res.ok && res.status !== 404 && res.status !== 409) {
		throw new Error(await errorMessage(res))
	}
}

/** Fetch one result file as a Blob (auth headers included). */
export async function fetchJobFile(
	server: ServiceServer,
	jobId: string,
	name: string,
): Promise<Blob> {
	const res = await fetch(
		`${baseUrl(server)}/jobs/${encodeURIComponent(jobId)}/files/${encodeURIComponent(name)}`,
		{ headers: authHeaders(server) },
	)
	if (!res.ok) throw new Error(await errorMessage(res))
	return res.blob()
}

export interface PollOptions {
	intervalMs?: number
	/** Called on every intermediate state; the final state is returned. */
	onUpdate?: (job: JobInfo) => void
	/** Abort polling (and the request in flight). */
	signal?: AbortSignal
}

/**
 * Poll a job until it reaches a terminal state. Resolves with the final
 * JobInfo; rejects on network/HTTP errors or abort.
 */
export async function pollJob(
	server: ServiceServer,
	jobId: string,
	options: PollOptions = {},
): Promise<JobInfo> {
	const interval = options.intervalMs ?? 1000
	for (;;) {
		if (options.signal?.aborted) throw new DOMException('Polling aborted', 'AbortError')
		const job = await getJob(server, jobId)
		options.onUpdate?.(job)
		if (isTerminal(job.state)) return job
		await new Promise<void>((resolve) => setTimeout(resolve, interval))
	}
}

/** SHA-256 hex digest of a file — the reuse key sent with jobs. */
export async function hashFile(file: File): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
	return Array.from(new Uint8Array(digest))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('')
}
