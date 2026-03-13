// ---------------------------------------------------------------------------
// Export Renderer — renders a compiled Program frame-by-frame onto an
// OffscreenCanvas. This is a pure-data renderer with no DOM/Svelte deps,
// suitable for use in a Web Worker.
//
// Ported from the Preview.svelte rendering logic, with reactive state reads
// replaced by explicit Program data.
// ---------------------------------------------------------------------------

import type {
	BgColorDef,
	BgGradientDef,
	BgImageDef,
	BgLayerDef,
	BgVideoDef,
	FillSpec,
	Program,
	SlotState,
	TextElementState,
	TimedInstr,
} from './isa'
import type { Style } from '../kary'

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export class ExportRenderer {
	private canvas: OffscreenCanvas
	private ctx: OffscreenCanvasRenderingContext2D

	// From SETUP instruction
	private width = 1920
	private height = 1080
	private style!: Style
	private fadeDuration = 0

	// Background layers (from BG_LAYER instructions)
	private bgLayers: BgLayerDef[] = []

	// Decoded images, keyed by mediaRef
	private images = new Map<string, ImageBitmap>()

	// Current video frames, keyed by mediaRef — updated per-frame or per-batch by the worker
	private videoFrames = new Map<string, ImageBitmap>()

	// Slots
	private slotCount = 0
	private effectiveSlotCount = 0
	private slots: (SlotState | null)[] = []

	// Text elements keyed by id
	private textElements = new Map<string, TextElementState>()

	// Instruction pointer into the sorted events array
	private ip = 0
	private events: TimedInstr[] = []

	// Offscreen canvases for blur (reused across frames)
	private blurTempCanvas: OffscreenCanvas | null = null
	private blurPaddedCanvas: OffscreenCanvas | null = null

	constructor(program: Program, images: Map<string, ImageBitmap>) {
		// Process setup instructions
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
					// Font loading handled by the worker before creating the renderer
					break
				case 'AUDIO':
					// Audio handled by FFmpeg, not the renderer
					break
			}
		}

		this.events = program.events
		this.images = images
		this.slots = new Array(this.slotCount).fill(null)

		this.canvas = new OffscreenCanvas(this.width, this.height)
		const ctx = this.canvas.getContext('2d', {
			willReadFrequently: true,
		})
		if (!ctx) throw new Error('Failed to create OffscreenCanvas 2D context')
		this.ctx = ctx
	}

	/**
	 * Render a single frame at the given time.
	 * Advances the instruction pointer and draws background + text overlay.
	 * Returns the canvas for pixel extraction.
	 */
	renderFrame(time: number): OffscreenCanvas {
		this.advanceInstructions(time)
		this.drawBackground()
		this.drawTextOverlay(time)
		this.drawTextElements(time)
		return this.canvas
	}

	/** Reset the renderer to the beginning (for re-use). */
	reset(): void {
		this.ip = 0
		this.slots = new Array(this.slotCount).fill(null)
		this.effectiveSlotCount = this.slotCount
		this.textElements.clear()
	}

	/**
	 * Set the current video frame for a given mediaRef.
	 * Call this before renderFrame() with the decoded frame for each video layer.
	 */
	setVideoFrame(mediaRef: string, bitmap: ImageBitmap): void {
		this.videoFrames.set(mediaRef, bitmap)
	}

	/** Clear all video frames (call after a batch to release memory). */
	clearVideoFrames(): void {
		for (const bmp of this.videoFrames.values()) {
			bmp.close()
		}
		this.videoFrames.clear()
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

	private drawBackground(): void {
		const c = this.ctx
		c.clearRect(0, 0, this.width, this.height)

		for (const layer of this.bgLayers) {
			c.save()
			c.globalAlpha = layer.opacity

			switch (layer.kind) {
				case 'color':
					if (layer.backdropBlur > 0) {
						this.applyBackdropBlur(c, layer.backdropBlur, (mc, w, h) => {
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
			}

			c.restore()
		}

		if (this.bgLayers.length === 0) {
			c.fillStyle = '#000000'
			c.fillRect(0, 0, this.width, this.height)
		}
	}

	private drawGradientLayer(c: OffscreenCanvasRenderingContext2D, layer: BgGradientDef): void {
		const W = this.width
		const H = this.height

		const drawGrad = (gc: OffscreenCanvasRenderingContext2D, w: number, h: number) => {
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
			this.applyBackdropBlur(c, layer.backdropBlur, drawGrad)
		}
		drawGrad(c, W, H)
	}

	private drawVideoLayer(c: OffscreenCanvasRenderingContext2D, layer: BgVideoDef): void {
		const frame = this.videoFrames.get(layer.mediaRef)
		if (!frame) return

		// Cover-fit scaling: scale to fill canvas while maintaining aspect ratio, centered
		const vw = frame.width
		const vh = frame.height
		const scale = Math.max(this.width / vw, this.height / vh)
		const dw = vw * scale
		const dh = vh * scale
		const dx = (this.width - dw) / 2
		const dy = (this.height - dh) / 2
		c.drawImage(frame, dx, dy, dw, dh)
	}

	private drawImageLayer(c: OffscreenCanvasRenderingContext2D, layer: BgImageDef): void {
		const img = this.images.get(layer.mediaRef)
		if (!img) return

		c.save()
		c.translate(this.width / 2 + layer.x, this.height / 2 + layer.y)
		if (layer.rotation) {
			c.rotate((layer.rotation * Math.PI) / 180)
		}
		const drawW = this.width * layer.scale
		const drawH = (img.height / img.width) * drawW
		c.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH)
		c.restore()
	}

	private applyBackdropBlur(
		c: OffscreenCanvasRenderingContext2D,
		blurRadius: number,
		drawMask: (ctx: OffscreenCanvasRenderingContext2D, w: number, h: number) => void,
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

		oc.globalCompositeOperation = 'destination-in'
		oc.save()
		oc.translate(pad, pad)
		oc.scale(0.5, 0.5)
		drawMask(oc, W, H)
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

		// Count active (non-null) slots for vertical layout
		const activeSlots = this.slots.filter((s) => s !== null)
		if (activeSlots.length === 0) return

		const totalSlots = this.effectiveSlotCount

		c.font = `${style.fontWeight} ${fontSize}px "${style.fontFamily}", sans-serif`
		c.textBaseline = 'top'
		c.letterSpacing = `${style.letterSpacing}px`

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
			xPos = this.width - padding
		} else {
			xPos = this.width / 2
		}

		const lineHeight = fontSize + style.lineSpacing
		const totalHeight = totalSlots * lineHeight - style.lineSpacing

		let startY: number
		if (style.verticalPosition === 'top') {
			startY = padding
		} else if (style.verticalPosition === 'middle') {
			startY = (this.height - totalHeight) / 2
		} else {
			startY = this.height - totalHeight - padding
		}

		for (let i = 0; i < this.slots.length; i++) {
			const slot = this.slots[i]
			if (!slot) continue

			const y = startY + i * lineHeight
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

			// Outline
			if (style.outlineWidth > 0 && style.outlineColor !== 'none') {
				c.strokeStyle = style.outlineColor
				c.lineWidth = style.outlineWidth * 2
				c.lineJoin = 'round'
				c.strokeText(text, xPos, y)
			}

			// Coloring
			if (!slot.fill) {
				// Untimed/static — use textColor
				c.fillStyle = slot.textColor
				c.fillText(text, xPos, y)
			} else if (time < slot.fill.startTime) {
				// Before start: full dark
				c.fillStyle = slot.darkTextColor
				c.fillText(text, xPos, y)
			} else if (time >= slot.fill.endTime) {
				// After end: full bright
				c.fillStyle = slot.textColor
				c.fillText(text, xPos, y)
			} else {
				// Active: partial fill
				this.drawPartialFill(c, text, xPos, y, slot, time)
			}

			c.restore()
		}

		c.letterSpacing = '0px'
	}

	private drawPartialFill(
		c: OffscreenCanvasRenderingContext2D,
		text: string,
		xPos: number,
		y: number,
		slot: SlotState,
		time: number,
	): void {
		const style = this.style
		const fill = slot.fill!
		const metrics = c.measureText(text)
		const textWidth = metrics.width
		const clipHeight = metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent + 10

		// Determine left edge based on alignment
		let textLeft: number
		if (style.textAlign === 'left') {
			textLeft = xPos
		} else if (style.textAlign === 'right') {
			textLeft = xPos - textWidth
		} else {
			textLeft = xPos - textWidth / 2
		}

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
		c.fillText(text, xPos, y)
		c.restore()

		// Draw dark portion (right of splitX)
		c.save()
		c.beginPath()
		c.rect(splitX, y, this.width - splitX, clipHeight)
		c.clip()
		c.fillStyle = slot.darkTextColor
		c.fillText(text, xPos, y)
		c.restore()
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
			c.font = `${el.fontWeight} ${el.fontSize}px "${el.fontFamily}", sans-serif`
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
}
