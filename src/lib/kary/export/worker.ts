// ---------------------------------------------------------------------------
// Export Web Worker — receives a compiled Program + media files, renders
// frames onto an OffscreenCanvas, and encodes the result to MP4 via FFmpeg
// WASM. Reports progress back to the main thread.
// ---------------------------------------------------------------------------

import { FFmpeg } from '@ffmpeg/ffmpeg'
import { toBlobURL } from '@ffmpeg/util'
import type { MainToWorkerMessage, StartExportMessage, WorkerToMainMessage } from './messages'
import { ProgramRenderer } from '../render/renderer'
import type { BgVideoDef, Program } from './isa'

// ---------------------------------------------------------------------------
// FFmpeg WASM URLs — imported via Vite's ?url suffix
// ---------------------------------------------------------------------------
// In a worker context we can't use Vite's static import syntax directly.
// The main thread passes these URLs or we import them at build time.
// For now, we rely on the main thread or use importScripts-compatible paths.
// The FFmpeg WASM files are loaded via blob URLs created from the static imports.

let cancelled = false
let ffmpeg: FFmpeg | null = null

function debug(message: string, data?: unknown): void {
	if (data !== undefined) {
		console.debug(`[export-worker] ${message}`, data)
		return
	}
	console.debug(`[export-worker] ${message}`)
}

// ---------------------------------------------------------------------------
// Video layer types & helpers
// ---------------------------------------------------------------------------

/** Metadata for a staged video file. */
interface VideoInfo {
	/** mediaRef (path) from the BG_LAYER instruction */
	mediaRef: string
	/** Filename in FFmpeg virtual FS */
	fsFilename: string
	/** Video width in pixels */
	width: number
	/** Video height in pixels */
	height: number
	/** Video duration in seconds */
	duration: number
	/** Opacity from the layer definition */
	opacity: number
	/** Volume for audio extraction */
	volume: number
	/** Start time offset in seconds */
	startTime: number
}

/**
 * Probe a video file staged in the FFmpeg FS to extract width, height, and
 * duration by parsing FFmpeg log output from a brief inspection pass.
 */
async function probeVideoInfo(
	ff: FFmpeg,
	fsFilename: string,
): Promise<{ width: number; height: number; duration: number }> {
	let width = 0
	let height = 0
	let duration = 0

	const logs: string[] = []
	const logHandler = ({ message }: { message: string }) => {
		logs.push(message)
	}
	ff.on('log', logHandler)

	// Run a no-output pass that forces FFmpeg to read the file header.
	// -t 0 means decode 0 seconds of output — we just want the stream info logs.
	try {
		await ff.exec(['-i', fsFilename, '-t', '0', '-f', 'null', '-'])
	} catch {
		// FFmpeg returns non-zero because there's "nothing to do", but it still
		// logs the stream info we need.
	}
	ff.off('log', logHandler)

	for (const line of logs) {
		// Parse resolution from e.g. "Stream #0:0: Video: h264 ..., 1920x1080 [SAR ...]"
		const resMatch = line.match(/(\d{2,5})x(\d{2,5})/)
		if (resMatch && !width) {
			width = parseInt(resMatch[1], 10)
			height = parseInt(resMatch[2], 10)
		}
		// Parse duration from e.g. "Duration: 00:03:45.12, start: ..."
		const durMatch = line.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/)
		if (durMatch) {
			duration =
				parseInt(durMatch[1], 10) * 3600 + parseInt(durMatch[2], 10) * 60 + parseFloat(durMatch[3])
		}
	}

	if (!width || !height) {
		throw new Error(`Failed to probe video dimensions for ${fsFilename}`)
	}

	return { width, height, duration }
}

/**
 * Extract raw RGBA frames from a video file for a given frame range.
 * Uses a single FFmpeg call to decode the time range and output a raw RGBA
 * stream, then slices it into individual ImageBitmaps.
 *
 * Accounts for video.startTime: maps project frame indices to video time
 * via videoTime = max(0, projectTime - startTime).
 *
 * @returns Map from frame index to ImageBitmap
 */
