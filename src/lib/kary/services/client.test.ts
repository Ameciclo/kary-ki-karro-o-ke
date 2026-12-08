import { afterEach, describe, expect, it, vi } from 'vitest'
import {
	cancelJob,
	createJob,
	fetchCapabilities,
	fetchJobFile,
	getJob,
	hashFile,
	listJobs,
	pollJob,
	testServer,
} from './client'
import type { JobInfo, ServerCapabilities } from './types'

const server = { id: 's1', name: 'Local', url: 'http://localhost:8000/', token: 'tok123' }

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' },
	})
}

const caps: ServerCapabilities = {
	name: 'ki-karro-oke-server',
	version: '0.1.0',
	hardware: { device: 'cpu', totalRamGb: 16 },
	services: [
		{
			id: 'separate',
			label: 'Separação vocal',
			models: [{ id: 'mdx-inst-hq', label: 'MDX-Net Inst HQ 5', installed: true }],
		},
	],
}

afterEach(() => {
	vi.unstubAllGlobals()
})

describe('service client', () => {
	it('fetchCapabilities hits /capabilities with bearer auth and tolerates trailing slash', async () => {
		const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
			expect(String(input)).toBe('http://localhost:8000/capabilities')
			expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok123')
			return jsonResponse(caps)
		})
		vi.stubGlobal('fetch', fetchMock)

		await expect(fetchCapabilities(server)).resolves.toEqual(caps)
	})

	it('testServer reports ok with latency, or a friendly failure', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => jsonResponse(caps)),
		)
		const ok = await testServer(server)
		expect(ok.ok).toBe(true)
		expect(ok.capabilities?.name).toBe('ki-karro-oke-server')
		expect(typeof ok.latencyMs).toBe('number')

		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('nope', { status: 503 })),
		)
		const fail = await testServer(server)
		expect(fail.ok).toBe(false)
		expect(fail.error).toContain('503')
	})

	it('createJob posts multipart with service, model, params and hash', async () => {
		const fetchMock = vi.fn(async (_input: string | URL, init?: RequestInit) => {
			const form = init?.body as FormData
			expect(form.get('service')).toBe('separate')
			expect(form.get('model')).toBe('mdx-inst-hq')
			expect(JSON.parse(String(form.get('params')))).toEqual({ stems: 2 })
			expect(form.get('hash')).toBe('abc')
			return jsonResponse({ jobId: 'job-9', reused: true }, 202)
		})
		vi.stubGlobal('fetch', fetchMock)

		const result = await createJob(server, {
			service: 'separate',
			model: 'mdx-inst-hq',
			params: { stems: 2 },
			fileHash: 'abc',
		})
		expect(result).toEqual({ jobId: 'job-9', reused: true })
		expect(fetchMock).toHaveBeenCalledOnce()
	})

	it('getJob/listJobs parse both array and {jobs} shapes', async () => {
		const job: JobInfo = { id: 'job-1', service: 'separate', state: 'running', progress: 0.4 }
		vi.stubGlobal(
			'fetch',
			vi.fn(async (input: string | URL) =>
				String(input).endsWith('/jobs') ? jsonResponse({ jobs: [job] }) : jsonResponse(job),
			),
		)

		await expect(getJob(server, 'job-1')).resolves.toMatchObject({ id: 'job-1' })
		await expect(listJobs(server)).resolves.toEqual([job])

		vi.stubGlobal(
			'fetch',
			vi.fn(async () => jsonResponse([job])),
		)
		await expect(listJobs(server)).resolves.toEqual([job])
	})

	it('cancelJob sends DELETE and tolerates finished jobs', async () => {
		const fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
		vi.stubGlobal('fetch', fetchMock)
		await expect(cancelJob(server, 'job-1')).resolves.toBeUndefined()
		expect(fetchMock).toHaveBeenCalledOnce()

		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response(null, { status: 409 })),
		)
		await expect(cancelJob(server, 'job-1')).resolves.toBeUndefined()

		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('boom', { status: 500 })),
		)
		await expect(cancelJob(server, 'job-1')).rejects.toThrow('500')
	})

	it('fetchJobFile returns the payload as a Blob', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 })),
		)
		const blob = await fetchJobFile(server, 'job-1', 'vocals.wav')
		expect(blob.size).toBe(3)
	})

	it('pollJob reports updates and resolves on terminal states', async () => {
		const states: JobInfo[] = [
			{ id: 'j', service: 'align', state: 'queued' },
			{ id: 'j', service: 'align', state: 'running', progress: 0.5 },
			{ id: 'j', service: 'align', state: 'done', files: [{ name: 'align.json' }] },
		]
		let call = 0
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => jsonResponse(states[Math.min(call++, 2)])),
		)

		const seen: string[] = []
		const final = await pollJob(server, 'j', {
			intervalMs: 1,
			onUpdate: (job) => seen.push(job.state),
		})
		expect(seen).toEqual(['queued', 'running', 'done'])
		expect(final.state).toBe('done')
	})

	it('hashFile produces a stable hex sha-256', async () => {
		if (!globalThis.crypto?.subtle) return
		const file = new File(['ki-karro-oke'], 'a.wav')
		const digest = await hashFile(file)
		expect(digest).toMatch(/^[0-9a-f]{64}$/)
		expect(await hashFile(new File(['ki-karro-oke'], 'b.wav'))).toBe(digest)
		expect(await hashFile(new File(['diferente'], 'c.wav'))).not.toBe(digest)
	})

	it('error responses surface the server detail message', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(
				async () =>
					new Response(JSON.stringify({ detail: 'download não recebe arquivo; use params' }), {
						status: 400,
					}),
			),
		)
		await expect(createJob(server, { service: 'download' })).rejects.toThrow(
			'HTTP 400: download não recebe arquivo; use params',
		)
	})

	it('searchSources hits /search and parses the result list', async () => {
		const fetchMock = vi.fn(async (input: string | URL) => {
			expect(String(input)).toContain('/search?q=')
			return jsonResponse({
				results: [
					{
						title: 'Queen - Bicycle Race',
						channel: 'Queen Official',
						durationSeconds: 195,
						url: 'https://youtu.be/x',
					},
				],
			})
		})
		vi.stubGlobal('fetch', fetchMock)

		const results = await (await import('./client')).searchSources(server, 'bicycle race queen')
		expect(results).toHaveLength(1)
		expect(results[0]).toMatchObject({ title: 'Queen - Bicycle Race', url: 'https://youtu.be/x' })
	})
})
