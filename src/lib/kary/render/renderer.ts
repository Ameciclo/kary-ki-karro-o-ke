// ---------------------------------------------------------------------------
// Program Renderer — renders a compiled Program frame-by-frame onto a caller-
// supplied 2D context. This is a pure-data renderer with no DOM/Svelte deps,
// usable both on the main thread (editor preview) and in a Web Worker (export).
//
// The host owns the canvas and context (including the willReadFrequently
// choice — the export worker needs it for pixel readback; the preview must
// not use it). The host also owns all media sources: the renderer never
// closes or caches decoded frames beyond the per-ref map it is given.
// ---------------------------------------------------------------------------

import type {
	BgAnimationDef,
	BgGradientDef,
	BgImageDef,
	BgVideoDef,
	BgLayerDef,
	Program,
	SlotState,
	TextElementState,
	TimedInstr,
	WidgetState,
} from '../export/isa'
import type { BackdropBlurMode, Style } from '../kary'
import { getFontString } from '../font'
import { gapRendersSpace, lineContentWidth, lineTextLeft, spaceGapWidth } from '../lyrics/measure'
import { mixOklab, parseCssColor } from './color'
import { drawAnimation } from './animation'
import { drawAnimatedBackground } from './backgrounds'

/** Both context flavors share the full 2D drawing API surface we use. */
export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export class ProgramRenderer {
	private ctx: Ctx2D

	// From SETUP instruction
	private width = 1920
	private height = 1080
	private style!: Style
	private fadeDuration = 0

	// Background layers (from BG_LAYER instructions)
	private bgLayers: BgLayerDef[] = []

	// Media sources keyed by mediaRef: decoded images and current video frames.
	// Owned by the host — updated before renderFrame, never closed here.
	private media = new Map<string, CanvasImageSource>()

	// Slots
	private slotCount = 0
	private effectiveSlotCount = 0
	private slots: (SlotState | null)[] = []

	// Preview-only override: when set, drawTextOverlay renders these instead of
	// the program's slots (used for the no-timings static preview).
	private staticSlots: SlotState[] | null = null

	// Text elements keyed by id
	private textElements = new Map<string, TextElementState>()

	// Interlude widgets keyed by id
	private widgets = new Map<string, WidgetState>()

	// Instruction pointer into the sorted events array
	private ip = 0
	private events: TimedInstr[] = []

	// Last rendered time — a backwards seek triggers reset + replay
	private lastTime = -Infinity

	// Offscreen canvases for blur (reused across frames)
	private blurTempCanvas: OffscreenCanvas | null = null
	private blurPaddedCanvas: OffscreenCanvas | null = null

	// Debug: draw per-cell bounding boxes (cell mode / ws-discard only).
	private debug = false

	constructor(program: Program, ctx: Ctx2D) {
		this.ctx = ctx
		this.applyProgram(program)
	}

	/**
	 * Replace the compiled program (preview recompiles on edit). Re-runs setup
	 * (style, background layers, canvas size) and resets playback state; the
	 * next renderFrame replays instructions up to its time.
	 */
	setProgram(program: Program): void {
		this.applyProgram(program)
	}

	/**
	 * Set the media source for a given mediaRef: decoded images, and current
	 * video frames (call before renderFrame with the frame for each video
	 * layer). Sources are host-owned; the renderer never closes them.
	 */
	setMedia(mediaRef: string, src: CanvasImageSource): void {
		this.media.set(mediaRef, src)
	}

	/** Forget all media sources (does not close them — host owns lifecycle). */
	clearMedia(): void {
		this.media.clear()
	}

	/**
	 * Forget a single media source by ref. Used to hide a video layer outside
	 * its visible window (before startTime / after its content ends): with no
	 * frame, drawVideoLayer paints nothing and lower layers show through.
	 */
	removeMedia(mediaRef: string): void {
		this.media.delete(mediaRef)
	}

	/**
	 * Enable per-cell bounding-box overlays in cell mode (`[whitespace discard]`):
	 * boxes around each primary token and its ruby annotation, for spacing debug.
	 */
	setDebug(enabled: boolean): void {
		this.debug = enabled
	}

	/**
	 * Preview-only static fallback: render these slots instead of the
	 * program's (for projects with no timings). Pass null to clear.
	 */
	setStaticSlots(slots: SlotState[] | null): void {
		this.staticSlots = slots
	}

	/**
	 * Render a single frame at the given time. Seeking backwards is handled
	 * internally (reset + replay — instruction processing is state-only and
	 * cheap). Draws background → lyric slots → text elements → widgets.
	 */
	renderFrame(time: number): void {
		if (time < this.lastTime) this.reset()
		this.lastTime = time
		this.advanceInstructions(time)
		this.drawBackground(time)
		this.drawTextOverlay(time)
		this.drawTextElements(time)
		this.drawWidgets(time)
	}

	/** Reset playback state to the beginning (for re-use or backwards seek). */
	reset(): void {
		this.ip = 0
		this.slots = new Array(this.slotCount).fill(null)
		this.effectiveSlotCount = this.slotCount
		this.textElements.clear()
		this.widgets.clear()
		this.lastTime = -Infinity
	}

	// ---------------------------------------------------------------------------
	// Program setup
	// ---------------------------------------------------------------------------

	private applyProgram(program: Program): void {
		this.bgLayers = []
		for (const instr of program.setup) {
			switch (instr.op) {
				case 'SETUP':
					this.width = instr.width
					this.height = instr.height
					this.style = instr.style

					this.fadeDuration = instr.style.fadeDuration
					this.slotCount = instr.slotCount
					this.effectiveSlotCount = instr.slotCount
					break
				case 'BG_LAYER':
					this.bgLayers.push(instr.layer)
					break
				case 'FONT':
					// Font loading handled by the host before rendering
					break
				case 'AUDIO':
					// Audio handled by FFmpeg, not the renderer
					break
			}
		}

		this.events = program.events

		const canvas = this.ctx.canvas
		if (canvas.width !== this.width) canvas.width = this.width
		if (canvas.height !== this.height) canvas.height = this.height

		this.reset()
	}

	// ---------------------------------------------------------------------------
	// Instruction processing
	// ---------------------------------------------------------------------------

	private advanceInstructions(time: number): void {
		while (this.ip < this.events.length) {
			const instr = this.events[this.ip]
			if (instr.time > time) break

			switch (instr.op) {
				case 'DRAW':
					this.slots[instr.slot] = {
						text: instr.text,
						textColor: instr.textColor,
						darkTextColor: instr.darkTextColor,
						drawTime: instr.time,
						clearTime: -1,
						fill: instr.fill,
						wsDiscard: instr.wsDiscard,
						gaps: instr.gaps,
						sublines: instr.sublines,
						y: instr.y,
						height: instr.height,
					}
					break
				case 'UNDRAW':
					if (this.slots[instr.slot]) {
						this.slots[instr.slot] = {
							...this.slots[instr.slot]!,
							clearTime: instr.time,
						}
					}
					break
				case 'SEGMENT_START':
					this.effectiveSlotCount = instr.effectiveSlots
					break
				case 'SEGMENT_CLEAR':
					// Clear all slots that have completed their fade-out
					for (let i = 0; i < this.slots.length; i++) {
						const s = this.slots[i]
						if (s && s.clearTime !== -1) {
							this.slots[i] = null
						}
					}
					// Also force-clear any remaining active slots
					for (let i = 0; i < this.slots.length; i++) {
						if (this.slots[i]) {
							this.slots[i] = { ...this.slots[i]!, clearTime: instr.time }
						}
					}
					break
				case 'TEXT_DRAW':
					this.textElements.set(instr.id, {
						id: instr.id,
						text: instr.text,
						x: instr.x,
						y: instr.y,
						fontFamily: instr.fontFamily,
						fontWeight: instr.fontWeight,
						fontStyle: instr.fontStyle,
						fontSize: instr.fontSize,
						color: instr.color,
						outlineWidth: instr.outlineWidth,
						outlineColor: instr.outlineColor,
						opacity: instr.opacity,
						fadeIn: instr.fadeIn,
						fadeOut: instr.fadeOut,
						drawTime: instr.time,
						duration: instr.duration,
						clearTime: -1,
					})
					break
				case 'TEXT_UNDRAW': {
					const te = this.textElements.get(instr.id)
					if (te) te.clearTime = instr.time
					break
				}
				case 'WIDGET_DRAW':
					this.widgets.set(instr.id, {
						id: instr.id,
						kind: instr.kind,
						count: instr.count,
						fill: instr.fill,
						size: instr.size,
						drawTime: instr.time,
						endTime: instr.endTime,
					})
					break
				case 'WIDGET_UNDRAW':
					this.widgets.delete(instr.id)
					break
				case 'END':
					break
			}

			this.ip++
		}

		// Garbage-collect fully faded-out slots
		for (let i = 0; i < this.slots.length; i++) {
			const s = this.slots[i]
			if (s && s.clearTime !== -1 && this.fadeDuration > 0) {
				if (time >= s.clearTime + this.fadeDuration) {
					this.slots[i] = null
				}
			} else if (s && s.clearTime !== -1 && this.fadeDuration === 0) {
				this.slots[i] = null
			}
		}

		// Garbage-collect fully faded-out text elements
		for (const [id, te] of this.textElements) {
			if (te.clearTime !== -1) {
				if (te.fadeOut > 0) {
					if (time >= te.clearTime + te.fadeOut) this.textElements.delete(id)
				} else {
					this.textElements.delete(id)
				}
			}
		}
	}

	// ---------------------------------------------------------------------------
	// Background rendering
	// ---------------------------------------------------------------------------

	private drawBackground(time: number): void {
		const c = this.ctx
		c.clearRect(0, 0, this.width, this.height)

		for (const layer of this.bgLayers) {
			c.save()
			c.globalAlpha = layer.opacity

			switch (layer.kind) {
				case 'color':
					if (layer.backdropBlur > 0) {
						this.applyBackdropBlur(c, layer.backdropBlur, layer.backdropBlurMode, (mc, w, h) => {
							mc.fillStyle = layer.color
							mc.fillRect(0, 0, w, h)
						})
					}
					c.fillStyle = layer.color
					c.fillRect(0, 0, this.width, this.height)
					break
				case 'gradient':
					this.drawGradientLayer(c, layer)
					break
				case 'image':
					this.drawImageLayer(c, layer)
					break
				case 'video':
					this.drawVideoLayer(c, layer)
					break
				case 'animation':
					this.drawAnimationLayer(c, layer, time)
					break
			}

			c.restore()
		}

		if (this.bgLayers.length === 0) {
			c.fillStyle = '#000000'
			c.fillRect(0, 0, this.width, this.height)
		}
	}

	private drawAnimationLayer(c: Ctx2D, layer: BgAnimationDef, time: number): void {
		drawAnimatedBackground(
			layer.theme,
			{
				ctx: c,
				width: this.width,
				height: this.height,
				time,
				seed: layer.seed,
				speed: layer.speed > 0 ? layer.speed : 1,
				color1: layer.color1,
				color2: layer.color2,
				count: layer.count,
				scale: layer.scale,
				intensity: layer.intensity,
			},
			{
				features: layer.features,
				bpm: layer.bpm,
				anchor: layer.anchor,
				lineStarts: layer.lineStarts,
			},
			layer.mediaRef ? (this.media.get(layer.mediaRef) ?? null) : null,
		)

		// Legibility: a dark veil above this layer (text draws later, above it).
		if (layer.dim > 0) {
			c.fillStyle = `rgba(0, 0, 0, ${Math.min(1, Math.max(0, layer.dim)).toFixed(3)})`
			c.fillRect(0, 0, this.width, this.height)
		}
	}

	private drawGradientLayer(c: Ctx2D, layer: BgGradientDef): void {
		const W = this.width
		const H = this.height

		const drawGrad = (gc: Ctx2D, w: number, h: number) => {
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
			} catch {
				/* invalid color stops */
			}
			gc.fillStyle = grad
			gc.fillRect(0, 0, w, h)
		}

		if (layer.backdropBlur > 0) {
			this.applyBackdropBlur(c, layer.backdropBlur, layer.backdropBlurMode, drawGrad)
		}
		drawGrad(c, W, H)
	}

	private drawVideoLayer(c: Ctx2D, layer: BgVideoDef): void {
		const frame = this.media.get(layer.mediaRef)
		if (!frame) return

		// Cover-fit scaling: scale to fill canvas while maintaining aspect ratio, centered
		const { width: vw, height: vh } = sourceDims(frame)
		if (vw <= 0 || vh <= 0) return
		const scale = Math.max(this.width / vw, this.height / vh)
		const dw = vw * scale
		const dh = vh * scale
		const dx = (this.width - dw) / 2
		const dy = (this.height - dh) / 2
		c.drawImage(frame, dx, dy, dw, dh)
	}

	private drawImageLayer(c: Ctx2D, layer: BgImageDef): void {
		const img = this.media.get(layer.mediaRef)
		if (!img) return

		const { width: iw, height: ih } = sourceDims(img)
		if (iw <= 0 || ih <= 0) return

		c.save()
		c.translate(this.width / 2 + layer.x, this.height / 2 + layer.y)
		if (layer.rotation) {
			c.rotate((layer.rotation * Math.PI) / 180)
		}
		const drawW = this.width * layer.scale
		const drawH = (ih / iw) * drawW
		c.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH)
		c.restore()
	}

	private applyBackdropBlur(
		c: Ctx2D,
		blurRadius: number,
		maskMode: BackdropBlurMode,
		drawMask: (ctx: Ctx2D, w: number, h: number) => void,
	): void {
		const W = this.width
		const H = this.height
		const halfW = W >> 1
		const halfH = H >> 1
		const halfBlur = blurRadius / 2
		const pad = Math.ceil(halfBlur)
		const pw = halfW + pad * 2
		const ph = halfH + pad * 2

		if (
			!this.blurTempCanvas ||
			this.blurTempCanvas.width < halfW ||
			this.blurTempCanvas.height < halfH
		) {
			this.blurTempCanvas = new OffscreenCanvas(halfW, halfH)
		}
		if (
			!this.blurPaddedCanvas ||
			this.blurPaddedCanvas.width < pw ||
			this.blurPaddedCanvas.height < ph
		) {
			this.blurPaddedCanvas = new OffscreenCanvas(pw, ph)
		}

		const tc = this.blurTempCanvas.getContext('2d')!
		const oc = this.blurPaddedCanvas.getContext('2d')!

		tc.clearRect(0, 0, halfW, halfH)
		tc.drawImage(c.canvas, 0, 0, halfW, halfH)

		oc.clearRect(0, 0, pw, ph)
		oc.drawImage(this.blurTempCanvas, 0, 0, halfW, halfH, pad, pad, halfW, halfH)
		// Edge-clamp padding
		oc.drawImage(this.blurTempCanvas, 0, 0, halfW, 1, pad, 0, halfW, pad)
		oc.drawImage(this.blurTempCanvas, 0, halfH - 1, halfW, 1, pad, pad + halfH, halfW, pad)
		oc.drawImage(this.blurTempCanvas, 0, 0, 1, halfH, 0, pad, pad, halfH)
		oc.drawImage(this.blurTempCanvas, halfW - 1, 0, 1, halfH, pad + halfW, pad, pad, halfH)
		oc.drawImage(this.blurTempCanvas, 0, 0, 1, 1, 0, 0, pad, pad)
		oc.drawImage(this.blurTempCanvas, halfW - 1, 0, 1, 1, pad + halfW, 0, pad, pad)
		oc.drawImage(this.blurTempCanvas, 0, halfH - 1, 1, 1, 0, pad + halfH, pad, pad)
		oc.drawImage(
			this.blurTempCanvas,
			halfW - 1,
			halfH - 1,
			1,
			1,
			pad + halfW,
			pad + halfH,
			pad,
			pad,
		)

		oc.filter = `blur(${halfBlur}px)`
		oc.drawImage(this.blurPaddedCanvas, 0, 0)
		oc.filter = 'none'

		// 'alpha' masks the blurred backdrop by the layer's own shape/alpha;
		// 'screen' blurs the whole frame (no mask).
		oc.globalCompositeOperation = 'destination-in'
		oc.save()
		oc.translate(pad, pad)
		oc.scale(0.5, 0.5)
		if (maskMode === 'alpha') {
			drawMask(oc, W, H)
		} else {
			oc.fillStyle = 'black'
			oc.fillRect(0, 0, W, H)
		}
		oc.restore()
		oc.globalCompositeOperation = 'source-over'

		c.drawImage(this.blurPaddedCanvas, pad, pad, halfW, halfH, 0, 0, W, H)
	}

	// ---------------------------------------------------------------------------
	// Text overlay rendering
	// ---------------------------------------------------------------------------

	private drawTextOverlay(time: number): void {
		const c = this.ctx
		const style = this.style
		const fontSize = style.textSize
		const F = this.fadeDuration

		const slots = this.staticSlots ?? this.slots

		// Count active (non-null) slots for vertical layout
		const activeSlots = slots.filter((s) => s !== null)
		if (activeSlots.length === 0) return

		c.font = getFontString(style.fontFamily, fontSize, style.fontWeight, style.fontStyle)
		c.textBaseline = 'top'
		c.letterSpacing = `${style.letterSpacing}px`

		// Primary text is anchored manually via textLeft (computed per slot), so
		// the canvas align stays 'left'. Translation captions re-center.
		c.textAlign = 'left'

		const padding = style.padding
		let xPos: number
		if (style.textAlign === 'left') {
			xPos = padding
		} else if (style.textAlign === 'right') {
			xPos = this.width - padding
		} else {
			xPos = this.width / 2
		}

		for (let i = 0; i < slots.length; i++) {
			const slot = slots[i]
			if (!slot) continue

			// y is precomputed at compile time by `assignSlotPositions` (carried
			// on the DRAW instruction → SlotState). Reused slots inherit a stable
			// y because compile reserves `max(height)` over the segment per slot.
			// Shift primary down by the ruby reserve so ruby (drawn above) stays
			// inside the slot's reserved box.
			const hasRubyInSlot = slot.sublines.some((s) => s.kind === 'ruby')
			const rubyReserve = hasRubyInSlot ? style.rubyGap + fontSize * style.rubySize : 0
			const y = slot.y + rubyReserve
			const text = slot.text

			// Fade opacity
			let opacity = 1
			if (F > 0) {
				if (slot.clearTime !== -1) {
					const elapsed = Math.max(0, time - slot.clearTime)
					opacity = 1 - Math.min(1, elapsed / F)
				} else {
					const elapsed = Math.max(0, time - slot.drawTime)
					opacity = Math.min(1, elapsed / F)
				}
				if (opacity <= 0) continue
			}

			c.save()
			c.globalAlpha = opacity

			// Keep-mode primary is anchored manually so it centers on the visible
			// glyph extent (no trailing letter-spacing). Discard-mode primary is
			// drawn per-cell inside drawSublines.
			c.font = getFontString(style.fontFamily, fontSize, style.fontWeight, style.fontStyle)
			c.letterSpacing = `${style.letterSpacing}px`
			c.textAlign = 'left'
			const textLeft = slot.wsDiscard
				? xPos
				: lineTextLeft(xPos, lineContentWidth(c, slot, style), style.textAlign)
			c.font = getFontString(style.fontFamily, fontSize, style.fontWeight, style.fontStyle)
			c.letterSpacing = `${style.letterSpacing}px`

			// Outline
			if (!slot.wsDiscard && style.outlineWidth > 0 && style.outlineColor !== 'none') {
				c.strokeStyle = style.outlineColor
				c.lineWidth = style.outlineWidth * 2
				c.lineJoin = 'round'
				c.strokeText(text, textLeft, y)
			}

			// Coloring
			if (!slot.wsDiscard) {
				if (!slot.fill) {
					// Untimed/static — use textColor
					c.fillStyle = slot.textColor
					c.fillText(text, textLeft, y)
				} else if (time < slot.fill.startTime) {
					// Before start: full dark
					c.fillStyle = slot.darkTextColor
					c.fillText(text, textLeft, y)
				} else if (time >= slot.fill.endTime) {
					// After end: full bright
					c.fillStyle = slot.textColor
					c.fillText(text, textLeft, y)
				} else {
					// Active: partial fill
					this.drawPartialFill(c, text, textLeft, y, slot, time)
				}
			}

			// Sublines (ruby above, tr below) — share the slot's opacity envelope.
			if (slot.sublines.length > 0 || slot.wsDiscard) {
				this.drawSublines(c, slot, xPos, y, time)
			}

			c.restore()
		}

		c.letterSpacing = '0px'
	}

	private drawPartialFill(
		c: Ctx2D,
		text: string,
		textLeft: number,
		y: number,
		slot: SlotState,
		time: number,
	): void {
		const style = this.style
		const fill = slot.fill!
		const metrics = c.measureText(text)
		// Visible glyph extent: trim the trailing letter-spacing canvas adds.
		const textWidth = text.length > 0 ? metrics.width - style.letterSpacing : 0
		const clipHeight = metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent + 10

		let splitX: number

		if (fill.words && fill.words.length > 0) {
			// Word-level partial fill
			const wordSpans: { charStart: number; charEnd: number }[] = []
			const wordRegex = /\S+/g
			let m
			while ((m = wordRegex.exec(text)) !== null) {
				wordSpans.push({ charStart: m.index, charEnd: m.index + m[0].length })
			}

			const numWords = Math.min(fill.words.length, wordSpans.length)
			splitX = textLeft

			for (let i = 0; i < numWords; i++) {
				if (time < fill.words[i].start) {
					if (i > 0) {
						splitX = textLeft + c.measureText(text.substring(0, wordSpans[i].charStart)).width
					}
					break
				} else if (time < fill.words[i].end) {
					const wordProgress =
						(time - fill.words[i].start) / (fill.words[i].end - fill.words[i].start)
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
					splitX = textLeft + textWidth
				}
			}
		} else {
			// Line-level linear progress
			const progress = (time - fill.startTime) / (fill.endTime - fill.startTime)
			splitX = textLeft + textWidth * progress
		}

		// Draw bright portion (left of splitX)
		c.save()
		c.beginPath()
		c.rect(textLeft, y, splitX - textLeft, clipHeight)
		c.clip()
		c.fillStyle = slot.textColor
		c.fillText(text, textLeft, y)
		c.restore()

		// Draw dark portion (right of splitX)
		c.save()
		c.beginPath()
		c.rect(splitX, y, this.width - splitX, clipHeight)
		c.clip()
		c.fillStyle = slot.darkTextColor
		c.fillText(text, textLeft, y)
		c.restore()
	}

	// ---------------------------------------------------------------------------
	// Sublines (ruby + tr).
	// v1: ruby tokens centered above whitespace-bound primary tokens with
	// per-word wipe inherited from primary FillSpec.words. tr is always-bright.
	// `[whitespace discard]` draws the primary per-cell here (collapsed cells,
	// per-gap spacing); keep mode draws the whole string in the main path.
	// ---------------------------------------------------------------------------

	private drawSublines(
		c: Ctx2D,
		slot: SlotState,
		xPos: number,
		primaryY: number,
		time: number,
	): void {
		const style = this.style
		const fontSize = style.textSize
		const ruby = slot.sublines.find((s) => s.kind === 'ruby')
		const tr = slot.sublines.find((s) => s.kind === 'tr')

		if (ruby || slot.wsDiscard) {
			const rubyPx = fontSize * style.rubySize
			const rubyY = primaryY - style.rubyGap - rubyPx
			const rubyFont = ruby ? style.rubyFontFamily || style.fontFamily : style.fontFamily

			c.save()
			c.font = getFontString(style.fontFamily, fontSize, style.fontWeight, style.fontStyle)
			c.letterSpacing = `${style.letterSpacing}px`
			c.textBaseline = 'top'

			const primaryTokens = slot.text.split(/\s+/).filter((s) => s.length > 0)
			if (primaryTokens.length > 0) {
				const rubyTokens = ruby ? ruby.tokens : []
				const textLeft = lineTextLeft(xPos, lineContentWidth(c, slot, style), style.textAlign)

				// Per-token geometry with absolute left edges. Discard mode lays
				// collapsed cells (width = max(primary, ruby)) spaced by
				// letterSpacing; keep mode walks the rendered primary string so
				// ruby sits exactly above its whitespace-bound token.
				const spans = slot.wsDiscard ? null : [...slot.text.matchAll(/\S+/g)]
				const space = slot.wsDiscard ? spaceGapWidth(c, style) : 0
				let cursor = textLeft
				const cells = primaryTokens.map((p, i) => {
					const r = rubyTokens[i]
					let rw = 0
					if (r != null && r !== '_') {
						c.font = getFontString(rubyFont, rubyPx, style.rubyFontWeight, style.rubyFontStyle)
						c.letterSpacing = '0px'
						rw = c.measureText(r).width
					}
					c.font = getFontString(style.fontFamily, fontSize, style.fontWeight, style.fontStyle)
					c.letterSpacing = `${style.letterSpacing}px`
					// Trim the trailing letter-spacing gap canvas adds after the
					// last glyph so pw is the visible token width (matches native).
					const pw = c.measureText(p).width - style.letterSpacing
					let primaryX: number
					let rubyX: number
					if (slot.wsDiscard) {
						const cellWidth = Math.max(pw, rw)
						primaryX = cursor + (cellWidth - pw) / 2
						rubyX = cursor + (cellWidth - rw) / 2
						const next = primaryTokens[i + 1]
						const gap =
							next != null && gapRendersSpace(slot.gaps[i] ?? 'auto', p, next)
								? space
								: style.letterSpacing
						cursor += cellWidth + gap
					} else {
						const charStart = spans![i]?.index ?? 0
						primaryX = textLeft + c.measureText(slot.text.slice(0, charStart)).width
						rubyX = primaryX + (pw - rw) / 2
					}
					return { p, r, pw, rw, primaryX, rubyX }
				})

				if (slot.wsDiscard && style.outlineWidth > 0 && style.outlineColor !== 'none') {
					c.font = getFontString(style.fontFamily, fontSize, style.fontWeight, style.fontStyle)
					c.letterSpacing = `${style.letterSpacing}px`
					c.textAlign = 'left'
					c.strokeStyle = style.outlineColor
					c.lineWidth = style.outlineWidth * 2
					c.lineJoin = 'round'
					for (const cell of cells) c.strokeText(cell.p, cell.primaryX, primaryY)
				}

				const fill = slot.fill
				for (let i = 0; i < cells.length; i++) {
					const cell = cells[i]
					const primaryX = cell.primaryX
					const rubyX = cell.rubyX

					let progress = 1
					if (!fill) {
						progress = 1
					} else if (fill.words && fill.words[i]) {
						const w = fill.words[i]
						if (time <= w.start) progress = 0
						else if (time >= w.end) progress = 1
						else progress = (time - w.start) / (w.end - w.start)
					} else if (fill.startTime != null && fill.endTime != null) {
						if (time <= fill.startTime) progress = 0
						else if (time >= fill.endTime) progress = 1
						else progress = (time - fill.startTime) / (fill.endTime - fill.startTime)
					}

					if (slot.wsDiscard) {
						const splitXP = primaryX + cell.pw * Math.max(0, Math.min(1, progress))
						const clipHP = fontSize * 1.5

						c.font = getFontString(style.fontFamily, fontSize, style.fontWeight, style.fontStyle)
						c.letterSpacing = `${style.letterSpacing}px`
						c.textAlign = 'left'

						c.save()
						c.beginPath()
						c.rect(primaryX, primaryY, splitXP - primaryX, clipHP)
						c.clip()
						c.fillStyle = slot.textColor
						c.fillText(cell.p, primaryX, primaryY)
						c.restore()

						c.save()
						c.beginPath()
						c.rect(splitXP, primaryY, this.width - splitXP, clipHP)
						c.clip()
						c.fillStyle = slot.darkTextColor
						c.fillText(cell.p, primaryX, primaryY)
						c.restore()
					}

					if (cell.r != null && cell.r !== '_') {
						const splitXR = rubyX + cell.rw * Math.max(0, Math.min(1, progress))
						const clipHR = rubyPx * 1.4

						c.font = getFontString(rubyFont, rubyPx, style.rubyFontWeight, style.rubyFontStyle)
						c.letterSpacing = '0px'
						c.textAlign = 'left'

						c.save()
						c.beginPath()
						c.rect(rubyX, rubyY, splitXR - rubyX, clipHR)
						c.clip()
						c.fillStyle = style.rubyColor
						c.fillText(cell.r, rubyX, rubyY)
						c.restore()

						c.save()
						c.beginPath()
						c.rect(splitXR, rubyY, this.width - splitXR, clipHR)
						c.clip()
						c.fillStyle = style.rubyDarkColor
						c.fillText(cell.r, rubyX, rubyY)
						c.restore()
					}
				}

				// Debug: per-cell bounding boxes for spacing inspection. Primary
				// token box (green), ruby box (pink), and the collapsed cell extent
				// (gray) that drives inter-token spacing in cell mode.
				if (this.debug && slot.wsDiscard) {
					c.save()
					c.lineWidth = 1
					for (const cell of cells) {
						const hasRuby = cell.r != null && cell.r !== '_'
						const cellLeft = hasRuby ? Math.min(cell.primaryX, cell.rubyX) : cell.primaryX
						const cellRight = hasRuby
							? Math.max(cell.primaryX + cell.pw, cell.rubyX + cell.rw)
							: cell.primaryX + cell.pw
						c.strokeStyle = 'rgba(148, 163, 184, 0.7)'
						c.setLineDash([3, 3])
						c.strokeRect(cellLeft, rubyY, cellRight - cellLeft, primaryY + fontSize - rubyY)
						c.setLineDash([])
						c.strokeStyle = 'rgba(34, 197, 94, 0.9)'
						c.strokeRect(cell.primaryX, primaryY, cell.pw, fontSize)
						if (hasRuby) {
							c.strokeStyle = 'rgba(236, 72, 153, 0.9)'
							c.strokeRect(cell.rubyX, rubyY, cell.rw, rubyPx)
						}
					}
					c.restore()
				}
			}
			c.restore()
		}

		if (tr) {
			const trPx = fontSize * style.trSize
			const trY = primaryY + fontSize + style.trGap
			const trFont = style.trFontFamily || style.fontFamily

			c.save()
			c.font = getFontString(trFont, trPx, style.trFontWeight, style.trFontStyle)
			c.letterSpacing = '0px'
			c.textBaseline = 'top'
			// Tr has no letter-spacing, so canvas align == trimmed align.
			c.textAlign =
				style.textAlign === 'left' ? 'left' : style.textAlign === 'right' ? 'right' : 'center'

			if (style.trOutlineWidth > 0 && style.trOutlineColor !== 'none') {
				c.strokeStyle = style.trOutlineColor
				c.lineWidth = style.trOutlineWidth * 2
				c.lineJoin = 'round'
				c.strokeText(tr.text, xPos, trY)
			}

			c.fillStyle = style.trColor
			c.fillText(tr.text, xPos, trY)
			c.restore()
		}
	}

	// ---------------------------------------------------------------------------
	// Text elements rendering
	// ---------------------------------------------------------------------------

	private drawTextElements(time: number): void {
		const c = this.ctx
		for (const el of this.textElements.values()) {
			const elEnd = el.drawTime + el.duration

			// Compute fade opacity
			let fadeOpacity = 1
			if (el.fadeIn > 0 && time < el.drawTime + el.fadeIn) {
				fadeOpacity = Math.max(0, (time - el.drawTime) / el.fadeIn)
			}
			if (el.fadeOut > 0 && time > elEnd - el.fadeOut) {
				fadeOpacity = Math.min(fadeOpacity, Math.max(0, (elEnd - time) / el.fadeOut))
			}

			const totalOpacity = el.opacity * fadeOpacity
			if (totalOpacity <= 0) continue

			const x = el.x * this.width
			const y = el.y * this.height

			c.save()
			c.globalAlpha = totalOpacity
			c.font = getFontString(el.fontFamily, el.fontSize, el.fontWeight, el.fontStyle)
			c.textAlign = 'center'
			c.textBaseline = 'middle'

			if (el.outlineWidth > 0) {
				c.strokeStyle = el.outlineColor
				c.lineWidth = el.outlineWidth * 2
				c.lineJoin = 'round'
				c.strokeText(el.text, x, y)
			}

			c.fillStyle = el.color
			c.fillText(el.text, x, y)
			c.restore()
		}
	}

	// ---------------------------------------------------------------------------
	// Interlude widgets (dots / progress) — centered at the lyric anchor.
	// Opacity fades in/out from the window edges over style.fadeDuration; fill
	// progress is linear across the window.
	// ---------------------------------------------------------------------------

	private drawWidgets(time: number): void {
		const F = this.fadeDuration
		for (const widget of this.widgets.values()) {
			const start = widget.drawTime
			const end = widget.endTime
			if (end - start <= 0) continue
			if (time < start || time > end) continue

			// Fade in/out at the window edges over the lyric fade duration.
			let opacity = 1
			if (F > 0 && time < start + F) opacity = Math.max(0, (time - start) / F)
			if (F > 0 && time > end - F) {
				opacity = Math.min(opacity, Math.max(0, (end - time) / F))
			}
			if (opacity <= 0) continue

			const progress = Math.min(1, Math.max(0, (time - start) / (end - start)))
			if (widget.kind === 'progress') {
				this.drawProgressWidget(widget.size ?? 0.5, progress, opacity)
			} else {
				this.drawDotsWidget(widget.count, widget.fill ?? 'fade', progress, opacity)
			}
		}
	}

	/** Vertical center of the lyric anchor for a widget of the given radius/height. */
	private widgetCenterY(half: number): number {
		const style = this.style
		if (style.verticalPosition === 'top') return style.padding + half
		if (style.verticalPosition === 'bottom') return this.height - style.padding - half
		return this.height / 2
	}

	/** Draw a row of progress dots centered at the lyric anchor. */
	private drawDotsWidget(
		count: number,
		fill: 'fade' | 'wipe',
		progress: number,
		opacity: number,
	): void {
		const c = this.ctx
		const style = this.style
		const r = style.textSize * 0.18
		const spacing = r * 3.2
		const totalW = (count - 1) * spacing

		let firstX: number
		if (style.textAlign === 'left') firstX = style.padding + r
		else if (style.textAlign === 'right') firstX = this.width - style.padding - r - totalW
		else firstX = (this.width - totalW) / 2

		const cy = this.widgetCenterY(r)

		c.save()
		c.globalAlpha = opacity

		if (fill === 'wipe') {
			// Row-wide sharp boundary like lyric text: draw all dots dark, then
			// clip to the swept region and redraw bright. The boundary spans the
			// dot row from the leftmost dot's left edge to the rightmost's right.
			const rowLeft = firstX - r
			const rowRight = firstX + totalW + r
			const splitX = rowLeft + progress * (rowRight - rowLeft)

			const paintRow = (color: string) => {
				c.fillStyle = color
				for (let i = 0; i < count; i++) {
					c.beginPath()
					c.arc(firstX + i * spacing, cy, r, 0, Math.PI * 2)
					c.fill()
					if (style.outlineWidth > 0) {
						c.lineWidth = style.outlineWidth * 2
						c.lineJoin = 'round'
						c.strokeStyle = style.outlineColor
						c.stroke()
					}
				}
			}

			paintRow(style.darkTextColor)
			c.save()
			c.beginPath()
			c.rect(rowLeft, cy - r - style.outlineWidth, splitX - rowLeft, 2 * (r + style.outlineWidth))
			c.clip()
			paintRow(style.textColor)
			c.restore()
			c.restore()
			return
		}

		// Interpolate the dot color between the unfilled (dark) and filled
		// (bright) colors in OKLab so the per-dot progress reads as a
		// perceptually uniform fade. Stacking a bright dot over a dark one with
		// linear alpha blends in gamma space, which looks fast-then-slow
		// (L* ∝ luminance^(1/3)); OKLab interpolation is uniform by design.
		const dark = parseCssColor(style.darkTextColor)
		const bright = parseCssColor(style.textColor)

		for (let i = 0; i < count; i++) {
			const x = firstX + i * spacing
			const dotProgress = Math.min(1, Math.max(0, progress * count - i))
			const col = mixOklab(dark, bright, dotProgress)

			c.beginPath()
			c.arc(x, cy, r, 0, Math.PI * 2)
			c.fillStyle = `rgba(${col.r}, ${col.g}, ${col.b}, ${col.a})`
			c.fill()
			if (style.outlineWidth > 0) {
				c.lineWidth = style.outlineWidth * 2
				c.lineJoin = 'round'
				c.strokeStyle = style.outlineColor
				c.stroke()
			}
		}
		c.restore()
	}

	/** Draw a horizontal progress bar centered at the lyric anchor. */
	private drawProgressWidget(size: number, progress: number, opacity: number): void {
		const c = this.ctx
		const style = this.style
		const usableW = this.width - 2 * style.padding
		const barW = Math.max(0, Math.min(1, size)) * usableW
		const barH = style.textSize * 0.22

		let left: number
		if (style.textAlign === 'left') left = style.padding
		else if (style.textAlign === 'right') left = this.width - style.padding - barW
		else left = (this.width - barW) / 2

		const cy = this.widgetCenterY(barH / 2)
		const top = cy - barH / 2

		c.save()
		c.globalAlpha = opacity
		// Track (unfilled)
		c.fillStyle = style.darkTextColor
		c.fillRect(left, top, barW, barH)
		// Fill (swept)
		c.fillStyle = style.textColor
		c.fillRect(left, top, barW * progress, barH)
		if (style.outlineWidth > 0) {
			c.lineWidth = style.outlineWidth * 2
			c.lineJoin = 'round'
			c.strokeStyle = style.outlineColor
			c.strokeRect(left, top, barW, barH)
		}
		c.restore()
	}
}

/** Pixel dimensions of a host-supplied media source (worker-safe: DOM
 *  element classes are referenced only if they exist in the global scope). */
function sourceDims(src: CanvasImageSource): { width: number; height: number } {
	if (typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement) {
		return { width: src.naturalWidth, height: src.naturalHeight }
	}
	if (typeof HTMLVideoElement !== 'undefined' && src instanceof HTMLVideoElement) {
		return { width: src.videoWidth, height: src.videoHeight }
	}
	if (typeof VideoFrame !== 'undefined' && src instanceof VideoFrame) {
		return { width: src.displayWidth, height: src.displayHeight }
	}
	// ImageBitmap, OffscreenCanvas, HTMLCanvasElement, SVGImageElement
	const sized = src as { width: number | SVGAnimatedLength; height: number | SVGAnimatedLength }
	return {
		width: typeof sized.width === 'number' ? sized.width : sized.width.baseVal.value,
		height: typeof sized.height === 'number' ? sized.height : sized.height.baseVal.value,
	}
}
