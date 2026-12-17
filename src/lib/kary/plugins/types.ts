/**
 * Minimal plugin host contracts for Kary.
 *
 * Plugins are local-first: they only receive a project snapshot and a small set
 * of editor actions. Heavy engines (separation, transcription, remote services)
 * can be added later as new plugins without changing the UI contract.
 */

import type { ActiveLyrics, AnimationLayer, LineTiming, Project } from '$lib/kary/kary'
import type {
	DownloadSearchResult,
	JobInfo,
	ServerCapabilities,
	ServiceServer,
} from '$lib/kary/services/types'

export type PluginCategory = 'lyrics' | 'parody' | 'timing' | 'audio' | 'processing' | 'visual'

export type PluginValue = string | number | boolean

export interface PluginField {
	key: string
	label: string
	type: 'text' | 'number' | 'select'
	/** Fixed choices for `select` fields. */
	choices?: { value: string; label: string }[]
	placeholder?: string
	defaultValue?: PluginValue
	required?: boolean
}

export interface PluginOption {
	id: string
	title: string
	subtitle?: string
	detail?: string
	/** Optional HTTP(S) source link, shown separately from the action. */
	sourceUrl?: string
	/** Serializable payload kept by the host and returned to `choose()`. */
	data: unknown
}

export type PluginTone = 'info' | 'success' | 'error'

/** Where a plugin executes: the browser, the local Docker server, or an online service. */
export type PluginRuntime = 'local' | 'server' | 'online'

/** Decoded mono mix of an audio track, for local DSP plugins. */
export interface MonoAudioData {
	/** Mono samples (channels averaged). */
	samples: Float32Array
	sampleRate: number
	duration: number
}

export type PluginResult =
	| { kind: 'message'; message: string; tone?: PluginTone }
	| { kind: 'options'; title: string; options: PluginOption[]; hint?: string }

export interface PluginContext {
	project: Project
	activeLyrics: ActiveLyrics
	/** Current media duration in seconds, when known. */
	durationSeconds?: number
	/** Replace a lyrics version; when timings are supplied they replace the old ones. */
	applyLyrics(which: ActiveLyrics, text: string, timings?: LineTiming[], source?: string): void
	setActiveLyrics(which: ActiveLyrics): void
	/** Set the project tempo (BPM and optional beat-grid anchor), undoable. */
	applyTempo(bpm: number, anchor?: number): void
	/** Add (or replace the existing) animation background layer, undoable. */
	applyAnimationLayer(layer: AnimationLayer, replace: boolean): void
	/** Decoded mono mix of the first enabled audio track, for local analysis. */
	readMonoAudio(): Promise<MonoAudioData | null>
	/** Server currently chosen for a service, or null when none is registered. */
	serviceServer(service: string): ServiceServer | null
	/** Capabilities of the server chosen for a service (null when unavailable). */
	serviceCapabilities(service: string): Promise<ServerCapabilities | null>
	/** Run a service job to completion on the project's active audio. */
	runService(
		service: string,
		options?: {
			model?: string
			params?: Record<string, string | number | boolean>
			/** Skip sending the project's audio file (URL/source-based services). */
			noAudio?: boolean
			/** Project media path of the track to process; suggested default when omitted. */
			audioPath?: string
		},
	): Promise<JobInfo>
	/** Search downloadable sources by term (server yt-dlp, no download). */
	downloadSearch(query: string): Promise<DownloadSearchResult[]>
	/** Read a job result file as text (align.json, transcribe.json...). */
	readJobFile(service: string, jobId: string, fileName: string): Promise<string>
	/** Download a job result file and import it as a new audio track. */
	importJobAudio(
		service: string,
		jobId: string,
		fileName: string,
		trackName?: string,
	): Promise<boolean>
	/** Import an audio File (already in memory) as a new project track. */
	importAudioFile(file: File, trackName?: string): Promise<boolean>
	/** Offer a text file to the browser as a download (export plugins). */
	downloadText(filename: string, content: string, mime?: string): void
	notify(message: string, tone?: PluginTone): void
}

export interface KaryPlugin {
	id: string
	name: string
	description: string
	category: PluginCategory
	version: string
	/** Server service this plugin needs ('separate', 'align', 'transcribe'...).
	 * Local-only plugins leave it unset and never see the connection block. */
	service?: string
	/** Where this plugin executes, for the sidebar runtime icons.
	 * Derived from `service` when omitted (server plugins → ['server']). */
	runtime?: PluginRuntime[]
	/** Dedicated prompt assistant UI hosted by the plugin panel. */
	assistant?: 'image' | 'parody'
	/** Fields rendered by the generic plugin panel. Dynamic so defaults can use the project. */
	fields?: (ctx: PluginContext) => PluginField[]
	/** File-based plugins get a file input instead of fields. */
	fileInput?: { accept: string; label: string }
	/** Run the plugin. Return options to show a pick-list, or a message to finish. */
	run(
		params: Record<string, PluginValue>,
		ctx: PluginContext,
		file?: File,
	): PluginResult | Promise<PluginResult>
	/** Called when the user picks one of the options returned by `run()`. */
	choose?(option: PluginOption, ctx: PluginContext): PluginResult | Promise<PluginResult>
}
