import { browser } from '$app/environment'
import type { LayoutIssue } from '$lib/kary/layout-issues'
import type { PluginContext, PluginResult } from '$lib/kary/plugins/types'
import type {
	AudioEntry,
	BackgroundLayer,
	Countdown,
	ImageLayer,
	InterludeTiming,
	Project,
	TextElement,
	VideoLayer,
} from '$lib/kary/kary'
import { defaultCountdown } from '$lib/kary/defaults'
import { type AppSettings, loadSettings, saveSettings as persistSettings } from '$lib/kary/settings'
import {
	addMediaToProject,
	exportProjectAsKary,
	loadProject,
	saveProject,
	setLastOpenedProject,
} from '$lib/kary/storage'
import { parseLyrics } from '$lib/kary/lyrics/parser'
import { metronomeTick, resetMetronome } from '$lib/kary/metronome'
import { pluginsUi } from './plugins-panel-state.svelte'
export { fitCountdownGrid } from '$lib/kary/countdown'
import { prepareLines, type Segment } from '$lib/kary/lyrics/layout'
import { createTombstone, reconcile } from '$lib/kary/lyrics/reconcile'
import { fillMissingLineEnds } from '$lib/kary/lyrics/line-ends'
import { shiftProjectAfter } from '$lib/kary/lyrics/gap'
import { computeAudioFeatures } from '$lib/kary/render/backgrounds/audio-features'
import type { AudioFeaturesData, Program } from '$lib/kary/export/isa'
import {
	createJob,
	fetchCapabilities,
	fetchJobFile,
	hashFile,
	pollJob,
	searchSources,
} from '$lib/kary/services/client'
import { loadServiceRegistry } from '$lib/kary/services/storage'
import { SvelteMap } from 'svelte/reactivity'
import { decodeMonoAudio, extractWaveform, type WaveformData } from './timeline/waveform'
import toast from 'svelte-french-toast'

/** Editor-wide reactive state shared across editor tabs. */

export const editorState = $state<{
	projectId: string | null
	project: Project | null
	activeTab: 'lyrics' | 'media' | 'timing' | 'plugins' | 'settings'
	playing: boolean
	playbackRate: number
	currentTime: number
	duration: number
	dirty: boolean
	mediaFiles: Map<string, File>
	/** Audio elements keyed by AudioEntry.path */
	audioElements: Map<string, HTMLAudioElement>
	/** Video elements keyed by VideoLayer.path */
	videoElements: Map<string, HTMLVideoElement>
	/** Start time offsets for video layers, keyed by VideoLayer.path */
	videoStartTimes: Map<string, number>
	/** Image elements keyed by ImageLayer.path */
	imageElements: Map<string, HTMLImageElement>
	/** Precomputed waveform data keyed by AudioEntry.path */
	waveformData: Map<string, WaveformData>
	/** True while a .kary-export bundle is being zipped */
	bundlingExport: boolean
}>({
	projectId: null,
	project: null,
	activeTab: 'lyrics',
	playing: false,
	playbackRate: 1,
	currentTime: 0,
	duration: 0,
	dirty: false,
	mediaFiles: new SvelteMap(),
	audioElements: new SvelteMap(),
	videoElements: new SvelteMap(),
	videoStartTimes: new SvelteMap(),
	imageElements: new SvelteMap(),
	waveformData: new SvelteMap(),
	bundlingExport: false,
})

/** Layout issues detected by the preview renderer */
export const layoutIssues: { list: LayoutIssue[] } = $state({ list: [] })

// ---------------------------------------------------------------------------
// Timing clipboard (copy/paste synced segments)
// ---------------------------------------------------------------------------

export interface TimingClipboard {
	anchor: number
	items: {
		offset: number
		duration?: number
		wordTimings: { offset: number; duration?: number }[]
	}[]
	sourceLabel: string
}
export const timingClipboard = $state<{ value: TimingClipboard | null }>({ value: null })
export const timingUi = $state<{ selectedLineIndex: number | null }>({ selectedLineIndex: null })

export function setTimingClipboard(v: TimingClipboard | null) {
	timingClipboard.value = v
}

export function pasteTimingClipboardAtTime(anchorTime: number): void {
	const p = editorState.project
	const clip = timingClipboard.value
	if (!p || !clip) return
	// determine destination start line: selected line, or first timed line at/after anchor
	let targetIdx = timingUi.selectedLineIndex
	if (targetIdx == null) {
		const doc = parseLyrics(p.activeLyrics === 'parody' ? p.parodyLyrics : p.lyrics)
		let li = 0
		const indices: number[] = []
		for (const n of doc.nodes) {
			if (n.type === 'lyric') {
				li++
				indices.push(li)
			}
		}
		targetIdx = indices[0] ?? null
	}
	if (targetIdx == null) return
	// build lyric index list
	const doc = parseLyrics(p.activeLyrics === 'parody' ? p.parodyLyrics : p.lyrics)
	let li = 0
	const indices: number[] = []
	for (const n of doc.nodes) {
		if (n.type === 'lyric') {
			li++
			indices.push(li)
		}
	}
	const pos = indices.indexOf(targetIdx)
	if (pos < 0) return
	pushUndo()
	for (let i = 0; i < clip.items.length; i++) {
		const lineIndex = indices[pos + i]
		if (lineIndex == null) break
		const src = clip.items[i]
		let lt = p.timing.find((t) => t.lineIndex === lineIndex)
		if (!lt) {
			lt = { lineIndex, start: 0, wordTimings: [] }
			p.timing.push(lt)
		}
		lt.start = Math.max(0, anchorTime + src.offset)
		lt.duration = src.duration
		lt.wordTimings = src.wordTimings.map((w) => ({ offset: w.offset, duration: w.duration }))
	}
	markDirty()
}

// ---------------------------------------------------------------------------
// Parsed lyrics + layout (derived, cached — avoids re-parsing every frame)
// ---------------------------------------------------------------------------

/** Which lyrics text is currently active for timing/preview/export. */
export function activeLyricsText(): string {
	const p = editorState.project
	if (!p) return ''
	return p.activeLyrics === 'parody' ? p.parodyLyrics : p.lyrics
}

/** Parsed lyrics document for the ACTIVE lyrics. */
const _parsedLyrics = $derived(editorState.project ? parseLyrics(activeLyricsText()) : null)
export function parsedLyrics() {
	return _parsedLyrics
}

/** Parsed original lyrics (for side-by-side / reference). */
const _parsedOriginalLyrics = $derived(
	editorState.project ? parseLyrics(editorState.project.lyrics) : null,
)
export function parsedOriginalLyrics() {
	return _parsedOriginalLyrics
}

/** Parsed parody lyrics (for side-by-side / reference). */
const _parsedParodyLyrics = $derived(
	editorState.project ? parseLyrics(editorState.project.parodyLyrics) : null,
)
export function parsedParodyLyrics() {
	return _parsedParodyLyrics
}

/**
 * Lyrics segments with resolved timings (for the ACTIVE lyrics).
 * Re-derived whenever lyrics, timing, or media duration changes.
 */
const _lyricsSegments: Segment[] = $derived.by(() => {
	const project = editorState.project
	if (!project || !_parsedLyrics) return []
	return prepareLines(_parsedLyrics.nodes, project.timing, editorState.duration)
})
export function lyricsSegments() {
	return _lyricsSegments
}

