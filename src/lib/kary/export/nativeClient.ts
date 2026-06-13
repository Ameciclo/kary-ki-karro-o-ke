// ---------------------------------------------------------------------------
// Native renderer client — talks to a locally-running `kary-render serve`
// daemon over HTTP (submit) + WebSocket (progress). The daemon consumes the
// same .kary-export bundle the WASM worker path produces (see ./bundle.ts).
// ---------------------------------------------------------------------------

import type { ExportProgressMessage } from './messages'

export const DEFAULT_PORT = 9783

function baseUrl(port: number): string {
	return `http://127.0.0.1:${port}`
}

export interface NativeServerInfo {
	version: string
	/** Headless daemons cannot prompt for a path; the client must send a filename. */
	headless: boolean
}

export interface NativeRenderOptions {
	fps: number
	crf: number
	preset: string
	encoder: string
	scale: number
	pixFmt?: string
}

export interface NativeRenderHandle {
	jobId: string
	outputPath: string
}

export interface NativeProgressHandlers {
	onProgress?: (msg: ExportProgressMessage) => void
	onComplete?: (outputPath: string, totalDurationMs: number) => void
	onError?: (message: string) => void
	onCancelled?: () => void
}

/**
 * Probe for a running daemon. Resolves to its info, or null if nothing answers
 * within the timeout. Uses a CORS fetch; the response only needs the daemon's
 * allow-origin header (unaffected by the page's COEP require-corp).
 */
export async function detectNativeServer(
	port: number = DEFAULT_PORT,
): Promise<NativeServerInfo | null> {
	try {
		const res = await fetch(`${baseUrl(port)}/health`, {
			signal: AbortSignal.timeout(600),
		})
		if (!res.ok) return null
		const data = (await res.json()) as { name?: string; version?: string; headless?: boolean }
		if (data.name !== 'kary-render') return null
		return { version: data.version ?? 'unknown', headless: Boolean(data.headless) }
	} catch {
		return null
	}
}

/**
 * Fetch the encoder selection ids the daemon can actually use on this machine,
 * so the dialog can hide options that would fail. Returns null on any error.
 */
export async function fetchNativeEncoders(port: number = DEFAULT_PORT): Promise<string[] | null> {
	try {
		const res = await fetch(`${baseUrl(port)}/encoders`, {
			signal: AbortSignal.timeout(5000),
		})
		if (!res.ok) return null
		const data = (await res.json()) as { encoders?: unknown }
		if (!Array.isArray(data.encoders)) return null
		return data.encoders.filter((e): e is string => typeof e === 'string')
	} catch {
		return null
	}
}

/** Submit a bundle for rendering. Returns the job id and resolved output path. */
export async function submitNativeRender(
	zip: Blob,
	opts: NativeRenderOptions,
	filename: string,
	port: number = DEFAULT_PORT,
): Promise<NativeRenderHandle> {
	const params = new URLSearchParams({
		fps: String(opts.fps),
		crf: String(opts.crf),
		preset: opts.preset,
		encoder: opts.encoder,
		scale: String(opts.scale),
		filename,
	})
	if (opts.pixFmt) params.set('pix_fmt', opts.pixFmt)

	const res = await fetch(`${baseUrl(port)}/render?${params.toString()}`, {
		method: 'POST',
		headers: { 'content-type': 'application/zip' },
		body: zip,
	})

	if (!res.ok) {
		const text = await res.text().catch(() => '')
		throw new Error(text || `Render request failed (${res.status})`)
	}

	const data = (await res.json()) as { job_id: string; output_path: string }
	return { jobId: data.job_id, outputPath: data.output_path }
}

/**
 * Open a WebSocket for a job's progress stream. Returns the socket so the
 * caller can close it to cancel the render. The daemon treats a closed socket
 * as a cancel signal.
 */
export function openNativeProgress(
	jobId: string,
	handlers: NativeProgressHandlers,
	port: number = DEFAULT_PORT,
): WebSocket {
	const ws = new WebSocket(`ws://127.0.0.1:${port}/progress/${jobId}`)

	ws.onmessage = (e) => {
		let msg: Record<string, unknown>
		try {
			msg = JSON.parse(e.data)
		} catch {
			return
		}
		switch (msg.type) {
			case 'progress':
				handlers.onProgress?.({
					type: 'progress',
					phase: msg.phase as ExportProgressMessage['phase'],
					currentFrame: msg.currentFrame as number,
					totalFrames: msg.totalFrames as number,
					elapsedMs: msg.elapsedMs as number,
					estimatedRemainingMs: msg.estimatedRemainingMs as number,
				})
				break
			case 'complete':
				handlers.onComplete?.(msg.outputPath as string, msg.totalDurationMs as number)
				break
			case 'error':
				handlers.onError?.(msg.message as string)
				break
			case 'cancelled':
				handlers.onCancelled?.()
				break
		}
	}

	ws.onerror = () => {
		handlers.onError?.('Lost connection to local renderer')
	}

	return ws
}
