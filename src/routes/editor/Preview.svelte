<script lang="ts">
	import type { LayoutIssue } from '$lib/kary/layout-issues'
	import type { DisplayLine, Segment } from '$lib/kary/lyrics/layout'
	import { buildPaddedLines } from '$lib/kary/lyrics/layout'
	import {
		computeSegmentEvents,
		querySegmentSlots,
		type SlotSnapshot,
	} from '$lib/kary/lyrics/slots'
	import { onMount, untrack } from 'svelte'
	import {
		appSettings,
		editorState,
		layoutIssues,
		lyricsSegments,
		parsedLyrics,
		saveAppSettings,
	} from './state.svelte'

	let canvasEl = $state<HTMLCanvasElement>()
	let containerEl = $state<HTMLDivElement>()
	let ctx = $state<CanvasRenderingContext2D | null>(null)

	// Canvas resolution (internal rendering size)
	const CANVAS_W = 1920
	const CANVAS_H = 1080

	// Cached offscreen canvases for blur operations (avoid per-frame allocation)
	let blurPaddedCanvas: OffscreenCanvas | null = null
	let blurTempCanvas: OffscreenCanvas | null = null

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

	// ---------------------------------------------------------------------------
	// Canvas Preview Drawing Algorithm
	// ---------------------------------------------------------------------------
	//
	// Terminology:
	//   M  = max lines (overlay.lines) — max lines on screen at once.
	//   B  = batch size (overlay.batch) — lines are shown/hidden B at a time.
	//   Sn = line slot N (1-based, 1 <= n <= M). Each slot has a fixed Y
	//        position on screen; drawing to S1 always appears in the same place.
	//   Ln = line n's start time (from timing data).
	//   Dn = line n's explicit duration (from timing data, may be undefined).
	//   En = if Dn is set, Ln + Dn; else L(n+1) if a next line exists; else
	//        the media duration.
	//   P  = predraw time in seconds (overlay.predraw).
	//   Q  = postdraw time in seconds (overlay.postdraw).
	//   F  = fade duration in seconds (style.fadeDuration). Lines fade in over
	//        F seconds when first drawn to a slot, and fade out over F seconds
	//        when cleared. 0 = instant.
	//   D  = dark text color (style.darkTextColor) — inactive/upcoming text.
	//   C  = text color (style.textColor) — active/completed text.
	//   T  = current playback time.
	//   Z  = index (1-based) of the first visible line in the current window.
	//   Y  = next slot (1-based) to draw a line into. Wraps mod M.
	//
	// Coloring rules (applied per line per frame):
	//   - T < Ln:  entire line drawn in D (not yet started).
	//   - Ln <= T < En:  let X = (T - Ln) / (En - Ln). Draw left X% of the
	//     text in C, remaining in D. Smooth pixel-level partial fill.
	//   - T >= En:  entire line drawn in C (completed).
	//
	// Fade rules (applied per slot per frame):
	//   - When a line is first drawn to a slot, it fades in over F seconds
	//     (opacity 0→1). The fade-in starts at the time the line was drawn.
	//   - When a slot is cleared, the line fades out over F seconds (opacity
	//     1→0). The fade-out starts at the time the slot was cleared.
	//   - Fades apply to the entire line (including outline).
	//
	// Algorithm:
	//   1. On the first render, draw M lines at once (ignore batch size) in
	//      color D into slots S1..SM. Set Z = 1, Y = 1.
	//   2. When ALL lines [Z..Z+B-1] satisfy T >= En + Q, blank slots
	//      SY..S(Y+B-1). Z += B. This step is checked independently every
	//      frame (not gated on step 3).
	//   3. When T >= L(Z+B) - P (first line of the next batch meets predraw),
	//      draw lines [Z+B..Z+2B-1] in color D into SY..S(Y+B-1). Y += B
	//      (mod M). If the previous batch has NOT yet cleared (step 2 condition
	//      not met), force-clear it immediately (ignoring Q).
	//   4. Breaks ([break] command): the lyrics are split into segments at
	//      break boundaries. Each segment is processed independently. After a
	//      break, Y resets to 1 and all slots are cleared (lines before and
	//      after a break must never appear simultaneously).
	//   5. Batch breaks ([batchbreak] command, or section headers): within a
	//      segment, batch breaks pad the current batch with blank lines to fill
	//      the remainder. This resets the batch alignment so the next group of
	//      lines starts at a clean batch boundary. Batch breaks do NOT clear
	//      the screen or reset Y.
	//   6. B is clamped at end-of-document or batch-break if fewer than B
	//      lines remain in the current group.
	//   7. Repeat 2-3 until no more lyrics or media ends.
	//
	// When no timings exist, a static preview of the first M lines is shown.
	// ---------------------------------------------------------------------------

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

		return () => cancelAnimationFrame(frameId)
	})

	// ---------------------------------------------------------------------------
	// Layout issue detection — runs reactively when project data changes
	// ---------------------------------------------------------------------------

	/** Offscreen canvas used for text measurement outside the render loop. */
	let measureCanvas: OffscreenCanvas | null = null
	let measureCtx: OffscreenCanvasRenderingContext2D | null = null

	function getMeasureCtx(): OffscreenCanvasRenderingContext2D | null {
		if (!measureCtx) {
			measureCanvas = new OffscreenCanvas(1, 1)
			measureCtx = measureCanvas.getContext('2d')
		}
		return measureCtx
	}

	/**
	 * Detect layout issues based on the current project state.
	 * This checks for lines overflowing bounds and timing problems.
	 */
	function detectLayoutIssues(): LayoutIssue[] {
		const project = editorState.project
		if (!project) return []

		const style = project.style
		const overlay = project.overlay
		const lyrics = project.lyrics
		if (!lyrics.trim()) return []

		const issues: LayoutIssue[] = []

		const mc = getMeasureCtx()
		if (mc) {
			mc.font = `${style.fontWeight} ${style.textSize}px "${style.fontFamily}", sans-serif`
			mc.letterSpacing = `${style.letterSpacing}px`
		}

		const M = Math.max(1, overlay.lines || 1)
		const lineHeight = style.textSize + style.lineSpacing
		const totalHeight = M * lineHeight - style.lineSpacing
		const availableHeight = CANVAS_H - 2 * style.padding
		const availableWidth = CANVAS_W - 2 * style.padding

		// Check 1: Max lines don't fit vertically
		if (totalHeight > availableHeight) {
			issues.push({
				id: 'lines-overflow',
				severity: 'error',
				message: `Can't fit all ${M} lines on the screen.`,
				suggestion:
					'Decrease max lines, font size, or line spacing to fit within the canvas bounds.',
			})
		}

		// Use the shared parsed doc from state (avoids re-parsing here)
		const doc = parsedLyrics()
		if (!doc) return issues

		// Build display lines for text measurement and timing checks
		const lyricLines: { text: string; index: number }[] = []
		let lyricIndex = 0
		for (const node of doc.nodes) {
			if (node.type === 'lyric') {
				lyricIndex++
				lyricLines.push({ text: node.text, index: lyricIndex })
			}
		}

		// Check 2: Individual lines too long
		if (mc) {
			for (const line of lyricLines) {
				const metrics = mc.measureText(line.text)
				if (metrics.width > CANVAS_W) {
					// Overflows the entire canvas — error
					issues.push({
						id: `line-too-long:${line.index}`,
						severity: 'error',
						message: `Line ${line.index} overflows the canvas.`,
						suggestion: 'Shorten the text or decrease the font size to fix.',
						lineIndex: line.index,
					})
				} else if (metrics.width > availableWidth) {
					// Overflows the padding box but not the canvas — warning
					issues.push({
						id: `line-too-long:${line.index}`,
						severity: 'warning',
						message: `Line ${line.index} is too long to fit within the padding area.`,
						suggestion: 'Shorten the text or decrease the font size to fix.',
						lineIndex: line.index,
					})
				}
			}
		}

		// Check 3: Timing around breaks doesn't allow for fade in/out
		if (style.fadeDuration > 0 && project.timing.length > 0) {
			// Use the shared segments from state (avoids re-running prepareLines here)
			const segments = lyricsSegments()
			const F = style.fadeDuration
			const P = overlay.predraw
			const Q = overlay.postdraw
			const B = Math.max(1, overlay.batch || 1)

			for (let si = 0; si < segments.length - 1; si++) {
				const seg = segments[si]
				const nextSeg = segments[si + 1]

				// Find last timed line in current segment
				const segLines = seg.groups.flatMap((g) => g.lines)
				const nextSegLines = nextSeg.groups.flatMap((g) => g.lines)

				let lastEnd = -1
				let lastLineIdx = -1
				for (const l of segLines) {
					if (l.end !== -1 && l.end > lastEnd) {
						lastEnd = l.end
						lastLineIdx = l.index
					}
				}

				let firstStart = Infinity
				for (const l of nextSegLines) {
					if (l.start !== -1 && l.start < firstStart) {
						firstStart = l.start
					}
				}

				if (lastEnd !== -1 && firstStart !== Infinity) {
					const fadeOutEnds = lastEnd + Q + F
					const fadeInStarts = firstStart - P
					if (fadeOutEnds > fadeInStarts) {
						issues.push({
							id: `fade-timing:${lastLineIdx}`,
							severity: 'warning',
							message: `Timing around [break] after line ${lastLineIdx} doesn't allow for fade in/out.`,
							suggestion: `Set an explicit end time for line ${lastLineIdx}, increase the gap between segments, or decrease the fade duration.\n(end = ${fadeOutEnds.toFixed(2)}s, start = ${fadeInStarts.toFixed(2)}s)`,
							lineIndex: lastLineIdx,
						})
					}
				}
			}

			// Also check within segments: batch transitions.
			// Mirror the exact iteration from computeSegmentSlots so the
			// outgoing/incoming batches match the real slot algorithm.
			for (const segment of segments) {
				const padded = buildPaddedLines(segment, M, B)
				const N = padded.length
				if (N <= M) continue // fits in one screen, no batch cycling

				// Same pointers as computeSegmentSlots
				let batchStart = 0
				let nextDraw = M

				while (nextDraw < N) {
					const remaining = N - nextDraw
					const effectiveB = Math.min(B, remaining)

					// Outgoing batch: padded[batchStart .. batchStart + effectiveB)
					let outMaxEnd = -1
					let outLastIdx = -1
					for (let i = batchStart; i < batchStart + effectiveB && i < N; i++) {
						const l = padded[i]
						if (l !== null && l.end !== -1 && l.end > outMaxEnd) {
							outMaxEnd = l.end
							outLastIdx = l.index
						}
					}

					// Incoming batch: padded[nextDraw .. nextDraw + effectiveB)
					let inMinStart = Infinity
					for (let i = nextDraw; i < nextDraw + effectiveB && i < N; i++) {
						const l = padded[i]
						if (l !== null && l.start !== -1 && l.start < inMinStart) {
							inMinStart = l.start
						}
					}

					if (outMaxEnd !== -1 && inMinStart !== Infinity) {
						const fadeOutEnds = outMaxEnd + Q + F
						const fadeInStarts = inMinStart - P
						if (fadeOutEnds > fadeInStarts && inMinStart - outMaxEnd < F * 2) {
							issues.push({
								id: `batch-fade-timing:${outLastIdx}`,
								severity: 'warning',
								message: `Timing between batches around line ${outLastIdx} doesn't allow for a clean fade transition.`,
								suggestion:
									'Increase the gap between batch boundaries, decrease fade duration, or adjust predraw/postdraw times.' +
									`\n(end = ${fadeOutEnds.toFixed(2)}s, start = ${fadeInStarts.toFixed(2)}s)`,
								lineIndex: outLastIdx,
							})
						}
					}

					batchStart += effectiveB
					nextDraw += effectiveB
				}
			}
		}

		return issues
	}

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

		untrack(() => {
			layoutIssues.list = detectLayoutIssues()
		})
	})

	function drawFrame(): void {
		if (!ctx || !canvasEl) return
		const project = editorState.project
		if (!project) {
			ctx.fillStyle = '#000'
			ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)
			return
		}

		// --- Background layer ---
		drawBackground(ctx, project)

		// --- Text layer ---
		drawLyrics(ctx, project)

		// --- Text elements layer ---
		drawTextElements(ctx, project)

		// --- Debug overlay (always drawn when enabled, even without lyrics) ---
		if (appSettings.debugView) {
			const currentTime = editorState.currentTime
			drawDebugOverlay(
				ctx,
				project.style,
				lastDebugSlots,
				lastDebugTotalSlots,
				lastDebugSegIdx,
				lastDebugBatchIdx,
				lastDebugBatchSize,
				currentTime,
			)
		}
	}

	// Debug overlay state — updated by drawLyrics, consumed by drawFrame
	let lastDebugSlots: (SlotSnapshot | null)[] = []
	let lastDebugTotalSlots = 0
	let lastDebugSegIdx = -1
	let lastDebugBatchIdx = -1
	let lastDebugBatchSize = 0

	function drawBackground(
		c: CanvasRenderingContext2D,
		project: NonNullable<typeof editorState.project>,
	): void {
		// Clear canvas before compositing layers
		c.clearRect(0, 0, CANVAS_W, CANVAS_H)

		// Composite layers bottom-to-top
		for (const layer of project.layers) {
			if ('enabled' in layer && !layer.enabled) continue

			c.save()
			c.globalAlpha = layer.opacity

			switch (layer.kind) {
				case 'color': {
					if (layer.backdropBlur > 0) {
						applyBackdropBlur(c, layer.backdropBlur, (mc, w, h) => {
							mc.fillStyle = layer.color
							mc.fillRect(0, 0, w, h)
						})
					}
					c.fillStyle = layer.color
					c.fillRect(0, 0, CANVAS_W, CANVAS_H)
					break
				}
				case 'gradient': {
					const drawGrad = (
						gc: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
						w: number,
						h: number,
					) => {
						const rad = ((layer.direction - 90) * Math.PI) / 180
						const cx = w / 2
						const cy = h / 2
						const len = Math.sqrt(w * w + h * h) / 2
						const x0 = cx - Math.cos(rad) * len
						const y0 = cy - Math.sin(rad) * len
						const x1 = cx + Math.cos(rad) * len
						const y1 = cy + Math.sin(rad) * len
						const grad = gc.createLinearGradient(x0, y0, x1, y1)
						try {
							grad.addColorStop(layer.stop1, layer.color1)
							grad.addColorStop(layer.stop2, layer.color2)
						} catch {}
						gc.fillStyle = grad
						gc.fillRect(0, 0, w, h)
					}
					if (layer.backdropBlur > 0) {
						applyBackdropBlur(c, layer.backdropBlur, drawGrad)
					}
					drawGrad(c, CANVAS_W, CANVAS_H)
					break
				}
				case 'video': {
					const video = editorState.videoElements.get(layer.path)
					if (!video) break

					// Update frame cache when the video has a decoded frame
					if (video.readyState >= 2) {
						let cache = videoFrameCache.get(layer.path)
						if (!cache || cache.width !== video.videoWidth || cache.height !== video.videoHeight) {
							cache = new OffscreenCanvas(video.videoWidth, video.videoHeight)
							videoFrameCache.set(layer.path, cache)
						}
						cache.getContext('2d')!.drawImage(video, 0, 0)
					}

					// Always draw from cache (last good frame)
					const cached = videoFrameCache.get(layer.path)
					if (cached) {
						const vw = cached.width
						const vh = cached.height
						const scale = Math.max(CANVAS_W / vw, CANVAS_H / vh)
						const dw = vw * scale
						const dh = vh * scale
						const dx = (CANVAS_W - dw) / 2
						const dy = (CANVAS_H - dh) / 2
						c.drawImage(cached, dx, dy, dw, dh)
					}
					break
				}
				case 'image': {
					const img = editorState.imageElements.get(layer.path)
					if (img && img.complete) {
						c.save()
						// Position at center + offset
						c.translate(CANVAS_W / 2 + layer.x, CANVAS_H / 2 + layer.y)
						if (layer.rotation) {
							c.rotate((layer.rotation * Math.PI) / 180)
						}
						// Scale: 1.0 = fill width
						const drawW = CANVAS_W * layer.scale
						const drawH = (img.naturalHeight / img.naturalWidth) * drawW
						c.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH)
						c.restore()
					}
					break
				}
			}

			c.restore()
		}

		// If no layers produced any output, fill with black
		if (project.layers.length === 0) {
			c.fillStyle = '#000000'
			c.fillRect(0, 0, CANVAS_W, CANVAS_H)
		}
	}

	/**
	 * Apply a blur effect to the current canvas content, masked by a shape.
	 *
	 * The drawMask callback draws the mask shape (gradient, solid color, etc.)
	 * onto the offscreen context. Only pixels where the mask has alpha > 0 will
	 * show the blurred content (via `destination-in` compositing).
	 *
	 * Edge-clamping padding prevents the blur from fading to transparent at
	 * canvas boundaries.
	 */
	function applyBackdropBlur(
		c: CanvasRenderingContext2D,
		blurRadius: number,
		drawMask: (
			ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
			w: number,
			h: number,
		) => void,
	): void {
		const halfW = CANVAS_W >> 1
		const halfH = CANVAS_H >> 1
		const halfBlur = blurRadius / 2
		const pad = Math.ceil(halfBlur)
		const pw = halfW + pad * 2
		const ph = halfH + pad * 2

		// Ensure cached canvases exist and are large enough
		if (!blurTempCanvas || blurTempCanvas.width < halfW || blurTempCanvas.height < halfH) {
			blurTempCanvas = new OffscreenCanvas(halfW, halfH)
		}
		if (!blurPaddedCanvas || blurPaddedCanvas.width < pw || blurPaddedCanvas.height < ph) {
			blurPaddedCanvas = new OffscreenCanvas(pw, ph)
		}

		const tc = blurTempCanvas.getContext('2d')!
		const oc = blurPaddedCanvas.getContext('2d')!

		// 1. Draw source at half-res
		tc.clearRect(0, 0, halfW, halfH)
		tc.drawImage(c.canvas, 0, 0, halfW, halfH)

		// 2. Build padded canvas with edge-clamped borders
		oc.clearRect(0, 0, pw, ph)
		// Center content
		oc.drawImage(blurTempCanvas, 0, 0, halfW, halfH, pad, pad, halfW, halfH)
		// Clamp edges: stretch 1px border strips into the padding region
		oc.drawImage(blurTempCanvas, 0, 0, halfW, 1, pad, 0, halfW, pad) // top
		oc.drawImage(blurTempCanvas, 0, halfH - 1, halfW, 1, pad, pad + halfH, halfW, pad) // bottom
		oc.drawImage(blurTempCanvas, 0, 0, 1, halfH, 0, pad, pad, halfH) // left
		oc.drawImage(blurTempCanvas, halfW - 1, 0, 1, halfH, pad + halfW, pad, pad, halfH) // right
		// Corners
		oc.drawImage(blurTempCanvas, 0, 0, 1, 1, 0, 0, pad, pad)
		oc.drawImage(blurTempCanvas, halfW - 1, 0, 1, 1, pad + halfW, 0, pad, pad)
		oc.drawImage(blurTempCanvas, 0, halfH - 1, 1, 1, 0, pad + halfH, pad, pad)
		oc.drawImage(blurTempCanvas, halfW - 1, halfH - 1, 1, 1, pad + halfW, pad + halfH, pad, pad)

		// 3. Apply Gaussian blur
		oc.filter = `blur(${halfBlur}px)`
		oc.drawImage(blurPaddedCanvas, 0, 0)
		oc.filter = 'none'

		// 4. Mask: keep blurred content only where the mask shape has alpha
		oc.globalCompositeOperation = 'destination-in'
		oc.save()
		oc.translate(pad, pad)
		oc.scale(0.5, 0.5) // mask draws at full CANVAS_W/H coords, scale to half-res
		drawMask(oc, CANVAS_W, CANVAS_H)
		oc.restore()
		oc.globalCompositeOperation = 'source-over'

		// 5. Composite masked blurred content back onto the main canvas
		c.drawImage(blurPaddedCanvas, pad, pad, halfW, halfH, 0, 0, CANVAS_W, CANVAS_H)
	}

	// ---------------------------------------------------------------------------
	// Slot-based drawing
	// ---------------------------------------------------------------------------

	function drawLyrics(
		c: CanvasRenderingContext2D,
		project: NonNullable<typeof editorState.project>,
	): void {
		const style = project.style
		const overlay = project.overlay
		const lyrics = project.lyrics
		if (!lyrics.trim()) return

		// Use shared parsed/segmented state — avoids re-parsing every frame
		const segments = lyricsSegments()
		if (segments.length === 0) return

		const timings = project.timing
		const currentTime = editorState.currentTime

		// Collect all display lines (flat) for the static-preview fallback
		const allDisplayLines = segments.flatMap((s) => s.groups.flatMap((g) => g.lines))
		if (allDisplayLines.length === 0) return

		const M = Math.max(1, overlay.lines || 1) // max slots
		const B = Math.max(1, overlay.batch || 1) // batch size
		const P = overlay.predraw
		const Q = overlay.postdraw
		const F = style.fadeDuration

		// --- Static preview when no timings exist ---
		if (timings.length === 0) {
			const lineCount = Math.min(allDisplayLines.length, M)
			const staticSlots: SlotSnapshot[] = allDisplayLines.slice(0, lineCount).map((line) => ({
				line,
				drawTime: -Infinity,
				clearTime: Infinity,
			}))
			renderSlotLines(c, style, staticSlots, lineCount, currentTime, F)
			lastDebugSlots = staticSlots
			lastDebugTotalSlots = lineCount
			lastDebugSegIdx = -1
			lastDebugBatchIdx = -1
			lastDebugBatchSize = 0
			return
		}

		// --- Determine which lines to show using the slot algorithm ---
		const result = computeSlots(segments, M, B, P, Q, F, currentTime)
		if (!result) {
			lastDebugSlots = []
			lastDebugTotalSlots = 0
			lastDebugSegIdx = -1
			lastDebugBatchIdx = -1
			lastDebugBatchSize = B
			return
		}

		renderSlotLines(c, style, result.slots, result.totalSlots, currentTime, F)
		lastDebugSlots = result.slots
		lastDebugTotalSlots = result.totalSlots
		lastDebugSegIdx = result.segmentIndex
		lastDebugBatchIdx = result.batchIndex
		lastDebugBatchSize = B
	}

	/**
	 * Compute which lines occupy which slots at time T, using the batched
	 * slot algorithm described above.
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
	// Rendering helpers
	// ---------------------------------------------------------------------------

	/**
	 * Render the lines currently assigned to slots onto the canvas.
	 * Handles text setup, positioning, outlines, partial-fill coloring, and fade.
	 */
	function renderSlotLines(
		c: CanvasRenderingContext2D,
		style: NonNullable<typeof editorState.project>['style'],
		slotContents: (SlotSnapshot | null)[],
		totalSlots: number,
		currentTime: number,
		fadeDuration: number,
	): void {
		const fontSize = style.textSize
		c.font = `${style.fontWeight} ${fontSize}px "${style.fontFamily}", sans-serif`
		c.textBaseline = 'top'
		c.letterSpacing = `${style.letterSpacing}px`

		// Alignment
		if (style.textAlign === 'left') {
			c.textAlign = 'left'
		} else if (style.textAlign === 'right') {
			c.textAlign = 'right'
		} else {
			c.textAlign = 'center'
		}

		const padding = style.padding
		let xPos: number
		if (style.textAlign === 'left') {
			xPos = padding
		} else if (style.textAlign === 'right') {
			xPos = CANVAS_W - padding
		} else {
			xPos = CANVAS_W / 2
		}

		// Layout: fixed slot positions based on totalSlots
		const lineHeight = fontSize + style.lineSpacing
		const totalHeight = totalSlots * lineHeight - style.lineSpacing

		let startY: number
		if (style.verticalPosition === 'top') {
			startY = padding
		} else if (style.verticalPosition === 'middle') {
			startY = (CANVAS_H - totalHeight) / 2
		} else {
			startY = CANVAS_H - totalHeight - padding
		}

		for (let i = 0; i < slotContents.length; i++) {
			const info = slotContents[i]
			if (!info) continue

			const line = info.line
			const y = startY + i * lineHeight
			const text = line.text

			// --- Fade opacity ---
			let opacity = 1
			if (fadeDuration > 0) {
				if (currentTime >= info.clearTime) {
					// Fading out
					const elapsed = Math.max(0, currentTime - info.clearTime)
					opacity = 1 - Math.min(1, elapsed / fadeDuration)
				} else {
					// Fading in
					const elapsed = Math.max(0, currentTime - info.drawTime)
					opacity = Math.min(1, elapsed / fadeDuration)
				}
				if (opacity <= 0) continue
			}

			c.save()
			c.globalAlpha = opacity

			// Outline (drawn once in outline color, behind the fill)
			if (style.outlineWidth > 0 && style.outlineColor !== 'none') {
				c.strokeStyle = style.outlineColor
				c.lineWidth = style.outlineWidth * 2
				c.lineJoin = 'round'
				c.strokeText(text, xPos, y)
			}

			// --- Coloring ---
			if (line.start === -1) {
				// Untimed line or static preview — use textColor
				c.fillStyle = style.textColor
				c.fillText(text, xPos, y)
			} else if (currentTime < line.start) {
				// Before start: full dark
				c.fillStyle = style.darkTextColor
				c.fillText(text, xPos, y)
			} else if (currentTime >= line.end) {
				// After end: full bright
				c.fillStyle = style.textColor
				c.fillText(text, xPos, y)
			} else {
				// Active: smooth partial fill left-to-right
				drawPartialFill(c, text, xPos, y, style, currentTime, line)
			}

			c.restore()
		}

		c.letterSpacing = '0px'
	}

	/**
	 * Draw a line with smooth pixel-level partial fill: left portion in
	 * textColor (C), right portion in darkTextColor (D).
	 * Uses canvas clipping for pixel-accurate split.
	 *
	 * When word-level timings exist for this line, the split tracks each
	 * word individually: completed words are bright, the active word has
	 * a pixel-level partial fill, and upcoming words stay dark.
	 */
	function drawPartialFill(
		c: CanvasRenderingContext2D,
		text: string,
		xPos: number,
		y: number,
		style: NonNullable<typeof editorState.project>['style'],
		currentTime: number,
		line: DisplayLine,
	): void {
		const metrics = c.measureText(text)
		const textWidth = metrics.width
		const clipHeight = metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent + 10

		// Determine the left edge of the text based on alignment
		let textLeft: number
		if (style.textAlign === 'left') {
			textLeft = xPos
		} else if (style.textAlign === 'right') {
			textLeft = xPos - textWidth
		} else {
			textLeft = xPos - textWidth / 2
		}

		// --- Compute splitX ---
		let splitX: number

		const lineTiming = editorState.project?.timing.find((t) => t.lineIndex === line.index)
		const wordTimings = lineTiming?.wordTimings

		// Find word character spans in the text
		let wordSpans: { charStart: number; charEnd: number }[] | undefined
		if (wordTimings && wordTimings.length > 0) {
			wordSpans = []
			const wordRegex = /\S+/g
			let m
			while ((m = wordRegex.exec(text)) !== null) {
				wordSpans.push({ charStart: m.index, charEnd: m.index + m[0].length })
			}
		}

		if (wordTimings && wordTimings.length > 0 && wordSpans && wordSpans.length > 0) {
			// Word-level partial fill
			const numWords = Math.min(wordTimings.length, wordSpans.length)

			// Resolve absolute start/end for each timed word
			const wordAbs: { start: number; end: number }[] = []
			for (let i = 0; i < numWords; i++) {
				const absStart = line.start + wordTimings[i].offset
				let absEnd: number
				if (wordTimings[i].duration != null) {
					absEnd = absStart + wordTimings[i].duration!
				} else if (i + 1 < numWords) {
					absEnd = line.start + wordTimings[i + 1].offset
				} else {
					absEnd = line.end
				}
				wordAbs.push({ start: absStart, end: absEnd })
			}

			// Walk through words to find the split point
			splitX = textLeft // default: all dark
			for (let i = 0; i < numWords; i++) {
				if (currentTime < wordAbs[i].start) {
					// Before this word starts
					if (i > 0) {
						// In gap after previous word — bright up to this word's start
						splitX = textLeft + c.measureText(text.substring(0, wordSpans[i].charStart)).width
					}
					break
				} else if (currentTime < wordAbs[i].end) {
					// Inside this word — pixel-level partial fill within the word
					const wordProgress =
						(currentTime - wordAbs[i].start) / (wordAbs[i].end - wordAbs[i].start)
					const prefixWidth =
						wordSpans[i].charStart > 0
							? c.measureText(text.substring(0, wordSpans[i].charStart)).width
							: 0
					const wordPixelWidth = c.measureText(
						text.substring(wordSpans[i].charStart, wordSpans[i].charEnd),
					).width
					splitX = textLeft + prefixWidth + wordPixelWidth * wordProgress
					break
				} else if (i === numWords - 1) {
					// After the last timed word — all bright
					splitX = textLeft + textWidth
				}
			}
		} else {
			// Line-level linear progress (no word timings)
			const progress = (currentTime - line.start) / (line.end - line.start)
			splitX = textLeft + textWidth * progress
		}

		// --- Draw bright/dark portions using clipping ---
		c.save()

		// Draw bright portion (left of splitX)
		c.beginPath()
		c.rect(textLeft, y, splitX - textLeft, clipHeight)
		c.clip()
		c.fillStyle = style.textColor
		c.fillText(text, xPos, y)

		c.restore()
		c.save()

		// Draw dark portion (right of splitX)
		c.beginPath()
		c.rect(splitX, y, CANVAS_W - splitX, clipHeight)
		c.clip()
		c.fillStyle = style.darkTextColor
		c.fillText(text, xPos, y)

		c.restore()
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

	// -----------------------------------------------------------------------
	// Text elements rendering
	// -----------------------------------------------------------------------

	function drawTextElements(
		c: CanvasRenderingContext2D,
		project: NonNullable<typeof editorState.project>,
	): void {
		const currentTime = editorState.currentTime
		for (const el of project.textElements) {
			const elEnd = el.start + el.duration
			// Skip elements not visible at current time
			if (currentTime < el.start || currentTime > elEnd) continue

			// Compute fade opacity
			let fadeOpacity = 1
			if (el.fadeIn > 0 && currentTime < el.start + el.fadeIn) {
				fadeOpacity = Math.max(0, (currentTime - el.start) / el.fadeIn)
			}
			if (el.fadeOut > 0 && currentTime > elEnd - el.fadeOut) {
				fadeOpacity = Math.min(fadeOpacity, Math.max(0, (elEnd - currentTime) / el.fadeOut))
			}

			const totalOpacity = el.opacity * fadeOpacity
			if (totalOpacity <= 0) continue

			// Convert normalized position to canvas coordinates
			const x = el.x * CANVAS_W
			const y = el.y * CANVAS_H

			c.save()
			c.globalAlpha = totalOpacity
			c.font = `${el.fontWeight} ${el.fontSize}px "${el.fontFamily}", sans-serif`
			c.textAlign = 'center'
			c.textBaseline = 'middle'

			// Outline
			if (el.outlineWidth > 0) {
				c.strokeStyle = el.outlineColor
				c.lineWidth = el.outlineWidth * 2
				c.lineJoin = 'round'
				c.strokeText(el.text, x, y)
			}

			// Fill
			c.fillStyle = el.color
			c.fillText(el.text, x, y)
			c.restore()
		}
	}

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
		const fontSize = style.textSize
		const lineHeight = fontSize + style.lineSpacing
		const totalHeight = totalSlots * lineHeight - style.lineSpacing
		const padding = style.padding
		const slotPadding = Math.min(16, style.lineSpacing / 2)

		let startY: number
		if (style.verticalPosition === 'top') {
			startY = padding
		} else if (style.verticalPosition === 'middle') {
			startY = (CANVAS_H - totalHeight) / 2
		} else {
			startY = CANVAS_H - totalHeight - padding
		}

		c.save()

		// Draw slot boundaries and labels
		for (let i = 0; i < totalSlots; i++) {
			const y = startY + i * lineHeight
			const colorIdx = i % DEBUG_SLOT_COLORS.length

			// Slot background
			c.fillStyle = DEBUG_SLOT_COLORS[colorIdx]
			c.fillRect(0, y - slotPadding, CANVAS_W, fontSize + slotPadding * 2)

			// Slot border
			c.strokeStyle = DEBUG_SLOT_BORDER_COLORS[colorIdx]
			c.lineWidth = 1
			c.setLineDash([4, 4])
			c.strokeRect(0, y - slotPadding, CANVAS_W, fontSize + slotPadding * 2)
			c.setLineDash([])

			const info = slotContents[i]

			// Slot label on the left
			c.font = DEBUG_FONT
			c.textAlign = 'left'
			c.textBaseline = 'top'
			c.fillStyle = DEBUG_SLOT_BORDER_COLORS[colorIdx]
			c.fillText(`S${i + 1}`, 8, y + 2)
			c.font = DEBUG_SMALL_FONT
			c.fillText(`Draw  ${info?.drawTime?.toFixed(3) ?? '-'}`, 8, y + 22 + 8)
			c.fillText(`Clear ${info?.clearTime?.toFixed(3) ?? '-'}`, 8, y + 22 + 16 + 12)

			// Line info on the right
			if (info) {
				c.font = DEBUG_FONT
				c.textAlign = 'right'
				const label = `L${info.line.index}`
				c.fillStyle = 'rgba(255, 255, 255, 0.7)'
				c.fillText(label, CANVAS_W - 8, y + 2)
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
	class="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-zinc-950 p-4"
	bind:this={containerEl}
>
	<canvas
		bind:this={canvasEl}
		class="aspect-video max-h-full max-w-full rounded border border-zinc-700"
		style="image-rendering: auto;"
	></canvas>
	<button
		class="absolute top-2 right-2 cursor-pointer rounded px-2 py-1 text-xs font-medium transition-colors {appSettings.debugView
			? 'bg-blue-600 text-white'
			: 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'}"
		onclick={() => {
			appSettings.debugView = !appSettings.debugView
			saveAppSettings()
		}}
	>
		Debug
	</button>
</div>