/**
 * Session-only cache of timings whose lines were deleted, so an undo or a
 * cut/paste line-move can restore them. Keyed by exact line text; not persisted.
 */
const timingTombstone = createTombstone()

/**
 * Apply an edit to the ACTIVE lyrics text, remapping stored line/interlude
 * timings so each stays attached to its original line even when ordinals shift.
 * Timings are shared across original/parody (line-sync is the default for parody).
 */
export function updateLyrics(newText: string): void {
	const project = editorState.project
	if (!project) return
	const current = project.activeLyrics === 'parody' ? project.parodyLyrics : project.lyrics
	if (current === newText) return
	pushUndo('typing')

	const oldNodes = parseLyrics(current).nodes
	const newNodes = parseLyrics(newText).nodes
	const { timing, interludes } = reconcile(
		oldNodes,
		newNodes,
		project.timing,
		project.interludes,
		timingTombstone,
	)
	project.timing = timing
	project.interludes = interludes
	if (project.activeLyrics === 'parody') project.parodyLyrics = newText
	else project.lyrics = newText
	markDirty()
}

/** Switch which lyrics version is active (timed/previewed/exported). */
export function setActiveLyrics(which: 'original' | 'parody'): void {
	const project = editorState.project
	if (!project || project.activeLyrics === which) return
	// View switch only; don't pollute undo history.
	project.activeLyrics = which
	markDirty()
}

/**
 * Give every timed line an explicit end based on the next later line (or the
 * media duration for the last one). Useful right after importing LRC files,
 * which usually only carry start times.
 */
export function fillLineEnds(): number {
	const project = editorState.project
	if (!project || project.timing.length === 0) return 0

	const { timings, filled } = fillMissingLineEnds(project.timing, editorState.duration)
	if (filled === 0) return 0

	pushUndo()
	project.timing = timings
	markDirty()
	return filled
}

/**
 * Open (positive) or close (negative) a gap at a point in the timeline:
 * every timed thing starting at/after it shifts rigidly. One undo entry.
 */
export function insertTimingGap(
	atSeconds: number,
	seconds: number,
): ReturnType<typeof shiftProjectAfter> | null {
	const project = editorState.project
	if (!project || !Number.isFinite(seconds) || seconds === 0) return null

	pushUndo()
	const result = shiftProjectAfter(project, atSeconds, seconds)
	markDirty()
	return result
}

/** Edit a specific lyrics version (used by side-by-side editor). */
export function updateLyricsVersion(
	which: 'original' | 'parody',
	newText: string,
	options: { undo?: boolean } = {},
): void {
	const project = editorState.project
	if (!project) return
	const current = which === 'parody' ? project.parodyLyrics : project.lyrics
	if (current === newText) return
	if (options.undo !== false) pushUndo('typing')
	// Only remap timings when editing the active (timed) version.
	if (project.activeLyrics === which) {
		const oldNodes = parseLyrics(current).nodes
		const newNodes = parseLyrics(newText).nodes
		const { timing, interludes } = reconcile(
			oldNodes,
			newNodes,
			project.timing,
			project.interludes,
			timingTombstone,
		)
		project.timing = timing
		project.interludes = interludes
	}
	if (which === 'parody') project.parodyLyrics = newText
	else project.lyrics = newText
	markDirty()
}

// ---------------------------------------------------------------------------
// Plugins
// ---------------------------------------------------------------------------

/** Build the context handed to plugins. Reads reactive state so field defaults stay current. */
export function createPluginContext(): PluginContext | null {
	const project = editorState.project
	if (!project) return null

	return {
		project,
		activeLyrics: project.activeLyrics,
		durationSeconds: editorState.duration || undefined,
		applyLyrics(which, text, timings, source) {
			const target = editorState.project
			if (!target) return
			const current = which === 'parody' ? target.parodyLyrics : target.lyrics
			const textChanged = current !== text
			const timingChanged = !!timings
			if (!textChanged && !timingChanged) {
				if (!source || target.metadata.source === source) return
				pushUndo('plugin')
				target.metadata.source = source
				markDirty()
				return
			}
			// Text, timing and source land as one undoable change.
			pushUndo('plugin')
			if (source) target.metadata.source = source
			updateLyricsVersion(which, text, { undo: false })
			// Explicit imported timings replace the shared timing after the text
			// update has reconciled indices.
			if (timings) {
				target.timing = timings.map((timing) => ({
					...timing,
					wordTimings: timing.wordTimings.map((w) => ({ ...w })),
				}))
				target.interludes = []
				markDirty()
			}
		},
		setActiveLyrics(which) {
			setActiveLyrics(which)
		},
		applyTempo(bpm, anchor) {
			const target = editorState.project
			if (!target || !Number.isFinite(bpm) || bpm <= 0) return
			pushUndo('plugin')
			target.tempo.bpm = bpm
			if (anchor != null && Number.isFinite(anchor)) target.tempo.anchor = anchor
			markDirty()
		},
		applyAnimationLayer(layer, replace) {
			const target = editorState.project
			if (!target) return
			pushUndo('plugin')
			const index = target.layers.findIndex((l) => l.kind === 'animation')
			if (replace && index >= 0) target.layers[index] = layer
			else target.layers.push(layer)
			markDirty()
		},
		serviceServer(service) {
			const registry = loadServiceRegistry()
			return (
				registry.servers.find((s) => s.id === registry.serviceDefaults[service]) ??
				registry.servers.find((s) => s.id === registry.defaultServerId) ??
				registry.servers[0] ??
				null
			)
		},
		async serviceCapabilities(service) {
			const server = this.serviceServer(service)
			if (!server) return null
			try {
				return await fetchCapabilities(server, { timeoutMs: 4000 })
			} catch {
				return null
			}
		},
		async runService(service, options = {}) {
			const server = this.serviceServer(service)
			if (!server) {
				throw new Error(
					'Nenhum servidor cadastrado. Abra "Gerenciar servidores" na aba Plugins e adicione um.',
				)
			}

			// URL/source-based services skip the project's audio file entirely.
			let file: File | null = null
			let fileHash: string | undefined
			if (!options.noAudio) {
				const audio = editorState.project?.audio ?? []
				// The plugin passes the user's pick; otherwise suggest isolated
				// vocals (better AI input), then the first enabled track.
				const picked = options.audioPath
					? audio.find((a) => a.path === options.audioPath)
					: undefined
				const vocals = audio.find((a) => a.enabled && /voz|vocals/i.test(a.name ?? ''))
				const entry = picked ?? vocals ?? audio.find((a) => a.enabled) ?? audio[0]
				file = entry ? (editorState.mediaFiles.get(entry.path) ?? null) : null
				if (!file) throw new Error('Nenhuma faixa de áudio carregada no projeto.')
				fileHash = await hashFile(file)
			}

			const { jobId } = await createJob(server, {
				service,
				model: options.model,
				params: options.params,
				...(file ? { file, fileHash } : {}),
			})

			const toastId = toast.loading(`Enviando para ${server.name} — tarefa ${jobId.slice(0, 8)}…`)
			let lastPercent = -1
			try {
				const job = await pollJob(server, jobId, {
					intervalMs: 1500,
					onUpdate: (job_) => {
						// Mirror into the plugins panel UI (progress bar + phase note).
						pluginsUi.job = {
							state: job_.state,
							progress: job_.progress ?? null,
							note: job_.note ?? '',
							queuedAhead: job_.queuedAhead ?? null,
						}
						const percent = job_.progress != null ? Math.round(job_.progress * 100) : null
						if (percent != null && percent !== lastPercent) {
							lastPercent = percent
							toast.loading(`Processando em ${server.name} — ${percent}%`, { id: toastId })
						} else if (job_.state === 'queued' && job_.queuedAhead != null) {
							toast.loading(`Na fila de ${server.name} (${job_.queuedAhead} à frente)`, {
								id: toastId,
							})
						}
					},
				})
				// A terminal state is not necessarily success — surface it.
				if (job.state === 'error') {
					throw new Error(job.error || 'A tarefa falhou no servidor.')
				}
				if (job.state === 'cancelled') throw new Error('A tarefa foi cancelada.')
				toast.success('Concluído no servidor — resultado pronto para importar.', { id: toastId })
				return job
			} catch (error) {
				toast.error(
					error instanceof Error ? error.message : 'Falha na comunicação com o servidor.',
					{ id: toastId },
				)
				throw error
			} finally {
				pluginsUi.job = null
			}
		},
		async downloadSearch(query) {
			const server = this.serviceServer('download')
			if (!server) {
				throw new Error(
					'A busca por termo precisa do servidor (yt-dlp). Ligue-o e cadastre em Plugins → servidores.',
				)
			}
			return searchSources(server, query)
		},
		async readJobFile(service, jobId, fileName) {
			const server = this.serviceServer(service)
			if (!server) throw new Error('Nenhum servidor cadastrado.')
			const blob = await fetchJobFile(server, jobId, fileName)
			return blob.text()
		},
		async importJobAudio(service, jobId, fileName, trackName) {
			const server = this.serviceServer(service)
			if (!server) throw new Error('Nenhum servidor cadastrado.')
			const blob = await fetchJobFile(server, jobId, fileName)
			const file = new File([blob], trackName || fileName, { type: 'audio/wav' })
			await addMediaFile(file)
			return true
		},
		async importAudioFile(file, trackName) {
			const named = trackName ? new File([file], trackName, { type: file.type }) : file
			await addMediaFile(named)
			return true
		},
		async readMonoAudio() {
			const project = editorState.project
			if (!project) return null
			const entry = project.audio.find((a) => a.enabled) ?? project.audio[0]
			if (!entry) return null
			const file = editorState.mediaFiles.get(entry.path)
			if (!file) return null
			try {
				const { samples, sampleRate, duration } = await decodeMonoAudio(file)
				return { samples, sampleRate, duration }
			} catch {
				return null
			}
		},
		downloadText(filename, content, mime = 'text/plain') {
			const blob = new Blob([content], { type: `${mime};charset=utf-8` })
			const url = URL.createObjectURL(blob)
			const anchor = document.createElement('a')
			anchor.href = url
			anchor.download = filename
			anchor.click()
			URL.revokeObjectURL(url)
		},
		notify(message, tone) {
			toast(message, { icon: tone === 'error' ? '❌' : tone === 'success' ? '✅' : 'ℹ️' })
		},
	}
}

