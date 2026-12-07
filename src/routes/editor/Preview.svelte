<script lang="ts">
	import { detectLayoutIssues } from '$lib/kary/layout-issues'
	import type { Segment } from '$lib/kary/lyrics/layout'
	import { buildPaddedLines, computeLineHeight } from '$lib/kary/lyrics/layout'
	import {
		assignSlotPositions,
		computeSegmentEvents,
		querySegmentSlots,
		type SlotSnapshot,
	} from '$lib/kary/lyrics/slots'
	import { compile } from '$lib/kary/export/compiler'
	import { ProgramRenderer } from '$lib/kary/render/renderer'
	import { buildStaticSlotStates } from '$lib/kary/render/static'
	import { onMount, untrack } from 'svelte'
	import {
		appSettings,
		compilePreviewProgram,
		editorState,
		layoutIssues,
		lyricsSegments,
		parsedLyrics,
		saveAppSettings,
		togglePlayback,
		skipBackward,
		skipForward,
		setPlaybackRate,
		seekTo,
	} from './state.svelte'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	import CornersOutIcon from 'phosphor-svelte/lib/CornersOutIcon'
	import CornersInIcon from 'phosphor-svelte/lib/CornersInIcon'
	import PlayIcon from 'phosphor-svelte/lib/PlayIcon'
	import PauseIcon from 'phosphor-svelte/lib/PauseIcon'
	import RewindIcon from 'phosphor-svelte/lib/RewindIcon'
	import FastForwardIcon from 'phosphor-svelte/lib/FastForwardIcon'

	let canvasEl = $state<HTMLCanvasElement>()
	let containerEl = $state<HTMLDivElement>()
	let ctx = $state<CanvasRenderingContext2D | null>(null)

	// Canvas resolution (internal rendering size)
	const CANVAS_W = 1920
	const CANVAS_H = 1080

	// Frame cache for video layers — stores the last decoded frame per video path
	// so that scrubbing always shows the most recent frame instead of black.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const videoFrameCache = new Map<string, OffscreenCanvas>()

	// Performance metrics for the debug overlay
	const PERF_HISTORY_SIZE = 120 // ~2 seconds at 60fps
	const perfFrameTimes: number[] = [] // circular buffer of frame durations (ms)
	const perfDrawTimes: number[] = [] // circular buffer of draw durations (ms)
	let perfLastTimestamp = 0
	let perfWriteIdx = 0
	let perfFrameCount = 0

	// Standard refresh rates in Hz, used to snap detected display rate
	const KNOWN_REFRESH_RATES = [240, 165, 144, 120, 90, 75, 60, 30]
	/** Detected display refresh rate in Hz (updated every 60 frames). */
	let perfDetectedHz = 60
	/** Frame budget in ms derived from the detected refresh rate. */
	let perfFrameBudget = 1000 / 60

	// Full-screen mode state
	let isFullscreen = $state(false)
	let controlsVisible = $state(true)
	let mouseTimeout: ReturnType<typeof setTimeout> | null = null

	let seekProgress = $derived(
		editorState.duration > 0 ? (editorState.currentTime / editorState.duration) * 100 : 0,
	)
	let seekBarEl = $state<HTMLDivElement>()
	let seekDragging = $state(false)

	function formatTime(seconds: number): string {
		if (!isFinite(seconds) || seconds < 0) seconds = 0
		const mins = Math.floor(seconds / 60)
		const secs = seconds % 60
		return `${mins}:${secs.toFixed(3).padStart(6, '0')}`
	}

	function handleMouseMove() {
		if (!isFullscreen) return
		controlsVisible = true
		if (mouseTimeout) clearTimeout(mouseTimeout)
		mouseTimeout = setTimeout(() => {
			if (!seekDragging) {
				controlsVisible = false
			}
		}, 2500)
	}

	function toggleFullscreen() {
		if (!document.fullscreenElement) {
			containerEl?.requestFullscreen()
		} else {
			document.exitFullscreen()
		}
	}

	function handleSeekBarClick(e: MouseEvent) {
		if (!seekBarEl || editorState.duration <= 0) return
		const rect = seekBarEl.getBoundingClientRect()
		const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
		seekTo(ratio * editorState.duration)
	}

	function handleSeekBarMouseDown(e: MouseEvent) {
		if (editorState.duration <= 0) return
		e.preventDefault()
		seekDragging = true
		handleSeekBarClick(e)
		document.addEventListener('mousemove', handleSeekBarDrag)
		document.addEventListener('mouseup', handleSeekBarMouseUp)
	}

	function handleSeekBarDrag(e: MouseEvent) {
		if (!seekBarEl || !seekDragging) return
		const rect = seekBarEl.getBoundingClientRect()
		const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
		seekTo(ratio * editorState.duration)
	}

	function handleSeekBarMouseUp() {
		seekDragging = false
		document.removeEventListener('mousemove', handleSeekBarDrag)
		document.removeEventListener('mouseup', handleSeekBarMouseUp)
		// Trigger hide timeout since mouse might stop moving after up
		handleMouseMove()
	}

	// ---------------------------------------------------------------------------
	// Canvas Preview Drawing
	// ---------------------------------------------------------------------------
	//
	// The preview executes the same compiled Program as the export pipeline:
	// the project is compiled (see $lib/kary/export/compiler — it documents the
	// slot/batch algorithm) into an instruction stream and rendered each frame
	// by the shared ProgramRenderer ($lib/kary/render/renderer). This makes the
	// preview an exact WYSIWYG of the export output, and a live validator of
	// the compiler.
	//
	// The Program recompiles automatically (memoized $derived) whenever any
	// project data it reads changes — compile() is pure, synchronous, and does
	// no canvas measurement, so recompiling even per-frame during a timing drag
	// stays well within the frame budget.
	//
	// When no timings exist, a static preview of the first M lines is shown via
	// the renderer's setStaticSlots override (deliberately NOT part of the
	// Program — exports must not show frozen lyrics).
	// ---------------------------------------------------------------------------

	/** fps is carried in SETUP for export frame iteration; the preview renders per rAF tick. */
	const PREVIEW_FPS = 60

	// Compiles through the state helper so reactive audio features (computed
	// once per audio file) are attached — preview matches export exactly.
	const program = $derived.by(() => compilePreviewProgram(PREVIEW_FPS))

	const staticSlots = $derived.by(() => {
		const project = editorState.project
		if (!project || project.timing.length > 0) return null
		const lines = lyricsSegments().flatMap((s) => s.groups.flatMap((g) => g.lines))
		if (lines.length === 0) return null
		const M = Math.max(1, project.overlay.lines || 1)
		return buildStaticSlotStates(lines, project.style, M, CANVAS_H)
	})

	let renderer: ProgramRenderer | null = null
	let lastProgram: ReturnType<typeof compile> | null = null

	onMount(() => {
		if (canvasEl) {
			ctx = canvasEl.getContext('2d')
			canvasEl.width = CANVAS_W
			canvasEl.height = CANVAS_H
		}

		let frameId: number
		function renderLoop(timestamp: DOMHighResTimeStamp) {
			if (perfLastTimestamp > 0) {
				const dt = timestamp - perfLastTimestamp
				if (perfFrameCount < PERF_HISTORY_SIZE) {
					perfFrameTimes.push(dt)
					perfFrameCount++
				} else {
					perfFrameTimes[perfWriteIdx] = dt
				}
				perfWriteIdx = (perfWriteIdx + 1) % PERF_HISTORY_SIZE

				// Re-detect display refresh rate every 60 frames once we have enough data
				if (perfFrameCount >= 10 && perfFrameCount % 60 === 0) {
					const n = Math.min(perfFrameCount, PERF_HISTORY_SIZE)
					const sorted = perfFrameTimes.slice(0, n).sort((a, b) => a - b)
					const median = sorted[Math.floor(n / 2)]
					const measuredHz = 1000 / median
					// Snap to the nearest known refresh rate
					let best = KNOWN_REFRESH_RATES[0]
					for (const hz of KNOWN_REFRESH_RATES) {
						if (Math.abs(hz - measuredHz) < Math.abs(best - measuredHz)) best = hz
					}
					perfDetectedHz = best
					perfFrameBudget = 1000 / best
				}
			}
			perfLastTimestamp = timestamp

			const drawStart = performance.now()
			drawFrame()
			const drawEnd = performance.now()
			const drawDt = drawEnd - drawStart

			// Record draw time into the same slot as the frame time
			const dtIdx = (perfWriteIdx - 1 + PERF_HISTORY_SIZE) % PERF_HISTORY_SIZE
			if (perfFrameCount <= PERF_HISTORY_SIZE) {
				if (perfDrawTimes.length < perfFrameCount) {
					perfDrawTimes.push(drawDt)
				} else {
					perfDrawTimes[dtIdx] = drawDt
				}
			} else {
				perfDrawTimes[dtIdx] = drawDt
			}

			frameId = requestAnimationFrame(renderLoop)
		}
		frameId = requestAnimationFrame(renderLoop)

		const handleFullscreenChange = () => {
			isFullscreen = !!document.fullscreenElement
			if (isFullscreen) {
				handleMouseMove() // Show controls initially
			} else {
				if (mouseTimeout) clearTimeout(mouseTimeout)
				controlsVisible = true
			}
		}
		document.addEventListener('fullscreenchange', handleFullscreenChange)

		return () => {
			cancelAnimationFrame(frameId)
			document.removeEventListener('fullscreenchange', handleFullscreenChange)
			if (mouseTimeout) clearTimeout(mouseTimeout)
			document.removeEventListener('mousemove', handleSeekBarDrag)
			document.removeEventListener('mouseup', handleSeekBarMouseUp)
		}
	})

	// ---------------------------------------------------------------------------
	// Layout issue detection — runs reactively when project data changes
	// ---------------------------------------------------------------------------

	// Reactively update layout issues when project data changes
	$effect(() => {
		const project = editorState.project
		void parsedLyrics()
		void lyricsSegments()
		if (!project) {
			untrack(() => {
				layoutIssues.list = []
			})
			return
		}
		// Read every style/overlay field that detectLayoutIssues uses so
		// Svelte's fine-grained reactivity tracks them.
		void project.style.fontWeight
		void project.style.textSize
		void project.style.fontFamily
		void project.style.letterSpacing
		void project.style.lineSpacing
		void project.style.padding
		void project.style.fadeDuration
		void project.overlay.lines
		void project.overlay.batch
		void project.overlay.predraw
		void project.overlay.postdraw
		void project.timing.length
		for (const o of project.interludes) {
			void o.start
			void o.end
		}
		void editorState.duration

		untrack(() => {
			layoutIssues.list = detectLayoutIssues(
				project,
				parsedLyrics(),
				lyricsSegments(),
				editorState.duration,
			)
		})
	})

	function drawFrame(): void {
		if (!ctx || !canvasEl) return
		const project = editorState.project
		const prog = program
		if (!project || !prog) {
			renderer = null
			lastProgram = null
			ctx.fillStyle = '#000'
			ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)
			return
		}

		if (!renderer) {
			renderer = new ProgramRenderer(prog, ctx)
			lastProgram = prog
		} else if (prog !== lastProgram) {
			renderer.setProgram(prog)
			lastProgram = prog
		}

		updateMedia(project)
		renderer.setStaticSlots(staticSlots)
		renderer.setDebug(appSettings.debugView)
		renderer.renderFrame(editorState.currentTime)

		// --- Debug overlay (computed live, independent of the Program) ---
		if (appSettings.debugView) {
			const currentTime = editorState.currentTime
			const dbg = computeDebugState(project, currentTime)
			drawDebugOverlay(
				ctx,
				project.style,
				dbg.slots,
				dbg.totalSlots,
				dbg.segmentIndex,
				dbg.batchIndex,
				dbg.batchSize,
				currentTime,
			)
		}
	}

	/**
	 * Feed the renderer the current media sources: live video frames (copied
	 * from the project's HTMLVideoElements into per-path canvases so scrubbing
	 * shows the last good frame) and decoded images.
	 */
	function updateMedia(project: NonNullable<typeof editorState.project>): void {
		if (!renderer) return
		for (const layer of project.layers) {
			if ('enabled' in layer && !layer.enabled) continue

			if (layer.kind === 'video') {
				const video = editorState.videoElements.get(layer.path)
				if (!video) continue

				// Visible only within [startTime, startTime + content duration).
				// Outside that window the layer is hidden (no frame fed) so it stays
				// invisible before the video starts and after its content ends.
				const dur = Number.isFinite(video.duration) ? video.duration : Infinity
				const t = editorState.currentTime
				const visible = t >= layer.startTime && t < layer.startTime + dur
				if (!visible) {
					renderer.removeMedia(layer.path)
					continue
				}

				// Update frame cache when the video has a decoded frame
				if (video.readyState >= 2) {
					let cache = videoFrameCache.get(layer.path)
					if (!cache || cache.width !== video.videoWidth || cache.height !== video.videoHeight) {
						cache = new OffscreenCanvas(video.videoWidth, video.videoHeight)
						videoFrameCache.set(layer.path, cache)
					}
					cache.getContext('2d')!.drawImage(video, 0, 0)
				}

				// Feed from cache (last good frame within the window)
				const cached = videoFrameCache.get(layer.path)
				if (cached) renderer.setMedia(layer.path, cached)
			} else if (layer.kind === 'image') {
				const img = editorState.imageElements.get(layer.path)
				if (img && img.complete) renderer.setMedia(layer.path, img)
			} else if (layer.kind === 'animation' && layer.svgRef) {
				const img = editorState.imageElements.get(layer.svgRef)
				if (img && img.complete) renderer.setMedia(layer.svgRef, img)
			}
		}
	}

	// ---------------------------------------------------------------------------
	// Debug overlay slot inspection
	// ---------------------------------------------------------------------------
	// The overlay needs DisplayLine details (line index, sublines) that the
	// Program's SlotStates don't carry, so it recomputes slot occupancy live
	// via the shared slot algorithm. Only runs when the debug view is enabled.
	// ---------------------------------------------------------------------------

	interface DebugState {
		slots: (SlotSnapshot | null)[]
		totalSlots: number
		segmentIndex: number
		batchIndex: number
		batchSize: number
	}

	function computeDebugState(
		project: NonNullable<typeof editorState.project>,
		currentTime: number,
	): DebugState {
		const segments = lyricsSegments()
		const overlay = project.overlay
		const style = project.style
		const M = Math.max(1, overlay.lines || 1)
		const B = Math.max(1, overlay.batch || 1)

		// Static preview: mirror the renderer's static slots, annotated with lines.
		if (project.timing.length === 0) {
			const lines = segments.flatMap((s) => s.groups.flatMap((g) => g.lines))
			const slots = (staticSlots ?? []).map((s, i) => ({
				line: lines[i],
				drawTime: -Infinity,
				clearTime: Infinity,
				y: s.y,
				height: s.height,
			}))
			return {
				slots,
				totalSlots: slots.length,
				segmentIndex: -1,
				batchIndex: -1,
				batchSize: 0,
			}
		}

		const result = computeSlots(
			segments,
			M,
			B,
			overlay.predraw,
			overlay.postdraw,
			style.fadeDuration,
			currentTime,
			style,
		)
		if (!result) {
			return { slots: [], totalSlots: 0, segmentIndex: -1, batchIndex: -1, batchSize: B }
		}
		return {
			slots: result.slots,
			totalSlots: result.totalSlots,
			segmentIndex: result.segmentIndex,
			batchIndex: result.batchIndex,
			batchSize: B,
		}
	}

	/**
	 * Compute which lines occupy which slots at time T, using the batched
	 * slot algorithm (see $lib/kary/lyrics/slots).
	 *
	 * Returns an object with the slot array and effective slot count for layout,
	 * or null if nothing is visible.
	 *
	 * When a segment has fewer lines than M, the slot array is sized to the
	 * actual line count so the renderer can align them properly (vertically
	 * centered, bottom-aligned, etc.) instead of clustering at the top of
	 * an M-slot layout.
	 */
	function computeSlots(
		segments: Segment[],
		M: number,
		B: number,
		P: number,
		Q: number,
		F: number,
		T: number,
		style: NonNullable<typeof editorState.project>['style'],
	): {
		slots: (SlotSnapshot | null)[]
		totalSlots: number
		segmentIndex: number
		batchIndex: number
	} | null {
		for (let si = 0; si < segments.length; si++) {
			const segment = segments[si]
			// Flatten segment lines for quick access
			const lines = segment.groups.flatMap((g) => g.lines)
			if (lines.length === 0) continue

			// Skip segments entirely in the future (first line predraw not reached)
			if (lines[0].start !== -1 && T < lines[0].start - P && lines.length > M) continue
			// Skip segments entirely in the past (last line postdraw + fade expired)
			const lastLine = lines[lines.length - 1]
			if (lastLine.end !== -1 && T > lastLine.end + Q + F) continue

			// Small segment special case: when fewer lines than M, use N slots
			// so the renderer can align them according to verticalPosition.
			const effectiveSlots = Math.min(lines.length, M)
			const events = computeSegmentEvents(segment, effectiveSlots, B, P, Q, F)
			assignSlotPositions(events, {
				getLineHeight: (l) => computeLineHeight(l, style),
				lineSpacing: style.lineSpacing,
				canvasHeight: CANVAS_H,
				padding: style.padding,
				verticalPosition: style.verticalPosition,
			})
			const slots = querySegmentSlots(events, effectiveSlots, T, F)

			// Only one segment can be visible at a time (breaks clear screen)
			if (slots.some((s) => s !== null)) {
				// Compute current batch index from the slot contents
				let batchIdx = 0
				const padded = buildPaddedLines(segment, effectiveSlots, B)
				if (padded.length > effectiveSlots) {
					// Find which batch window we're in based on slot contents
					for (const slot of slots) {
						if (slot) {
							const linePos = padded.findIndex((l) => l !== null && l.index === slot.line.index)
							if (linePos >= effectiveSlots) {
								batchIdx = Math.max(batchIdx, Math.floor((linePos - effectiveSlots) / B) + 1)
							}
						}
					}
				}
				return { slots, totalSlots: effectiveSlots, segmentIndex: si, batchIndex: batchIdx }
			}
		}

		return null
	}

	// ---------------------------------------------------------------------------
	// Debug overlay
	// ---------------------------------------------------------------------------

	/** Debug style constants. */
	const DEBUG_FONT = '600 22px "Commit Mono", monospace'
	const DEBUG_SMALL_FONT = '400 16px "Commit Mono", monospace'
	const DEBUG_SLOT_COLORS = [
		'rgba(59, 130, 246, 0.15)', // blue
		'rgba(34, 197, 94, 0.15)', // green
		'rgba(168, 85, 247, 0.15)', // purple
		'rgba(249, 115, 22, 0.15)', // orange
		'rgba(236, 72, 153, 0.15)', // pink
		'rgba(20, 184, 166, 0.15)', // teal
	]
	const DEBUG_SLOT_BORDER_COLORS = [
		'rgba(59, 130, 246, 0.6)',
		'rgba(34, 197, 94, 0.6)',
		'rgba(168, 85, 247, 0.6)',
		'rgba(249, 115, 22, 0.6)',
		'rgba(236, 72, 153, 0.6)',
		'rgba(20, 184, 166, 0.6)',
	]

	function drawDebugOverlay(
		c: CanvasRenderingContext2D,
		style: NonNullable<typeof editorState.project>['style'],
		slotContents: (SlotSnapshot | null)[],
		totalSlots: number,
		segmentIndex: number,
		batchIndex: number,
		batchSize: number,
		currentTime: number,
	): void {
		const padding = style.padding
		const slotPadding = Math.min(16, style.lineSpacing / 2)

		c.save()

		// Draw slot boundaries and labels. y + height come from the snapshot
		// (precomputed by assignSlotPositions). Empty slots have no
		// geometry, so we only outline occupied slots — matches what the
		// renderer actually paints.
		for (let i = 0; i < totalSlots; i++) {
			const info = slotContents[i]
			if (!info) continue

			const y = info.y
			const h = info.height
			const colorIdx = i % DEBUG_SLOT_COLORS.length

			// Slot background
			c.fillStyle = DEBUG_SLOT_COLORS[colorIdx]
			c.fillRect(0, y - slotPadding, CANVAS_W, h + slotPadding * 2)

			// Slot border
			c.strokeStyle = DEBUG_SLOT_BORDER_COLORS[colorIdx]
			c.lineWidth = 1
			c.setLineDash([4, 4])
			c.strokeRect(0, y - slotPadding, CANVAS_W, h + slotPadding * 2)
			c.setLineDash([])

			// Slot label on the left
			c.font = DEBUG_FONT
			c.textAlign = 'left'
			c.textBaseline = 'top'
			c.fillStyle = DEBUG_SLOT_BORDER_COLORS[colorIdx]
			c.fillText(`S${i + 1}`, 8, y + 2)
			c.font = DEBUG_SMALL_FONT
			c.fillText(`Draw  ${info.drawTime?.toFixed(3) ?? '-'}`, 8, y + 22 + 8)
			c.fillText(`Clear ${info.clearTime?.toFixed(3) ?? '-'}`, 8, y + 22 + 16 + 12)
			c.fillText(`h=${h.toFixed(0)} y=${y.toFixed(0)}`, 8, y + 22 + 16 + 12 + 18)

			// Line info on the right
			c.font = DEBUG_FONT
			c.textAlign = 'right'
			const label = `L${info.line.index}`
			c.fillStyle = 'rgba(255, 255, 255, 0.7)'
			c.fillText(label, CANVAS_W - 8, y + 2)

			// Subline annotation hints on the right under the line index.
			if (info.line.sublines.length > 0) {
				c.font = DEBUG_SMALL_FONT
				let yOff = y + 22 + 8
				for (const sub of info.line.sublines) {
					const tag = sub.kind === 'ruby' ? 'ruby' : `tr${sub.langTag ? ' ' + sub.langTag : ''}`
					c.fillText(`[${tag}]`, CANVAS_W - 8, yOff)
					yOff += 18
				}
			}
		}

		// Draw padding boundaries
		c.strokeStyle = 'rgba(255, 100, 100, 0.4)'
		c.lineWidth = 1
		c.setLineDash([8, 4])
		// Top padding
		c.beginPath()
		c.moveTo(0, padding)
		c.lineTo(CANVAS_W, padding)
		c.stroke()
		// Bottom padding
		c.beginPath()
		c.moveTo(0, CANVAS_H - padding)
		c.lineTo(CANVAS_W, CANVAS_H - padding)
		c.stroke()
		// Left padding
		c.beginPath()
		c.moveTo(padding, 0)
		c.lineTo(padding, CANVAS_H)
		c.stroke()
		// Right padding
		c.beginPath()
		c.moveTo(CANVAS_W - padding, 0)
		c.lineTo(CANVAS_W - padding, CANVAS_H)
		c.stroke()
		c.setLineDash([])

		// Timer info (top-left corner)
		c.font = DEBUG_FONT
		c.textAlign = 'left'
		c.fillStyle = 'rgba(0, 0, 0, 0.6)'
		c.textBaseline = 'top'
		const timeText = `T=${currentTime.toFixed(3)}s`
		const timeMetrics = c.measureText(timeText)
		c.fillRect(8, 8, timeMetrics.width + 12, 30)
		c.fillStyle = 'rgba(255, 255, 255, 0.9)'
		c.fillText(timeText, 14, 13)

		// Segment / batch info overlay (top-right corner)
		c.textAlign = 'right'
		c.fillStyle = 'rgba(0, 0, 0, 0.6)'
		const infoText =
			segmentIndex >= 0
				? `Seg ${segmentIndex + 1} | Batch ${batchIndex + 1} | B=${batchSize}`
				: 'Static preview'
		const infoMetrics = c.measureText(infoText)
		c.fillRect(CANVAS_W - infoMetrics.width - 20, 8, infoMetrics.width + 12, 30)
		c.fillStyle = 'rgba(255, 255, 255, 0.9)'
		c.fillText(infoText, CANVAS_W - 14, 13)

		// --- Performance metrics (bottom-left corner) ---
		if (perfFrameCount > 1) {
			const n = Math.min(perfFrameCount, PERF_HISTORY_SIZE)

			// Compute stats
			let sum = 0
			let min = Infinity
			let max = -Infinity
			for (let i = 0; i < n; i++) {
				const v = perfFrameTimes[i]
				sum += v
				if (v < min) min = v
				if (v > max) max = v
			}
			const avg = sum / n
			const fps = 1000 / avg

			// Jitter (standard deviation)
			let variance = 0
			for (let i = 0; i < n; i++) {
				const d = perfFrameTimes[i] - avg
				variance += d * d
			}
			const jitter = Math.sqrt(variance / n)

			// Latest frame time
			const lastIdx = (perfWriteIdx - 1 + PERF_HISTORY_SIZE) % PERF_HISTORY_SIZE
			const lastFrame = perfFrameTimes[lastIdx]

			// Draw time stats
			let drawSum = 0
			let drawMax = -Infinity
			for (let i = 0; i < n; i++) {
				const v = perfDrawTimes[i] ?? 0
				drawSum += v
				if (v > drawMax) drawMax = v
			}
			const drawAvg = drawSum / n
			const lastDraw = perfDrawTimes[lastIdx] ?? 0
			const budgetPct = (drawAvg / perfFrameBudget) * 100

			// Draw stats panel
			const perfLines = [
				`FPS: ${fps.toFixed(1)}  (${perfDetectedHz}Hz display)`,
				`Frame: ${lastFrame.toFixed(1)}ms`,
				`Avg: ${avg.toFixed(1)}ms  Min: ${min.toFixed(1)}ms  Max: ${max.toFixed(1)}ms`,
				`Jitter: ${jitter.toFixed(2)}ms`,
				`Draw: ${lastDraw.toFixed(2)}ms  Avg: ${drawAvg.toFixed(2)}ms  Peak: ${drawMax.toFixed(2)}ms`,
				`Budget: ${budgetPct.toFixed(1)}% of ${perfFrameBudget.toFixed(2)}ms (${perfDetectedHz}Hz)`,
			]

			c.font = DEBUG_SMALL_FONT
			c.textAlign = 'left'

			const perfLineH = 20
			const graphH = 50
			const panelH = perfLines.length * perfLineH + 8 + graphH + 4
			const panelW = 360
			const panelX = 8
			// Move panel to top (below the T= badge) when lyrics occupy the bottom
			const lyricsAtBottom = style.verticalPosition === 'bottom'
			const panelY = lyricsAtBottom ? 48 : CANVAS_H - panelH - 8

			c.fillStyle = 'rgba(0, 0, 0, 0.6)'
			c.fillRect(panelX, panelY, panelW, panelH)

			c.fillStyle = 'rgba(255, 255, 255, 0.9)'
			for (let i = 0; i < perfLines.length; i++) {
				c.fillText(perfLines[i], panelX + 8, panelY + 6 + i * perfLineH)
			}

			// Frame time graph (mini sparkline)
			const graphY = panelY + perfLines.length * perfLineH + 8
			const graphW = panelW - 16
			const graphX = panelX + 8

			// Reference line at detected frame budget
			c.strokeStyle = 'rgba(34, 197, 94, 0.4)'
			c.lineWidth = 1
			c.setLineDash([4, 4])
			const refY = graphY + graphH - (graphH * perfFrameBudget) / max
			c.beginPath()
			c.moveTo(graphX, refY)
			c.lineTo(graphX + graphW, refY)
			c.stroke()
			c.setLineDash([])

			// Draw bars
			const barW = graphW / PERF_HISTORY_SIZE
			for (let i = 0; i < n; i++) {
				// Read in order from oldest to newest
				const idx = n < PERF_HISTORY_SIZE ? i : (perfWriteIdx + i) % PERF_HISTORY_SIZE
				const v = perfDrawTimes[idx]
				const barH = Math.min(graphH, (graphH * v) / max)
				const barX = graphX + i * barW

				// Color: green if within budget, yellow if 2x budget, red otherwise
				if (v <= perfFrameBudget) {
					c.fillStyle = 'rgba(34, 197, 94, 0.7)'
				} else if (v <= perfFrameBudget * 2) {
					c.fillStyle = 'rgba(234, 179, 8, 0.7)'
				} else {
					c.fillStyle = 'rgba(239, 68, 68, 0.7)'
				}
				c.fillRect(barX, graphY + graphH - barH, barW - 1, barH)
			}
		}

		c.restore()
	}
