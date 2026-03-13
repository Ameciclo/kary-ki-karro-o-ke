import { browser } from '$app/environment'
import type { LayoutIssue } from '$lib/kary/layout-issues'
import type {
	AudioEntry,
	BackgroundLayer,
	ImageLayer,
	Project,
	TextElement,
	VideoLayer,
} from '$lib/kary/kary'
import { type AppSettings, loadSettings, saveSettings as persistSettings } from '$lib/kary/settings'
import {
	addMediaToProject,
	exportProjectAsKary,
	loadProject,
	saveProject,
	setLastOpenedProject,
} from '$lib/kary/storage'
import { parseLyrics } from '$lib/kary/lyrics/parser'
import { prepareLines, type Segment } from '$lib/kary/lyrics/layout'
import { SvelteMap } from 'svelte/reactivity'
import { extractWaveform, type WaveformData } from './timeline/waveform'
import toast from 'svelte-french-toast'

/** Editor-wide reactive state shared across editor tabs. */

export const editorState = $state<{
	projectId: string | null
	project: Project | null
	activeTab: 'lyrics' | 'media' | 'timing' | 'settings'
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
// Parsed lyrics + layout (derived, cached — avoids re-parsing every frame)
// ---------------------------------------------------------------------------

/** Parsed lyrics document. Re-derived whenever project.lyrics changes. */
const _parsedLyrics = $derived(editorState.project ? parseLyrics(editorState.project.lyrics) : null)
export function parsedLyrics() {
	return _parsedLyrics
}

/**
 * Lyrics segments with resolved timings.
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

// ---------------------------------------------------------------------------
// App settings (persisted in localStorage)
// ---------------------------------------------------------------------------

export const appSettings: AppSettings = $state(loadSettings())

/** Write current appSettings to localStorage. */
export function saveAppSettings(): void {
	persistSettings($state.snapshot(appSettings))
}

/** Load a project by ID and set it as the active editor project. */
export async function openProject(projectId: string): Promise<boolean> {
	const result = await loadProject(projectId)
	if (!result) return false

	editorState.projectId = projectId
	editorState.project = result.project
	editorState.mediaFiles = result.mediaFiles
	editorState.dirty = false
	editorState.activeTab = 'lyrics'
	editorState.playing = false
	editorState.currentTime = 0
	editorState.duration = 0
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
						editorState.duration = Math.max(editorState.duration, video.duration)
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

function playbackTick(): void {
	if (!editorState.playing) return

	// Sync currentTime from media elements.
	// Prefer video over audio when both are present.
	// Audio elements have the audioOffset baked into their currentTime,
	// so we subtract it to recover the canonical project time.
	const videoSource = editorState.videoElements.values().next().value
	const audioSource = editorState.audioElements.values().next().value
	if (videoSource) {
		const videoPath = editorState.videoElements.entries().next().value![0]
		const videoStartTime = editorState.videoStartTimes.get(videoPath) ?? 0
		editorState.currentTime = videoSource.currentTime + videoStartTime
	} else if (audioSource) {
		const offsetSec = appSettings.audioOffsetMs / 1000
		editorState.currentTime = audioSource.currentTime - offsetSec
	}

	// Stop at end
	if (editorState.duration > 0 && editorState.currentTime >= editorState.duration) {
		pausePlayback()
		return
	}

	rafId = requestAnimationFrame(playbackTick)
}

export function startPlayback(): void {
	if (editorState.playing) return
	editorState.playing = true

	const offsetSec = appSettings.audioOffsetMs / 1000

	for (const el of editorState.audioElements.values()) {
		el.currentTime = editorState.currentTime + offsetSec
		el.playbackRate = editorState.playbackRate
		el.play()
	}
	for (const [path, el] of editorState.videoElements) {
		const videoStartTime = editorState.videoStartTimes.get(path) ?? 0
		const videoTime = Math.max(0, editorState.currentTime - videoStartTime)
		el.currentTime = videoTime
		el.playbackRate = editorState.playbackRate
		if (editorState.currentTime >= videoStartTime) {
			el.play()
		}
	}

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

export function markDirty(): void {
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
	error: string | null
}>({
	status: 'idle',
	progress: null,
	result: null,
	error: null,
})

let exportWorker: Worker | null = null

export async function startExport(fps: number = 30): Promise<void> {
	if (!editorState.project || !editorState.projectId) return

	exportState.status = 'compiling'
	exportState.progress = null
	exportState.result = null
	exportState.error = null

	try {
		// Compile on the main thread (fast, not rendering)
		const program = compile(editorState.project, editorState.duration, fps)

		// Gather media files as ArrayBuffers for transfer to the worker
		const mediaFiles: Record<string, ArrayBuffer> = {}
		for (const [path, file] of editorState.mediaFiles) {
			mediaFiles[path] = await file.arrayBuffer()
		}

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

export function cancelExport(): void {
	if (exportWorker) {
		exportWorker.postMessage({ type: 'cancel' })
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

		const program = compile(editorState.project, editorState.duration, fps)

		// Only include media files referenced by enabled layers/audio
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const enabledPaths = new Set<string>()
		for (const layer of editorState.project.layers) {
			if ('enabled' in layer && !layer.enabled) continue
			if ('path' in layer && layer.path) enabledPaths.add(layer.path)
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