/**
 * Run a plugin against the current project. Plugin changes go through the same
 * update functions as the UI, so they are undoable and keep timing consistent.
 */
export function runPluginUpdate(
	update: (ctx: PluginContext) => PluginResult | Promise<PluginResult>,
): Promise<PluginResult> {
	const ctx = createPluginContext()
	if (!ctx) {
		return Promise.resolve({
			kind: 'message',
			message: 'Abra um projeto antes de usar plugins.',
			tone: 'error',
		})
	}
	return Promise.resolve(update(ctx))
}

// ---------------------------------------------------------------------------
// App settings (persisted in localStorage)
// ---------------------------------------------------------------------------

export const appSettings: AppSettings = $state(loadSettings())

/** Write current appSettings to localStorage. */
export function saveAppSettings(): void {
	persistSettings($state.snapshot(appSettings))
}

/**
 * Toggle the parody workflow. Normal mode keeps Kary's single-lyrics flow and
 * always previews/exports the original; parody mode exposes the second version
 * plus the active-version switch.
 */
export function setParodyMode(enabled: boolean): void {
	if (appSettings.parodyMode === enabled) return
	appSettings.parodyMode = enabled
	if (!enabled) setActiveLyrics('original')
	saveAppSettings()
}

/** Load a project by ID and set it as the active editor project. */
export async function openProject(projectId: string): Promise<boolean> {
	const result = await loadProject(projectId)
	if (!result) return false

	timingTombstone.length = 0
	editorState.projectId = projectId
	editorState.project = result.project
	editorState.mediaFiles = result.mediaFiles
	editorState.dirty = false
	editorState.activeTab = 'lyrics'
	editorState.playing = false
	editorState.currentTime = 0
	editorState.duration = 0
	// A project saved with the parody version active implies the parody workflow.
	if (result.project.activeLyrics === 'parody') appSettings.parodyMode = true
	setLastOpenedProject(projectId)

	// Initialize audio/video elements from project media
	await initMediaElements()

	return true
}

/** Close the current project (navigate away handled by caller). */
export function closeProject(): void {
	pausePlayback()
	cleanupMediaElements()
	editorState.projectId = null
	editorState.project = null
	editorState.dirty = false
	editorState.playing = false
	editorState.currentTime = 0
	editorState.duration = 0
	editorState.mediaFiles = new SvelteMap()
}

// ---------------------------------------------------------------------------
// Media element management
// ---------------------------------------------------------------------------

let objectUrls: string[] = []