async function extractVideoFrames(
	ff: FFmpeg,
	video: VideoInfo,
	startFrame: number,
	endFrame: number,
	fps: number,
	canvasWidth: number,
	canvasHeight: number,
): Promise<Map<number, ImageBitmap>> {
	const frameCount = endFrame - startFrame
	if (frameCount <= 0) return new Map()

	// Map project time to video time: videoTime = max(0, projectTime - startTime)
	const projectStartTime = startFrame / fps
	const projectEndTime = endFrame / fps
	const videoStartTime = Math.max(0, projectStartTime - video.startTime)
	const videoEndTime = Math.max(0, projectEndTime - video.startTime)
	const videoDuration = videoEndTime - videoStartTime

	// If the entire batch is before the video starts, no frames to extract
	if (videoDuration <= 0) return new Map()

	const outputFile = `vframes_${video.mediaRef.replace(/[^a-zA-Z0-9]/g, '_')}.rgba`

	// Use cover-fit dimensions: scale the video so it covers the canvas area
	// while maintaining aspect ratio. We do the scaling in FFmpeg so we don't
	// have to transfer oversized frames.
	const scaleRatio = Math.max(canvasWidth / video.width, canvasHeight / video.height)
	// Round to nearest even (required by many FFmpeg pixel formats)
	const scaledW = Math.round((video.width * scaleRatio) / 2) * 2
	const scaledH = Math.round((video.height * scaleRatio) / 2) * 2

	debug('Extracting video frames', {
		fsFilename: video.fsFilename,
		startFrame,
		endFrame,
		fps,
		videoStartTime,
		videoDuration,
		scaledW,
		scaledH,
		outputFile,
	})
	await ff.exec([
		'-ss',
		String(videoStartTime),
		'-i',
		video.fsFilename,
		'-t',
		String(videoDuration),
		'-vf',
		`scale=${scaledW}:${scaledH},fps=${fps}`,
		'-pix_fmt',
		'rgba',
		'-f',
		'rawvideo',
		'-threads',
		'4',
		'-c:a',
		'copy',
		'-y',
		outputFile,
	])
	let rawData: Uint8Array
	try {
		debug('Reading extracted frames from FFmpeg FS', { outputFile })
		const fileData = await ff.readFile(outputFile)
		rawData =
			fileData instanceof Uint8Array ? fileData : new TextEncoder().encode(fileData as string)
	} catch {
		// No frames produced (e.g., video shorter than requested range)
		return new Map()
	}

	const frameSize = scaledW * scaledH * 4 // RGBA bytes per frame
	const actualFrameCount = Math.floor(rawData.byteLength / frameSize)
	const frames = new Map<number, ImageBitmap>()

	// Compute the project frame index where decoded video frames start
	// (i.e. the first project frame where videoTime >= 0 and we have actual data)
	const firstVideoProjectFrame = Math.max(startFrame, Math.ceil(video.startTime * fps))

	for (let i = 0; i < actualFrameCount && i < frameCount; i++) {
		const offset = i * frameSize

		const frameSlice = rawData.slice(offset, offset + frameSize)
		const pixelData = new Uint8ClampedArray(frameSlice.buffer, frameSlice.byteOffset, frameSize)
		const imageData = new ImageData(pixelData, scaledW, scaledH)
		const bitmap = await createImageBitmap(imageData)
		frames.set(firstVideoProjectFrame + i, bitmap)
	}

	// Project frames before the video starts (startTime > 0) get no frame: the
	// layer is hidden until its startTime rather than freezing the first frame.

	// Clean up the raw file from FFmpeg FS
	try {
		await ff.deleteFile(outputFile)
	} catch {
		/* ignore */
	}

	return frames
}

// ---------------------------------------------------------------------------
// Message handler
// ---------------------------------------------------------------------------

self.onmessage = async (e: MessageEvent<MainToWorkerMessage>) => {
	const msg = e.data
	debug('Received message', { type: msg.type })
	switch (msg.type) {
		case 'start':
			cancelled = false
			debug('Starting export', {
				mediaFileCount: Object.keys(msg.mediaFiles).length,
				fontCount: Object.keys(msg.fontData).length,
			})
			try {
				await runExport(msg.program, msg.mediaFiles, msg.fontData)
				debug('Export finished without throwing')
			} catch (err) {
				if (!cancelled) {
					debug('Export errored', err)
					postMsg({ type: 'error', message: String(err) })
				}
			}
			break
		case 'cancel':
			cancelled = true
			debug('Cancellation requested')
			if (ffmpeg) {
				try {
					ffmpeg.terminate()
					debug('FFmpeg terminated after cancellation')
				} catch {
					/* already terminated */
				}
			}
			postMsg({ type: 'cancelled' })
			break
	}
}