</script>

<div
	class="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-zinc-950 {!isFullscreen &&
		'p-4'}"
	bind:this={containerEl}
	onmousemove={handleMouseMove}
	role="application"
>
	<canvas
		bind:this={canvasEl}
		class="aspect-video max-h-full max-w-full rounded border border-zinc-700 {isFullscreen
			? 'rounded-none border-none'
			: ''}"
		style="image-rendering: auto;"
	></canvas>

	{#if !isFullscreen}
		<div class="absolute top-2 right-2 flex items-center gap-2">
			<button
				class="cursor-pointer rounded px-2 py-1 text-xs font-medium transition-colors {appSettings.debugView
					? 'bg-blue-600 text-white'
					: 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'}"
				onclick={() => {
					appSettings.debugView = !appSettings.debugView
					saveAppSettings()
				}}
			>
				Debug
			</button>
			<button
				class="cursor-pointer rounded bg-zinc-800 p-1 text-zinc-400 transition-colors hover:text-zinc-200"
				onclick={toggleFullscreen}
				title={t('Entrar em tela cheia', 'Enter Fullscreen')}
			>
				<CornersOutIcon class="size-4" />
			</button>
		</div>
	{/if}

	<!-- Fullscreen Control Bar -->
	{#if isFullscreen}
		<div
			class="absolute bottom-8 left-1/2 flex -translate-x-1/2 items-center gap-4 rounded-2xl bg-zinc-900/60 px-6 py-3 shadow-2xl backdrop-blur-md transition-opacity duration-300 {controlsVisible
				? 'opacity-100'
				: 'opacity-0'}"
			onmouseenter={() => {
				if (mouseTimeout) clearTimeout(mouseTimeout)
				controlsVisible = true
			}}
			onmouseleave={handleMouseMove}
			role="toolbar"
			tabindex="0"
			onmousedown={(e) => e.stopPropagation()}
		>
			<!-- Rewind -->
			<button
				class="cursor-pointer rounded-full p-2 text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-50"
				onclick={(e) => {
					e.stopPropagation()
					skipBackward(5)
				}}
				title={t('Voltar 5s', 'Rewind 5s')}
			>
				<RewindIcon class="size-6" weight="fill" />
			</button>

			<!-- Play / Pause -->
			<button
				class="flex h-12 w-12 cursor-pointer items-center justify-center rounded-full bg-zinc-100 text-zinc-900 shadow-md transition-all hover:scale-105 hover:bg-white"
				onclick={(e) => {
					e.stopPropagation()
					togglePlayback()
				}}
			>
				{#if editorState.playing}
					<PauseIcon class="size-6" weight="fill" />
				{:else}
					<PlayIcon class="size-6" weight="fill" />
				{/if}
			</button>

			<!-- Fast forward -->
			<button
				class="cursor-pointer rounded-full p-2 text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-50"
				onclick={(e) => {
					e.stopPropagation()
					skipForward(5)
				}}
				title={t('Avançar 5s', 'Forward 5s')}
			>
				<FastForwardIcon class="size-6" weight="fill" />
			</button>

			<!-- Seek bar -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="group relative mx-2 flex h-2 w-64 cursor-pointer items-center rounded-full bg-zinc-700"
				bind:this={seekBarEl}
				onmousedown={(e) => {
					e.stopPropagation()
					handleSeekBarMouseDown(e)
				}}
			>
				<div
					class="pointer-events-none h-full rounded-l-full bg-zinc-300 transition-none"
					style="width: {seekProgress}%"
				></div>
				<div
					class="pointer-events-none absolute top-1/2 h-4 w-4 -translate-1/2 scale-0 rounded-full bg-white shadow transition-transform group-hover:scale-100"
					style="left: {seekProgress}%"
				></div>
			</div>

			<!-- Time display -->
			<span class="w-14 text-center font-mono text-sm font-medium text-zinc-300">
				{formatTime(editorState.currentTime).split('.')[0]}
			</span>

			<div class="mx-2 h-6 w-px bg-zinc-700"></div>

			<!-- Playback rate -->
			<div class="flex items-center gap-1">
				{#each [0.5, 1, 1.5, 2] as rate (rate)}
					<button
						class="cursor-pointer rounded-lg px-2 py-1 font-mono text-xs font-semibold transition-colors
							{editorState.playbackRate === rate
							? 'bg-zinc-700 text-zinc-50'
							: 'text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300'}"
						onclick={(e) => {
							e.stopPropagation()
							setPlaybackRate(rate)
						}}
						title={t(`${rate}x velocidade`, `${rate}x playback speed`)}
					>
						{rate}x
					</button>
				{/each}
			</div>

			<div class="mx-2 h-6 w-px bg-zinc-700"></div>

			<!-- Debug -->
			<button
				class="cursor-pointer rounded-full p-2 transition-colors {appSettings.debugView
					? 'bg-blue-400/10 text-blue-400'
					: 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'}"
				onclick={(e) => {
					e.stopPropagation()
					appSettings.debugView = !appSettings.debugView
					saveAppSettings()
				}}
				title={t('Ativar/desativar sobreposição de depuração', 'Toggle Debug Overlay')}
			>
				<span class="font-mono text-xs font-bold">DBG</span>
			</button>

			<!-- Exit Fullscreen -->
			<button
				class="cursor-pointer rounded-full p-2 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
				onclick={(e) => {
					e.stopPropagation()
					toggleFullscreen()
				}}
				title={t('Sair da tela cheia', 'Exit Fullscreen')}
			>
				<CornersInIcon class="size-6" />
			</button>
		</div>
	{/if}
</div>