async function initMediaElements(): Promise<void> {
	cleanupMediaElements()

	if (!editorState.project) return

	// Create video elements for enabled VideoLayers
	for (const layer of editorState.project.layers) {
		if (layer.kind === 'video' && layer.enabled) {
			const file = editorState.mediaFiles.get(layer.path)
			if (!file) continue

			const url = URL.createObjectURL(file)
			objectUrls.push(url)

			const video = document.createElement('video')
			video.src = url
			video.preload = 'auto'
			video.volume = layer.volume
			video.playsInline = true
			await new Promise<void>((resolve) => {
				video.addEventListener(
					'loadeddata',
					() => {
						// Project end accounts for the layer's startTime offset (a video
						// placed at +5s extends the timeline to startTime + its duration).
						editorState.duration = Math.max(editorState.duration, layer.startTime + video.duration)
						if (editorState.currentTime > 0) {
							const videoTime = Math.max(0, editorState.currentTime - layer.startTime)
							video.addEventListener('seeked', () => resolve(), { once: true })
							video.currentTime = videoTime
						} else {
							if (layer.startTime < 0) {
								video.addEventListener('seeked', () => resolve(), { once: true })
								video.currentTime = -layer.startTime
							} else {
								resolve()
							}
						}
					},
					{ once: true },
				)
				video.addEventListener('error', () => resolve(), { once: true })
			})
			editorState.videoElements.set(layer.path, video)
			editorState.videoStartTimes.set(layer.path, layer.startTime)
		} else if (layer.kind === 'image' && layer.enabled) {
			const file = editorState.mediaFiles.get(layer.path)
			if (!file) continue

			const url = URL.createObjectURL(file)
			objectUrls.push(url)

			const img = new Image()
			img.src = url
			await new Promise<void>((resolve) => {
				img.addEventListener('load', () => resolve())
				img.addEventListener('error', () => resolve())
			})
			editorState.imageElements.set(layer.path, img)
		}
	}

	// Create audio elements for enabled AudioEntries
	for (const entry of editorState.project.audio) {
		if (!entry.enabled) continue

		const file = editorState.mediaFiles.get(entry.path)
		if (!file) continue

		const url = URL.createObjectURL(file)
		objectUrls.push(url)

		const audio = document.createElement('audio')
		audio.src = url
		audio.preload = 'auto'
		audio.volume = entry.volume
		await new Promise<void>((resolve) => {
			audio.addEventListener('loadedmetadata', () => {
				editorState.duration = Math.max(editorState.duration, audio.duration)
				resolve()
			})
			audio.addEventListener('error', () => resolve())
		})
		editorState.audioElements.set(entry.path, audio)
	}

	// Extract waveforms for enabled audio entries (non-blocking)
	for (const entry of editorState.project.audio) {
		if (!entry.enabled) continue
		const file = editorState.mediaFiles.get(entry.path)
		if (!file) continue
		extractWaveform(file).then((data) => {
			editorState.waveformData.set(entry.path, data)
		})
	}

	// Compute deterministic audio features for reactive backgrounds (non-blocking)
	ensureAudioFeatures()

	// Load custom hero SVGs referenced by animation layers
	for (const layer of editorState.project.layers) {
		if (layer.kind !== 'animation' || !layer.svgRef || !layer.enabled) continue
		const file = editorState.mediaFiles.get(layer.svgRef)
		if (!file) continue

		const url = URL.createObjectURL(file)
		objectUrls.push(url)

		const img = new Image()
		img.src = url
		await new Promise<void>((resolve) => {
			img.addEventListener('load', () => resolve())
			img.addEventListener('error', () => resolve())
		})
		editorState.imageElements.set(layer.svgRef, img)
	}
}

// ---------------------------------------------------------------------------
// Audio features for reactive backgrounds (cached per audio file)
// ---------------------------------------------------------------------------

const audioFeaturesCache = new Map<string, AudioFeaturesData>()

function activeAudioEntry(): AudioEntry | null {
	const project = editorState.project
	if (!project) return null
	return project.audio.find((a) => a.enabled) ?? project.audio[0] ?? null
}

function featuresCacheKey(entry: AudioEntry): string {
	const file = editorState.mediaFiles.get(entry.path)
	return `${entry.path}:${file?.size ?? 0}`
}

/**
 * Decode the active audio and compute its feature series once. Preview and
 * export both sample the same cache, so reactive backgrounds match exactly.
 */
async function ensureAudioFeatures(): Promise<void> {
	const entry = activeAudioEntry()
	if (!entry) return
	const file = editorState.mediaFiles.get(entry.path)
	if (!file) return

	const key = featuresCacheKey(entry)
	if (audioFeaturesCache.has(key)) return
	try {
		const { samples, sampleRate } = await decodeMonoAudio(file)
		audioFeaturesCache.set(key, computeAudioFeatures(samples, sampleRate))
	} catch {
		// Undecodable audio: templates fall back to non-reactive motion.
	}
}

/** Attach cached audio features to a compiled program's animation layers. */
function attachAudioFeatures(program: Program): void {
	const entry = activeAudioEntry()
	if (!entry) return
	const features = audioFeaturesCache.get(featuresCacheKey(entry))
	if (!features) return
	for (const instr of program.setup) {
		if (instr.op === 'BG_LAYER' && instr.layer.kind === 'animation') {
			instr.layer.features = features
		}
	}
}

/**
 * Compile the preview program with reactive audio features attached (when the
 * cache is warm). Called by the preview's reactive compile.
 */
export function compilePreviewProgram(fps: number): Program | null {
	const project = editorState.project
	if (!project) return null
	const program = compile(project, editorState.duration, fps)
	attachAudioFeatures(program)
	return program
}

/**
 * Rasterize a custom hero SVG to PNG bytes. The export worker cannot decode
 * SVG blobs, so the main thread re-encodes them before transfer.
 */
async function rasterizeSvg(file: File): Promise<Blob> {
	const url = URL.createObjectURL(file)
	try {
		const img = new Image()
		img.src = url
		await img.decode()
		const srcW = img.naturalWidth || 512
		const srcH = img.naturalHeight || 512
		const maxDim = 1024
		const scale = Math.min(1, maxDim / Math.max(srcW, srcH))
		const canvas = document.createElement('canvas')
		canvas.width = Math.max(1, Math.round(srcW * scale))
		canvas.height = Math.max(1, Math.round(srcH * scale))
		canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
		return await new Promise<Blob>((resolve, reject) =>
			canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('toBlob failed')))),
		)
	} finally {
		URL.revokeObjectURL(url)
	}
}

/**
 * Replace SVG buffers referenced by animation layers with rasterized PNGs so
 * the export worker can decode them. Returns the (possibly patched) record.
 */
async function rasterizeAnimationSvgs(
	mediaFiles: Record<string, ArrayBuffer>,
): Promise<Record<string, ArrayBuffer>> {
	const project = editorState.project
	if (!project) return mediaFiles

	for (const layer of project.layers) {
		if (layer.kind !== 'animation' || !layer.svgRef) continue
		const file = editorState.mediaFiles.get(layer.svgRef)
		if (!file || !file.name.toLowerCase().endsWith('.svg')) continue
		if (!mediaFiles[layer.svgRef]) continue
		try {
			const png = await rasterizeSvg(file)
			mediaFiles[layer.svgRef] = await png.arrayBuffer()
		} catch {
			// Keep the original buffer; the worker may still handle it.
		}
	}
	return mediaFiles
}

function cleanupMediaElements(): void {
	for (const el of editorState.audioElements.values()) {
		el.pause()
		el.src = ''
	}
	editorState.audioElements = new SvelteMap()

	for (const el of editorState.videoElements.values()) {
		el.pause()
		el.src = ''
	}
	editorState.videoElements = new SvelteMap()
	editorState.videoStartTimes = new SvelteMap()

	editorState.imageElements = new SvelteMap()
	editorState.waveformData = new SvelteMap()

	for (const url of objectUrls) {
		URL.revokeObjectURL(url)
	}
	objectUrls = []
}

// ---------------------------------------------------------------------------
// Playback engine
// ---------------------------------------------------------------------------

let rafId: number | null = null
let lastWallMs = 0

/**
 * Start/stop/resync video layers against the current project time. A video
 * layer is active only within [startTime, startTime + its content duration);
 * outside that window it is paused (and the renderer hides it). Inside, it is
 * (re)started and kept roughly in sync with project time. Video currentTime is
 * always clamped to ≥ 0 so a positive startTime never seeks to a negative time.
 */
function syncVideoPlayback(): void {
	for (const [path, el] of editorState.videoElements) {
		const st = editorState.videoStartTimes.get(path) ?? 0
		const dur = Number.isFinite(el.duration) ? el.duration : Infinity
		const t = editorState.currentTime
		const inWindow = t >= st && t < st + dur
		if (inWindow) {
			if (el.paused) {
				const target = Math.max(0, t - st)
				if (Math.abs(el.currentTime - target) > 0.1) el.currentTime = target
				el.playbackRate = editorState.playbackRate
				void el.play()
			}
		} else if (!el.paused) {
			el.pause()
		}
	}
}

