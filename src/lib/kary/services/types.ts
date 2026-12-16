/**
 * Contracts for ki-karro-oke-server — the optional processing server.
 *
 * One implementation runs in three contexts (localhost, a shared machine,
 * a remote host); from the editor's point of view a server is just a base
 * URL plus an optional bearer token. Everything is opt-in: the editor is
 * fully functional with zero servers registered.
 */

/** A registered server entry (persisted in localStorage). */
export interface ServiceServer {
	id: string
	name: string
	/** Base URL, e.g. http://localhost:8000 — trailing slashes are tolerated. */
	url: string
	/** Optional bearer token for the Authorization header. */
	token?: string
}

/** A model offered by a service. */
export interface ServiceModel {
	id: string
	label: string
	/** Download size in bytes, when the model is not installed yet. */
	downloadBytes?: number
	/** Estimated RAM (or VRAM) in GB. */
	estimatedRamGb?: number
	/** True when the server already has the model downloaded. */
	installed: boolean
}

/** A service offered by a server (separate, transcribe, align...). */
export interface ServiceInfo {
	id: string
	label: string
	description?: string
	models: ServiceModel[]
}

/** Answer of GET /capabilities. */
export interface ServerCapabilities {
	name: string
	version: string
	hardware: {
		/** Inference device, e.g. "cpu", "cuda". */
		device: string
		gpuName?: string
		totalRamGb?: number
		totalVramGb?: number
	}
	services: ServiceInfo[]
}

export type JobState = 'queued' | 'running' | 'done' | 'error' | 'cancelled'

export function isTerminal(state: JobState): boolean {
	return state === 'done' || state === 'error' || state === 'cancelled'
}

/** A file produced by a finished job. */
export interface JobFile {
	name: string
	sizeBytes?: number
}

/** Answer of GET /jobs and GET /jobs/:id. */
export interface JobInfo {
	id: string
	service: string
	model?: string
	state: JobState
	/** 0..1, present while running. */
	progress?: number
	/** Server-side ETA in seconds. */
	etaSeconds?: number
	/** Jobs queued ahead of this one. */
	queuedAhead?: number
	/** SHA-256 of the input file, for reuse. */
	inputHash?: string
	files?: JobFile[]
	error?: string
	/** Server-side phase note, e.g. "baixando modelo Ollama · 1.2/2.0 GB". */
	note?: string
	createdAt?: string
}

export interface CreateJobRequest {
	/** Service id, e.g. "separate". */
	service: string
	/** Model id, when the service offers a choice. */
	model?: string
	/** Free-form parameters (JSON-encoded by the client). */
	params?: Record<string, string | number | boolean>
	/** Input file, when the service processes audio. */
	file?: File
	/** SHA-256 of `file` — lets the server reuse previous results. */
	fileHash?: string
}

export interface CreateJobResult {
	jobId: string
	/** True when the server answered from cache (same input hash). */
	reused: boolean
}

/** One search hit for downloadable audio (server yt-dlp, metadata only). */
export interface DownloadSearchResult {
	title: string
	channel?: string
	durationSeconds?: number
	url: string
}