function postMsg(msg: WorkerToMainMessage): void {
	if (msg.type === 'complete') {
		// Transfer the ArrayBuffer to avoid copying
		self.postMessage(msg, { transfer: [msg.videoBuffer] })
	} else {
		self.postMessage(msg)
	}
}

// ---------------------------------------------------------------------------
// Export pipeline
// ---------------------------------------------------------------------------

async function runExport(
	program: Program,
	mediaFiles: StartExportMessage['mediaFiles'],
	fontData: StartExportMessage['fontData'],
): Promise<void> {
	const startTime = performance.now()
	debug('runExport entered')

	// Extract setup parameters
	const setupInstr = program.setup.find((i) => i.op === 'SETUP')
	if (!setupInstr || setupInstr.op !== 'SETUP') {
		throw new Error('Program missing SETUP instruction')
	}

	const { width, height, fps, duration } = setupInstr
	const totalFrames = Math.ceil(duration * fps)
	debug('Resolved setup', { width, height, fps, duration, totalFrames })

	// --- Load fonts ---
	for (const [key, data] of Object.entries(fontData)) {
		const [family, weight] = key.split(':')
		debug('Loading font', {
			key,
			family,
			weight: weight || 'normal',
			src: data instanceof ArrayBuffer ? `${data.byteLength} bytes` : data,
		})
		const face = new FontFace(family, data, {
			weight: weight || 'normal',
		})
		await face.load()
		// Workers have a `fonts` property on the global scope
		;(globalThis as unknown as { fonts: FontFaceSet }).fonts.add(face)
	}

	// --- Create renderer (worker owns the canvas + readback context) ---
	const canvas = new OffscreenCanvas(width, height)
	const maybeCtx = canvas.getContext('2d', { willReadFrequently: true })
	if (!maybeCtx) throw new Error('Failed to create OffscreenCanvas 2D context')
	const ctx = maybeCtx
	const renderer = new ProgramRenderer(program, ctx)

	// --- Decode images ---
	const audioInstructions = program.setup.filter((i) => i.op === 'AUDIO')
	const bgLayers = program.setup.filter((i) => i.op === 'BG_LAYER')
	debug('Discovered media instructions', {
		audioInstructionCount: audioInstructions.length,
		bgLayerCount: bgLayers.length,
	})

	let decodedImageCount = 0
	for (const layerInstr of bgLayers) {
		if (layerInstr.op !== 'BG_LAYER') continue
		const layer = layerInstr.layer
		if (layer.kind === 'image' && mediaFiles[layer.mediaRef]) {
			debug('Decoding image layer', { mediaRef: layer.mediaRef })
			const blob = new Blob([mediaFiles[layer.mediaRef]])
			const bitmap = await createImageBitmap(blob)
			renderer.setMedia(layer.mediaRef, bitmap)
			decodedImageCount++
		} else if (layer.kind === 'animation' && layer.mediaRef && mediaFiles[layer.mediaRef]) {
			// Custom hero SVG (rasterized to PNG on the main thread) — decode the
			// same way as image layers so preview and export match.
			debug('Decoding animation hero SVG', { mediaRef: layer.mediaRef })
			const blob = new Blob([mediaFiles[layer.mediaRef]])
			const bitmap = await createImageBitmap(blob)
			renderer.setMedia(layer.mediaRef, bitmap)
			decodedImageCount++
		}
	}
	debug('Image decode complete', { decodedImageCount })

	// --- Initialize FFmpeg ---
	ffmpeg = new FFmpeg()
	debug('Created FFmpeg instance')
	// Load FFmpeg WASM — we need blob URLs for the core files.
	// The worker receives these as part of the environment or we use
	// dynamic imports. For now, assume the URLs are available.
	await loadFFmpeg(ffmpeg)
	debug('FFmpeg loaded')
	ffmpeg.on('log', ({ message }) => {
		console.debug(`[ffmpeg] ${message}`)
	})

	if (cancelled) return

	// --- Write audio files to FFmpeg virtual FS ---
	const audioRefs: string[] = []
	for (const audioInstr of audioInstructions) {
		if (audioInstr.op !== 'AUDIO') continue
		const buf = mediaFiles[audioInstr.mediaRef]
		if (!buf) continue
		const filename = `audio_${audioRefs.length}.dat`
		debug('Writing audio file to ffmpeg FS', {
			mediaRef: audioInstr.mediaRef,
			filename,
			bytes: buf.byteLength,
		})
		await ffmpeg.writeFile(filename, new Uint8Array(buf))
		audioRefs.push(filename)
	}
	debug('Audio staging complete', { audioFileCount: audioRefs.length })

	// --- Stage video layers: write to FFmpeg FS, probe dimensions, extract audio ---
	const videoLayers: VideoInfo[] = []
	for (const layerInstr of bgLayers) {
		if (layerInstr.op !== 'BG_LAYER') continue
		const layer = layerInstr.layer
		if (layer.kind !== 'video') continue
		const buf = mediaFiles[layer.mediaRef]
		if (!buf) continue

		// Determine a reasonable extension from the mediaRef (e.g. "abc.mp4" → "mp4")
		const ext = layer.mediaRef.includes('.') ? layer.mediaRef.split('.').pop()! : 'mp4'
		const fsFilename = `video_${videoLayers.length}.${ext}`
		debug('Writing video file to ffmpeg FS', {
			mediaRef: layer.mediaRef,
			fsFilename,
			bytes: buf.byteLength,
		})
		await ffmpeg.writeFile(fsFilename, new Uint8Array(buf))

		// Report preparing progress
		postMsg({
			type: 'progress',
			phase: 'preparing',
			currentFrame: 0,
			totalFrames,
			elapsedMs: performance.now() - startTime,
			estimatedRemainingMs: 0,
		})

		// Probe video dimensions and duration
		debug('Probing video info', { fsFilename })
		const info = await probeVideoInfo(ffmpeg, fsFilename)
		debug('Video probe result', { fsFilename, ...info })

		videoLayers.push({
			mediaRef: layer.mediaRef,
			fsFilename,
			width: info.width,
			height: info.height,
			duration: info.duration,
			opacity: layer.opacity,
			volume: layer.volume,
			startTime: layer.startTime,
		})

		// Extract audio from video (if volume > 0) and add to audioRefs
		if (layer.volume > 0) {
			const audioFilename = `video_audio_${videoLayers.length - 1}.aac`
			debug('Extracting audio from video', { fsFilename, audioFilename, volume: layer.volume })
			try {
				const extractArgs = ['-i', fsFilename, '-vn', '-threads', '8']
				if (layer.volume !== 1) {
					extractArgs.push('-af', `volume=${layer.volume}`)
				}
				extractArgs.push('-c:a', 'aac', '-b:a', '192k', '-y', audioFilename)
				await ffmpeg.exec(extractArgs)
				audioRefs.push(audioFilename)
				debug('Video audio extracted', { audioFilename })
			} catch {
				debug('No audio track in video or extraction failed', { fsFilename })
			}
		}
	}
	debug('Video staging complete', { videoLayerCount: videoLayers.length })

	if (cancelled) return

	// --- Render frames in batches and encode incrementally ---
	// Each batch renders BATCH_SIZE frames, encodes them into an MPEG-TS
	// segment, and deletes the raw frames to keep memory bounded.
	//
	// When video layers are present, each batch requires an async FFmpeg call
	// to extract the corresponding video frames before rendering. Since FFmpeg
	// can only run one exec at a time, pipelining is limited to the case where
	// no video layers exist.
	const BATCH_SIZE = 100
	const segmentFiles: string[] = []
	const totalBatches = Math.ceil(totalFrames / BATCH_SIZE)
	const hasVideoLayers = videoLayers.length > 0
	debug('Starting frame rendering', {
		totalFrames,
		batchSize: BATCH_SIZE,
		totalBatches,
		hasVideoLayers,
	})

	// Track the last decoded video frame per layer for freeze-frame when
	// the video is shorter than the export duration
	const lastVideoFrame = new Map<string, ImageBitmap>()

	/**
	 * Extract video frames for all video layers covering a batch range,
	 * and set them on the renderer. For videos shorter than the export,
	 * the last decoded frame is kept (freeze-frame).
	 */
	async function prepareVideoFramesForBatch(bStart: number, bEnd: number): Promise<void> {
		if (!hasVideoLayers || !ffmpeg) return

		for (const video of videoLayers) {
			// Check if any frames in this batch fall within the video's duration
			// accounting for the video's startTime offset
			const batchStartTime = bStart / fps
			const videoTime = Math.max(0, batchStartTime - video.startTime)
			const videoDuration = video.duration

			if (videoTime >= videoDuration) {
				// Video has ended — nothing to extract; setVideoFrameForFrame hides
				// the layer for frames past the content's end.
				continue
			}

			const frames = await extractVideoFrames(ffmpeg, video, bStart, bEnd, fps, width, height)

			// Update last-frame cache and set the first frame on the renderer
			// (individual frames will be set per-frame in the render loop)
			if (frames.size > 0) {
				// Store all extracted frames for per-frame lookup
				;(video as VideoInfo & { _batchFrames?: Map<number, ImageBitmap> })._batchFrames = frames

				// Update freeze-frame with the last frame in this batch
				const maxIdx = Math.max(...frames.keys())
				const prevLast = lastVideoFrame.get(video.mediaRef)
				if (prevLast && !frames.has(prevLast as unknown as number)) {
					prevLast.close()
				}
				lastVideoFrame.set(video.mediaRef, frames.get(maxIdx)!)
			} else {
				// No frames decoded — use freeze-frame
				;(video as VideoInfo & { _batchFrames?: Map<number, ImageBitmap> })._batchFrames = undefined
			}
		}
	}

	/**
	 * Set the correct video frame on the renderer for a specific frame index.
	 */
	function setVideoFrameForFrame(frameIdx: number): void {
		const time = frameIdx / fps
		for (const video of videoLayers) {
			// Visible only within [startTime, startTime + content duration).
			// Outside the window the layer is hidden (no frame) so it stays
			// invisible before the video starts and after its content ends.
			const visible = time >= video.startTime && time < video.startTime + video.duration
			if (!visible) {
				renderer.removeMedia(video.mediaRef)
				continue
			}

			const batchFrames = (video as VideoInfo & { _batchFrames?: Map<number, ImageBitmap> })
				._batchFrames
			if (batchFrames) {
				const frame = batchFrames.get(frameIdx)
				if (frame) {
					renderer.setMedia(video.mediaRef, frame)
				}
				// If no frame at this index, the renderer keeps the previous one
			} else {
				// Keep the last decoded frame (e.g. between sparse batch frames)
				const last = lastVideoFrame.get(video.mediaRef)
				if (last) {
					renderer.setMedia(video.mediaRef, last)
				}
			}
		}
	}

	/**
	 * Release batch video frames (but keep freeze-frame references alive).
	 */
	function releaseBatchVideoFrames(): void {
		for (const video of videoLayers) {
			const batchFrames = (video as VideoInfo & { _batchFrames?: Map<number, ImageBitmap> })
				._batchFrames
			if (batchFrames) {
				for (const [, bmp] of batchFrames) {
					// Don't close the freeze-frame reference
					if (bmp !== lastVideoFrame.get(video.mediaRef)) {
						bmp.close()
					}
				}
				;(video as VideoInfo & { _batchFrames?: Map<number, ImageBitmap> })._batchFrames = undefined
			}
		}
	}

	// Helper: render a range of frames into memory (no FFmpeg calls)
	function renderBatchToMemory(bStart: number, bEnd: number): { name: string; data: Uint8Array }[] {
		const frames: { name: string; data: Uint8Array }[] = []
		for (let frame = bStart; frame < bEnd; frame++) {
			if (cancelled) return frames

			// Set the correct video frame for this frame index
			if (hasVideoLayers) {
				setVideoFrameForFrame(frame)
			}

			const time = frame / fps
			renderer.renderFrame(time)
			const imageData = ctx.getImageData(0, 0, width, height)
			frames.push({
				name: `frame${String(frame).padStart(6, '0')}.raw`,
				data: new Uint8Array(imageData.data.buffer),
			})

			// Report progress periodically
			if (frame % 10 === 0 || frame === totalFrames - 1) {
				const elapsed = performance.now() - startTime
				const framesRemaining = totalFrames - frame - 1
				const msPerFrame = elapsed / (frame + 1)
				postMsg({
					type: 'progress',
					phase: 'rendering',
					currentFrame: frame + 1,
					totalFrames,
					elapsedMs: elapsed,
					estimatedRemainingMs: msPerFrame * framesRemaining,
				})
			}
		}
		return frames
	}

	// Extract video frames for the first batch (if needed)
	if (hasVideoLayers) {
		await prepareVideoFramesForBatch(0, Math.min(BATCH_SIZE, totalFrames))
		if (cancelled) return
	}

	// Render the first batch into memory
	let pendingFrames = renderBatchToMemory(0, Math.min(BATCH_SIZE, totalFrames))
	if (cancelled) return

	// Release video frames from this batch
	if (hasVideoLayers) {
		releaseBatchVideoFrames()
	}

	for (let batchIdx = 0; batchIdx < totalBatches; batchIdx++) {
		if (cancelled) return

		// --- Write pending frames to FFmpeg FS ---
		const frameNames: string[] = []
		for (const f of pendingFrames) {
			await ffmpeg.writeFile(f.name, f.data)
			frameNames.push(f.name)
		}
		pendingFrames = [] // free JS memory for the frame buffers

		// --- Start encoding this batch to MPEG-TS ---
		const segName = `seg${String(batchIdx).padStart(4, '0')}.ts`
		debug('Encoding batch', { batchIdx, frameCount: frameNames.length, segName })

		const encodePromise = ffmpeg.exec([
			'-f',
			'rawvideo',
			'-pix_fmt',
			'rgba',
			'-s',
			`${width}x${height}`,
			'-r',
			String(fps),
			'-i',
			'concat:' + frameNames.join('|'),
			'-c:v',
			'libx264',
			'-threads',
			'8',
			'-preset',
			'medium',
			'-crf',
			'23',
			'-pix_fmt',
			'yuv420p',
			'-an',
			'-y',
			segName,
		])

		// --- While encoding, prepare the NEXT batch ---
		// When video layers exist, we can't pipeline rendering with encoding
		// because both use FFmpeg. However, we can still prepare the next
		// batch's video frames after encoding finishes. Without video layers,
		// we can render the next batch synchronously while FFmpeg encodes.
		const nextBatchStart = (batchIdx + 1) * BATCH_SIZE
		if (!hasVideoLayers && nextBatchStart < totalFrames) {
			const nextBatchEnd = Math.min(nextBatchStart + BATCH_SIZE, totalFrames)
			pendingFrames = renderBatchToMemory(nextBatchStart, nextBatchEnd)
		}

		// --- Wait for encoding to finish ---
		await encodePromise
		segmentFiles.push(segName)

		// --- Delete raw frames from FS to free WASM memory ---
		for (const name of frameNames) {
			try {
				await ffmpeg.deleteFile(name)
			} catch {
				/* ignore */
			}
		}

		// --- For video-enabled exports, extract + render the next batch now ---
		if (hasVideoLayers && nextBatchStart < totalFrames) {
			const nextBatchEnd = Math.min(nextBatchStart + BATCH_SIZE, totalFrames)
			await prepareVideoFramesForBatch(nextBatchStart, nextBatchEnd)
			if (cancelled) return
			pendingFrames = renderBatchToMemory(nextBatchStart, nextBatchEnd)
			releaseBatchVideoFrames()
			if (cancelled) return
		}

		debug('Batch encoded and cleaned up', {
			segName,
			remainingFrames: totalFrames - Math.min((batchIdx + 1) * BATCH_SIZE, totalFrames),
		})
	}

	// Clean up freeze-frame references (the renderer never owns media sources)
	for (const bmp of lastVideoFrame.values()) {
		bmp.close()
	}
	lastVideoFrame.clear()
	renderer.clearMedia()

	if (cancelled) return
	debug('All batches encoded, starting final mux')

	// --- Final mux: concatenate segments + mix audio ---
	postMsg({
		type: 'progress',
		phase: 'encoding',
		currentFrame: totalFrames,
		totalFrames,
		elapsedMs: performance.now() - startTime,
		estimatedRemainingMs: 0,
	})

	// Build concat file list
	const concatList = segmentFiles.map((f) => `file '${f}'`).join('\n')
	await ffmpeg.writeFile('concat_list.txt', concatList)

	const ffmpegArgs: string[] = [
		// Concatenate video segments
		'-f',
		'concat',
		'-safe',
		'0',
		'-i',
		'concat_list.txt',
		'-threads',
		'8',
	]

	// Add audio inputs
	for (const audioFile of audioRefs) {
		ffmpegArgs.push('-i', audioFile)
	}

	// Video: copy (already encoded), just remux
	ffmpegArgs.push('-c:v', 'copy')

	// Mix audio if present
	if (audioRefs.length > 0) {
		if (audioRefs.length === 1) {
			ffmpegArgs.push('-c:a', 'aac', '-b:a', '192k')
		} else {
			// Mix multiple audio tracks
			const filterParts: string[] = []
			for (let i = 0; i < audioRefs.length; i++) {
				filterParts.push(`[${i + 1}:a]`)
			}
			ffmpegArgs.push(
				'-filter_complex',
				`${filterParts.join('')}amix=inputs=${audioRefs.length}:duration=longest`,
				'-c:a',
				'aac',
				'-b:a',
				'192k',
			)
		}
	} else {
		ffmpegArgs.push('-an') // no audio
	}

	ffmpegArgs.push('-y', 'output.mp4')
	debug('Executing ffmpeg', { args: ffmpegArgs })

	await ffmpeg.exec(ffmpegArgs)
	debug('ffmpeg exec complete')

	if (cancelled) return

	// --- Read output ---
	const outputData = await ffmpeg.readFile('output.mp4')
	const videoBuffer =
		outputData instanceof Uint8Array
			? outputData.buffer.slice(
					outputData.byteOffset,
					outputData.byteOffset + outputData.byteLength,
				)
			: new TextEncoder().encode(outputData as string).buffer

	const totalDurationMs = performance.now() - startTime
	debug('Output read complete', {
		outputType: outputData instanceof Uint8Array ? 'Uint8Array' : typeof outputData,
		videoBytes: (videoBuffer as ArrayBuffer).byteLength,
		totalDurationMs,
	})

	// Cleanup segment and concat files
	for (const name of segmentFiles) {
		try {
			await ffmpeg.deleteFile(name)
		} catch {
			/* ignore */
		}
	}
	try {
		await ffmpeg.deleteFile('concat_list.txt')
	} catch {
		/* ignore */
	}
	debug('Deleted segment files', { count: segmentFiles.length })
	for (const name of audioRefs) {
		try {
			await ffmpeg.deleteFile(name)
		} catch {
			/* ignore */
		}
	}
	debug('Deleted audio files', { count: audioRefs.length })
	for (const video of videoLayers) {
		try {
			await ffmpeg.deleteFile(video.fsFilename)
		} catch {
			/* ignore */
		}
	}
	debug('Deleted video files', { count: videoLayers.length })

	postMsg({
		type: 'complete',
		videoBuffer: videoBuffer as ArrayBuffer,
		totalDurationMs,
	})
	debug('Posted completion message')
}

// ---------------------------------------------------------------------------
// FFmpeg loading helper
// ---------------------------------------------------------------------------

async function loadFFmpeg(ff: FFmpeg): Promise<void> {
	// In the worker context, we need to load FFmpeg WASM files.
	// The files are served from the same origin via Vite's asset handling.
	// We use the base URL to construct paths to the WASM files.
	const baseURL = 'https://unpkg.com/@ffmpeg/core-mt@0.12.10/dist/esm'
	debug('Loading ffmpeg core assets', { baseURL })

	await ff.load({
		coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
		wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm'),
		workerURL: await toBlobURL(`${baseURL}/ffmpeg-core.worker.js`, 'text/javascript'),
	})
	debug('ffmpeg core assets loaded')
}