function playbackTick(): void {
	if (!editorState.playing) return

	const now = performance.now()
	const dt = ((now - lastWallMs) / 1000) * editorState.playbackRate
	lastWallMs = now

	// Master clock: audio when present (most reliable — plays the whole
	// timeline). Otherwise an active, playing video. When neither is running
	// (e.g. before a positive-startTime video begins, with no audio) advance by
	// wall-clock delta so the timeline keeps moving instead of snapping forward
	// to the video's startTime. Audio currentTime has the audioOffset baked in,
	// so we subtract it to recover the canonical project time.
	const audioSource = editorState.audioElements.values().next().value
	if (audioSource) {
		const offsetSec = appSettings.audioOffsetMs / 1000
		editorState.currentTime = audioSource.currentTime - offsetSec
	} else {
		let clocked = false
		for (const [path, el] of editorState.videoElements) {
			if (!el.paused && !el.ended) {
				const st = editorState.videoStartTimes.get(path) ?? 0
				editorState.currentTime = el.currentTime + st
				clocked = true
				break
			}
		}
		if (!clocked) editorState.currentTime += dt
	}

	// Stop at end
	if (editorState.duration > 0 && editorState.currentTime >= editorState.duration) {
		pausePlayback()
		return
	}

	// Start/stop video layers as their visible windows are entered/left.
	syncVideoPlayback()

	// Metronome click track
	const tempo = editorState.project?.tempo
	if (appSettings.metronomeEnabled && tempo && tempo.bpm > 0) {
		metronomeTick({
			mediaTime: editorState.currentTime,
			bpm: tempo.bpm,
			beatsPerMeasure: tempo.beatsPerMeasure,
			anchor: tempo.anchor,
			rate: editorState.playbackRate,
			volume: appSettings.metronomeVolume,
			audioOffset: appSettings.audioOffsetMs / 1000,
		})
	}

	rafId = requestAnimationFrame(playbackTick)
}

export function startPlayback(): void {
	if (editorState.playing) return
	editorState.playing = true
	resetMetronome()
	lastWallMs = performance.now()

	const offsetSec = appSettings.audioOffsetMs / 1000

	for (const el of editorState.audioElements.values()) {
		el.currentTime = editorState.currentTime + offsetSec
		el.playbackRate = editorState.playbackRate
		el.play()
	}
	// Position videos to the current project time; syncVideoPlayback (run here
	// and each tick) starts/stops them based on their visible window.
	for (const [path, el] of editorState.videoElements) {
		const st = editorState.videoStartTimes.get(path) ?? 0
		el.currentTime = Math.max(0, editorState.currentTime - st)
		el.playbackRate = editorState.playbackRate
	}
	syncVideoPlayback()

	rafId = requestAnimationFrame(playbackTick)
}

export function pausePlayback(): void {
	editorState.playing = false
	if (rafId != null) {
		cancelAnimationFrame(rafId)
		rafId = null
	}
	for (const el of editorState.audioElements.values()) el.pause()
	for (const el of editorState.videoElements.values()) el.pause()
}

export function togglePlayback(): void {
	if (editorState.playing) {
		pausePlayback()
	} else {
		startPlayback()
	}
}

export function seekTo(time: number): void {
	const clamped = Math.max(0, Math.min(time, editorState.duration || Infinity))
	editorState.currentTime = clamped
	resetMetronome()

	const offsetSec = appSettings.audioOffsetMs / 1000

	for (const el of editorState.audioElements.values()) {
		el.currentTime = clamped + offsetSec
	}
	for (const [path, el] of editorState.videoElements) {
		const videoStartTime = editorState.videoStartTimes.get(path) ?? 0
		el.currentTime = Math.max(0, clamped - videoStartTime)
	}
}

export function skipForward(seconds: number = 5): void {
	seekTo(editorState.currentTime + seconds)
}

export function skipBackward(seconds: number = 5): void {
	seekTo(editorState.currentTime - seconds)
}

export function setPlaybackRate(rate: number): void {
	editorState.playbackRate = rate
	for (const el of editorState.audioElements.values()) el.playbackRate = rate
	for (const el of editorState.videoElements.values()) el.playbackRate = rate
}

// ---------------------------------------------------------------------------
// Autosave — debounced write to OPFS
// ---------------------------------------------------------------------------

let saveTimeout: ReturnType<typeof setTimeout> | null = null
const SAVE_DELAY = 1500 // ms

// ---------------------------------------------------------------------------
// Undo / Redo (project snapshot history)
// ---------------------------------------------------------------------------

export interface HistoryEntry {
	ts: number
	label: string
	snapshot: string
}
const undoStack: HistoryEntry[] = $state([])
const redoStack: HistoryEntry[] = $state([])
let lastUndoPush = 0
const UNDO_LIMIT = 120

function historyLabel(): string {
	const p = editorState.project
	if (!p) return 'alteração'
	const tab = editorState.activeTab
	if (tab === 'lyrics') return p.activeLyrics === 'parody' ? 'letra: paródia' : 'letra: original'
	if (tab === 'timing') return 'sincronia'
	if (tab === 'media') return 'mídia'
	if (tab === 'plugins') return 'plugin'
	if (tab === 'settings') return 'configurações'
	return 'alteração'
}

export function pushUndo(coalesceKey?: string): void {
	const p = editorState.project
	if (!p) return
	const now = Date.now()
	// Coalesce rapid typing bursts into a single undo step.
	if (coalesceKey === 'typing' && now - lastUndoPush < 800 && undoStack.length > 0) {
		lastUndoPush = now
		return
	}
	undoStack.push({ ts: now, label: historyLabel(), snapshot: JSON.stringify(p) })
	if (undoStack.length > UNDO_LIMIT) undoStack.shift()
	redoStack.length = 0
	lastUndoPush = now
}

export function canUndo(): boolean {
	return undoStack.length > 0
}
export function canRedo(): boolean {
	return redoStack.length > 0
}
export function getUndoHistory(): HistoryEntry[] {
	return undoStack
}
export function getRedoHistory(): HistoryEntry[] {
	return redoStack
}

export function undo(): void {
	const p = editorState.project
	if (!p || undoStack.length === 0) return
	const currentActive = p.activeLyrics
	redoStack.push({ ts: Date.now(), label: historyLabel(), snapshot: JSON.stringify(p) })
	const prev = undoStack.pop()!
	const restored = JSON.parse(prev.snapshot) as Project
	// Keep the current view (original/parody) to avoid disorienting switches.
	restored.activeLyrics = currentActive
	editorState.project = restored
	editorState.dirty = true
	scheduleSave()
}

export function redo(): void {
	const p = editorState.project
	if (!p || redoStack.length === 0) return
	const currentActive = p.activeLyrics
	undoStack.push({ ts: Date.now(), label: historyLabel(), snapshot: JSON.stringify(p) })
	const next = redoStack.pop()!
	const restored = JSON.parse(next.snapshot) as Project
	restored.activeLyrics = currentActive
	editorState.project = restored
	editorState.dirty = true
	scheduleSave()
}

export function jumpToHistory(index: number): void {
	// index in undoStack (0 = oldest). Restore that state; move newer ones to redo.
	const p = editorState.project
	if (!p || index < 0 || index >= undoStack.length) return
	const currentActive = p.activeLyrics
	const target = undoStack[index]
	const moved = undoStack.splice(index)
	// moved[0] is target; rest (including current) go to redo in reverse
	redoStack.push({ ts: Date.now(), label: historyLabel(), snapshot: JSON.stringify(p) })
	for (let i = moved.length - 1; i >= 1; i--) redoStack.push(moved[i])
	const restored = JSON.parse(target.snapshot) as Project
	restored.activeLyrics = currentActive
	editorState.project = restored
	editorState.dirty = true
	scheduleSave()
}

export function markDirty(pushHistory: boolean | Event = false, coalesceKey?: string): void {
	const push = pushHistory === true
	if (push) pushUndo(coalesceKey)
	editorState.dirty = true
	scheduleSave()
}

function scheduleSave(): void {
	if (!browser) return
	if (saveTimeout) clearTimeout(saveTimeout)
	saveTimeout = setTimeout(async () => {
		saveTimeout = null
		if (editorState.projectId && editorState.project) {
			await saveProject(editorState.projectId, editorState.project)
			editorState.dirty = false
		}
	}, SAVE_DELAY)
}

/** Force an immediate save (e.g. before navigating away). */
export async function flushSave(): Promise<void> {
	if (saveTimeout) {
		clearTimeout(saveTimeout)
		saveTimeout = null
	}
	if (editorState.projectId && editorState.project) {
		await saveProject(editorState.projectId, editorState.project)
		editorState.dirty = false
	}
}

// ---------------------------------------------------------------------------
// Media management (add / remove / toggle)
// ---------------------------------------------------------------------------

const mimeToExtension: Record<string, string> = {
	'audio/mpeg': 'mp3',
	'audio/wav': 'wav',
	'audio/flac': 'flac',
	'image/jpeg': 'jpg',
	'image/png': 'png',
	'image/gif': 'gif',
	'image/webp': 'webp',
	'video/mp4': 'mp4',
	'video/webm': 'webm',
}

const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mkv', 'avi', 'mov'])
const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'avif'])

export async function addMediaFile(file: File): Promise<void> {
	if (!editorState.projectId || !editorState.project) return

	const uuid = crypto.randomUUID()
	const ext =
		mimeToExtension[file.type] ?? file.name.split('.').pop() ?? file.type.split('/')[1] ?? 'bin'
	const storedPath = `${uuid}.${ext}`

	await addMediaToProject(editorState.projectId, storedPath, file)
	editorState.mediaFiles.set(storedPath, file)

	const mimeKind = file.type.split('/')[0]

	if (mimeKind === 'video' || VIDEO_EXTENSIONS.has(ext)) {
		const layer: VideoLayer = {
			kind: 'video',
			path: storedPath,
			name: file.name,
			volume: 0,
			enabled: true,
			opacity: 1,
			startTime: 0,
		}
		editorState.project.layers.push(layer)
	} else if (mimeKind === 'image' || IMAGE_EXTENSIONS.has(ext)) {
		const layer: ImageLayer = {
			kind: 'image',
			path: storedPath,
			name: file.name,
			enabled: true,
			opacity: 1,
			scale: 1,
			x: 0,
			y: 0,
			rotation: 0,
		}
		editorState.project.layers.push(layer)
	} else {
		const entry: AudioEntry = {
			kind: 'audio',
			path: storedPath,
			name: file.name,
			volume: 1,
			enabled: true,
		}
		editorState.project.audio.push(entry)
	}

	markDirty()
	await initMediaElements()
}

/** Attach a custom hero SVG to an animation layer (stored in project media). */
export async function setAnimationSvg(layerIndex: number, file: File): Promise<void> {
	if (!editorState.projectId || !editorState.project) return
	const layer = editorState.project.layers[layerIndex]
	if (!layer || layer.kind !== 'animation') return

	const uuid = crypto.randomUUID()
	const ext = file.name.split('.').pop()?.toLowerCase() ?? 'svg'
	const storedPath = `${uuid}.${ext}`
	await addMediaToProject(editorState.projectId, storedPath, file)
	editorState.mediaFiles.set(storedPath, file)

	if (layer.svgRef) await removeFileFromOpfs(layer.svgRef)
	layer.svgRef = storedPath
	markDirty()
	await initMediaElements()
}

/** Detach the custom hero SVG from an animation layer. */
export async function removeAnimationSvg(layerIndex: number): Promise<void> {
	const project = editorState.project
	if (!project) return
	const layer = project.layers[layerIndex]
	if (!layer || layer.kind !== 'animation' || !layer.svgRef) return
	await removeFileFromOpfs(layer.svgRef)
	layer.svgRef = undefined
	markDirty()
	await initMediaElements()
}

async function removeFileFromOpfs(path: string): Promise<void> {
	if (!editorState.projectId) return
	editorState.mediaFiles.delete(path)
	try {
		const root = await navigator.storage.getDirectory()
		const projectsDir = await root.getDirectoryHandle('projects')
		const projectDir = await projectsDir.getDirectoryHandle(editorState.projectId)
		await projectDir.removeEntry(path)
	} catch {
		// File may already be gone
	}
}

export async function removeLayer(index: number): Promise<void> {
	if (!editorState.projectId || !editorState.project) return

	const layer = editorState.project.layers[index]
	if ('path' in layer) {
		await removeFileFromOpfs(layer.path)
	}

	editorState.project.layers.splice(index, 1)
	markDirty()
	await initMediaElements()
}

export async function removeAudio(index: number): Promise<void> {
	if (!editorState.projectId || !editorState.project) return

	const entry = editorState.project.audio[index]
	await removeFileFromOpfs(entry.path)

	editorState.project.audio.splice(index, 1)
	markDirty()
	await initMediaElements()
}

export async function toggleLayerEnabled(index: number): Promise<void> {
	if (!editorState.project) return

	const layer = editorState.project.layers[index]
	if ('enabled' in layer) {
		layer.enabled = !layer.enabled
		markDirty()
		await initMediaElements()
	}
}

export async function toggleAudioEnabled(index: number): Promise<void> {
	if (!editorState.project) return

	editorState.project.audio[index].enabled = !editorState.project.audio[index].enabled
	markDirty()
	await initMediaElements()
}

export function moveLayer(fromIndex: number, toIndex: number): void {
	if (!editorState.project) return
	const layers = editorState.project.layers
	if (fromIndex < 0 || fromIndex >= layers.length) return
	if (toIndex < 0 || toIndex >= layers.length) return

	const [moved] = layers.splice(fromIndex, 1)
	layers.splice(toIndex, 0, moved)
	markDirty()
}

// ---------------------------------------------------------------------------
// Text element management
// ---------------------------------------------------------------------------

/** State for the inline text element editor popup. */
export const textElementEditor = $state<{
	/** ID of the text element being edited, or null if none. */
	elementId: string | null
	/** Anchor position for the popup (viewport coords). */
	anchorX: number
	anchorY: number
}>({
	elementId: null,
	anchorX: 0,
	anchorY: 0,
})

/** State for the inline countdown editor popup. */
export const countdownEditor = $state<{
	/** ID of the countdown being edited, or null if none. */
	countdownId: string | null
	/** Anchor position for the popup (viewport coords). */
	anchorX: number
	anchorY: number
}>({
	countdownId: null,
	anchorX: 0,
	anchorY: 0,
})

export const tempoEditor = $state<{
	/** Whether the tempo popover is open. */
	open: boolean
	/** Anchor position for the popup (viewport coords). */
	anchorX: number
	anchorY: number
}>({
	open: false,
	anchorX: 0,
	anchorY: 0,
})

export function addTextElement(element: TextElement): void {
	if (!editorState.project) return
	editorState.project.textElements.push(element)
	markDirty()
}

export function removeTextElement(id: string): void {
	if (!editorState.project) return
	const idx = editorState.project.textElements.findIndex((e) => e.id === id)
	if (idx !== -1) {
		editorState.project.textElements.splice(idx, 1)
		markDirty()
	}
}

// ---------------------------------------------------------------------------
// Countdowns
// ---------------------------------------------------------------------------

export function addCountdown(countdown: Countdown): void {
	if (!editorState.project) return
	editorState.project.countdowns.push(countdown)
	markDirty()
}

/**
 * Build and add a new countdown at the current playhead.
 *
 * Grid: if the project has a tempo set, the new countdown inherits the global
 * BPM/anchor and gets a one-measure window at the playhead; otherwise it copies
 * the grid from an existing countdown (or falls back to the default bpm).
 * Style: copied from the most recent existing countdown when one exists, else
 * the defaults.
 */
export function createCountdownAtPlayhead(): void {
	const project = editorState.project
	if (!project) return
	const now = editorState.currentTime
	const tempo = project.tempo
	const tempoSet = tempo.bpm > 0
	const existing = project.countdowns.at(-1)

	// Style settings: everything except id, grid (anchor/interval), and window.
	const {
		x,
		y,
		fontFamily,
		fontWeight,
		fontStyle,
		fontSize,
		color,
		outlineWidth,
		outlineColor,
		opacity,
		fadeIn,
		fadeOut,
	} = existing ?? defaultCountdown

	let anchor: number
	let bpm: number
	let start: number
	let end: number

	if (tempoSet) {
		bpm = tempo.bpm
		anchor = tempo.anchor
		const interval = 60 / bpm
		// One-measure window: snap to the measure boundary at/before the playhead.
		const measure = tempo.beatsPerMeasure * interval
		const m = Math.floor((now - anchor) / measure + 1e-9)
		start = anchor + m * measure
		// Pull end back half a beat so exactly beatsPerMeasure numerals land in the
		// window (a full-measure window would also include the next downbeat).
		end = start + (tempo.beatsPerMeasure - 0.5) * interval
	} else if (existing) {
		bpm = existing.bpm
		anchor = existing.anchor
		start = now
		end = now + 3.5 * (existing.bpm > 0 ? 60 / existing.bpm : 0.5)
	} else {
		bpm = defaultCountdown.bpm
		anchor = now
		start = now
		end = now + 3.5 * (60 / defaultCountdown.bpm)
	}

	addCountdown({
		id: crypto.randomUUID(),
		anchor,
		bpm,
		start,
		end,
		x,
		y,
		fontFamily,
		fontWeight,
		fontStyle,
		fontSize,
		color,
		outlineWidth,
		outlineColor,
		opacity,
		fadeIn,
		fadeOut,
	})
}

export function removeCountdown(id: string): void {
	if (!editorState.project) return
	const idx = editorState.project.countdowns.findIndex((c) => c.id === id)
	if (idx !== -1) {
		editorState.project.countdowns.splice(idx, 1)
		markDirty()
	}
}

export function updateCountdown(id: string, patch: Partial<Countdown>): void {
	if (!editorState.project) return
	const cd = editorState.project.countdowns.find((c) => c.id === id)
	if (!cd) return
	Object.assign(cd, patch)
	markDirty()
}

// ---------------------------------------------------------------------------
// Interlude timing overrides
// ---------------------------------------------------------------------------

/** Get the manual timing override for an interlude ordinal, if any. */
export function getInterludeOverride(ordinal: number): InterludeTiming | undefined {
	return editorState.project?.interludes.find((o) => o.index === ordinal)
}

/** Pin one edge of an interlude's window (start or end) to an explicit time. */
export function setInterludeEdge(ordinal: number, edge: 'start' | 'end', value: number): void {
	const project = editorState.project
	if (!project) return
	let override = project.interludes.find((o) => o.index === ordinal)
	if (!override) {
		override = { index: ordinal }
		project.interludes.push(override)
	}
	override[edge] = value
	markDirty()
}

/** Reset one edge of an interlude's window back to auto. Drops the entry if both edges become auto. */
export function resetInterludeEdge(ordinal: number, edge: 'start' | 'end'): void {
	const project = editorState.project
	if (!project) return
	const idx = project.interludes.findIndex((o) => o.index === ordinal)
	if (idx === -1) return
	const override = project.interludes[idx]
	override[edge] = undefined
	if (override.start == null && override.end == null) {
		project.interludes.splice(idx, 1)
	}
	markDirty()
}

// ---------------------------------------------------------------------------
// Export state
// ---------------------------------------------------------------------------

import { compile } from '$lib/kary/export/compiler'
import type { ExportProgressMessage } from '$lib/kary/export/messages'

export type ExportStatus =
	| 'idle'
	| 'compiling'
	| 'preparing'
	| 'rendering'
	| 'encoding'
	| 'done'
	| 'error'
	| 'cancelled'

export const exportState = $state<{
	status: ExportStatus
	progress: ExportProgressMessage | null
	result: ArrayBuffer | null
	/** Set when a native render finishes — the file is already on disk. */
	outputPath: string | null
	error: string | null
}>({
	status: 'idle',
	progress: null,
	result: null,
	outputPath: null,
	error: null,
})

let exportWorker: Worker | null = null
let nativeProgressWs: WebSocket | null = null

export async function startExport(fps: number = 30): Promise<void> {
	if (!editorState.project || !editorState.projectId) return

	exportState.status = 'compiling'
	exportState.progress = null
	exportState.result = null
	exportState.outputPath = null
	exportState.error = null

	try {
		// Audio features for reactive backgrounds must exist before compiling.
		await ensureAudioFeatures()

		// Compile on the main thread (fast, not rendering)
		const program = compile(editorState.project, editorState.duration, fps)
		attachAudioFeatures(program)

		// Gather media files as ArrayBuffers for transfer to the worker
		const mediaFiles: Record<string, ArrayBuffer> = {}
		for (const [path, file] of editorState.mediaFiles) {
			mediaFiles[path] = await file.arrayBuffer()
		}
		await rasterizeAnimationSvgs(mediaFiles)

		// Gather font data — for now we send the bundled font
		const fontData: Record<string, ArrayBuffer | string> = {}
		// The font is loaded via CSS in the main thread. For the worker, we
		// need to pass the font file data so it can register it with FontFace.
		// We fetch the font file from the bundled asset path.
		const style = editorState.project.style
		const fontKey = `${style.fontFamily}:${style.fontWeight}`
		try {
			// fontData[fontKey] = `local(${JSON.stringify(style.fontFamily)})`
		} catch {
			// Font will fall back to system fonts in the worker
		}

		// Create and start the worker
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		exportWorker = new Worker(new URL('$lib/kary/export/worker.ts', import.meta.url), {
			type: 'module',
		})

		exportState.status = 'rendering'

		exportWorker.onmessage = (e) => {
			const msg = e.data
			switch (msg.type) {
				case 'progress':
					exportState.progress = msg
					if (msg.phase === 'preparing') {
						exportState.status = 'preparing'
					} else if (msg.phase === 'encoding') {
						exportState.status = 'encoding'
					} else {
						exportState.status = 'rendering'
					}
					break
				case 'complete':
					exportState.status = 'done'
					exportState.result = msg.videoBuffer
					cleanupExportWorker()
					break
				case 'error':
					exportState.status = 'error'
					exportState.error = msg.message
					cleanupExportWorker()
					break
				case 'cancelled':
					exportState.status = 'cancelled'
					cleanupExportWorker()
					break
			}
		}

		exportWorker.onerror = (e) => {
			exportState.status = 'error'
			exportState.error = e.message || 'Worker error'
			cleanupExportWorker()
		}

		// Transfer media ArrayBuffers to avoid copying
		const transferables = Object.values(mediaFiles).concat(
			Object.values(fontData).filter((d) => d instanceof ArrayBuffer),
		)
		exportWorker.postMessage({ type: 'start', program, mediaFiles, fontData }, transferables)
	} catch (err) {
		exportState.status = 'error'
		exportState.error = String(err)
	}
}

export interface StartNativeExportOptions {
	fps: number
	crf: number
	preset: string
	encoder: string
	scale: number
	/** Output file name; required for headless daemons, used as the dialog default otherwise. */
	filename: string
	port?: number
}

/** Render via a local kary-render daemon instead of the in-browser WASM path. */
export async function startNativeExport(opts: StartNativeExportOptions): Promise<void> {
	if (!editorState.project || !editorState.projectId) return

	exportState.status = 'compiling'
	exportState.progress = null
	exportState.result = null
	exportState.outputPath = null
	exportState.error = null

	try {
		const { generateExportBundle } = await import('$lib/kary/export/bundle')
		const { submitNativeRender, openNativeProgress } = await import('$lib/kary/export/nativeClient')

		// Audio features for reactive backgrounds must exist before compiling.
		await ensureAudioFeatures()
		const program = compile(editorState.project, editorState.duration, opts.fps)
		attachAudioFeatures(program)

		// Only send media referenced by enabled layers/audio.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const enabledPaths = new Set<string>()
		for (const layer of editorState.project.layers) {
			if ('enabled' in layer && !layer.enabled) continue
			if ('path' in layer && layer.path) enabledPaths.add(layer.path)
			if (layer.kind === 'animation' && layer.svgRef) enabledPaths.add(layer.svgRef)
		}
		for (const entry of editorState.project.audio) {
			if (entry.enabled) enabledPaths.add(entry.path)
		}

		const mediaFiles: Record<string, ArrayBuffer> = {}
		for (const [path, file] of editorState.mediaFiles) {
			if (enabledPaths.has(path)) {
				mediaFiles[path] = await file.arrayBuffer()
			}
		}

		const zip = await generateExportBundle(program, mediaFiles)

		exportState.status = 'preparing'

		const { jobId } = await submitNativeRender(
			zip,
			{
				fps: opts.fps,
				crf: opts.crf,
				preset: opts.preset,
				encoder: opts.encoder,
				scale: opts.scale,
			},
			opts.filename,
			opts.port,
		)

		exportState.status = 'rendering'

		nativeProgressWs = openNativeProgress(
			jobId,
			{
				onProgress: (msg) => {
					exportState.progress = msg
					if (msg.phase === 'preparing') exportState.status = 'preparing'
					else if (msg.phase === 'encoding') exportState.status = 'encoding'
					else exportState.status = 'rendering'
				},
				onComplete: (outputPath) => {
					exportState.status = 'done'
					exportState.outputPath = outputPath
					cleanupNativeProgress()
				},
				onError: (message) => {
					exportState.status = 'error'
					exportState.error = message
					cleanupNativeProgress()
				},
				onCancelled: () => {
					exportState.status = 'cancelled'
					cleanupNativeProgress()
				},
			},
			opts.port,
		)
	} catch (err) {
		exportState.status = 'error'
		exportState.error = String(err)
		cleanupNativeProgress()
	}
}

export function cancelExport(): void {
	if (exportWorker) {
		exportWorker.postMessage({ type: 'cancel' })
	}
	// Closing the progress socket signals the daemon to cancel.
	if (nativeProgressWs) {
		exportState.status = 'cancelled'
		cleanupNativeProgress()
	}
}

function cleanupNativeProgress(): void {
	if (nativeProgressWs) {
		nativeProgressWs.onmessage = null
		nativeProgressWs.onerror = null
		nativeProgressWs.close()
		nativeProgressWs = null
	}
}

function cleanupExportWorker(): void {
	if (exportWorker) {
		exportWorker.terminate()
		exportWorker = null
	}
}

export function downloadExportResult(filename?: string): void {
	if (!exportState.result) return

	const blob = new Blob([exportState.result], { type: 'video/mp4' })
	const url = URL.createObjectURL(blob)
	const a = document.createElement('a')
	a.href = url
	a.download = filename ?? `${editorState.project?.metadata.title ?? 'export'}.mp4`
	a.click()
	URL.revokeObjectURL(url)
}

export function resetExportState(): void {
	exportState.status = 'idle'
	exportState.progress = null
	exportState.result = null
	exportState.outputPath = null
	exportState.error = null
}

/** Save the project to OPFS then download it as a .kary archive. */
export async function downloadKaryArchive(): Promise<void> {
	if (!editorState.project || !editorState.projectId) return

	await flushSave()
	const toastId = toast.loading('Saving project archive…')
	try {
		const blob = await exportProjectAsKary(editorState.projectId)
		const title = editorState.project.metadata.title || 'project'
		const url = URL.createObjectURL(blob)
		const a = document.createElement('a')
		a.href = url
		a.download = `${title}.kary`
		a.click()
		URL.revokeObjectURL(url)
		toast.success('Archive saved.', { id: toastId })
	} catch (e) {
		toast.error('Failed to save archive.', { id: toastId })
		console.error(e)
	}
}

export async function downloadExportBundle(fps: number): Promise<void> {
	if (!editorState.project || !editorState.projectId) return

	editorState.bundlingExport = true
	try {
		const { generateExportBundle } = await import('$lib/kary/export/bundle')

		await ensureAudioFeatures()
		const program = compile(editorState.project, editorState.duration, fps)
		attachAudioFeatures(program)

		// Only include media files referenced by enabled layers/audio
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const enabledPaths = new Set<string>()
		for (const layer of editorState.project.layers) {
			if ('enabled' in layer && !layer.enabled) continue
			if ('path' in layer && layer.path) enabledPaths.add(layer.path)
			if (layer.kind === 'animation' && layer.svgRef) enabledPaths.add(layer.svgRef)
		}
		for (const entry of editorState.project.audio) {
			if (entry.enabled) enabledPaths.add(entry.path)
		}

		const mediaFiles: Record<string, ArrayBuffer> = {}
		for (const [path, file] of editorState.mediaFiles) {
			if (enabledPaths.has(path)) {
				mediaFiles[path] = await file.arrayBuffer()
			}
		}

		const blob = await generateExportBundle(program, mediaFiles)
		const url = URL.createObjectURL(blob)
		const a = document.createElement('a')
		a.href = url
		a.download = `${editorState.project.metadata.title || 'export'}.kary-export`
		a.click()
		URL.revokeObjectURL(url)
	} finally {
		editorState.bundlingExport = false
	}
}
