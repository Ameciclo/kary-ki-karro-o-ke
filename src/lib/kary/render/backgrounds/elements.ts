// ---------------------------------------------------------------------------
// Drawable elements for background templates.
//
// All procedural Canvas 2D primitives — no images, no fonts, no DOM — usable
// on the main thread (preview) and inside the export worker. A custom SVG can
// replace a template's hero element: the host rasterizes it and hands it over
// via the renderer media map, so `drawHero` picks it up transparently.
// ---------------------------------------------------------------------------

import type { Ctx2D } from '../renderer'

/** Deterministic hash → [0, 1), shared with the ambient painters. */
export function hash01(index: number, seed: number): number {
	let h = (index * 0x9e3779b1 + seed * 0x85ebca6b) >>> 0
	h ^= h >>> 16
	h = Math.imul(h, 0x7feb352d) >>> 0
	h ^= h >>> 15
	h = Math.imul(h, 0x846ca68b) >>> 0
	h ^= h >>> 16
	return (h >>> 0) / 0x100000000
}

export function rgba(hex: string, alpha: number): string {
	const m = hex.trim().match(/^#?([0-9a-f]{6})$/i)
	if (!m) return hex
	const n = parseInt(m[1], 16)
	return `rgba(${(n >> 16) & 0xff}, ${(n >> 8) & 0xff}, ${n & 0xff}, ${Math.min(1, Math.max(0, alpha)).toFixed(3)})`
}

// -- Hero: a bicycle, wheels + pedals rotate ----------------------------------

export interface BikeOptions {
	x: number
	y: number
	/** Wheel radius in px. */
	size: number
	color: string
	/** Wheel rotation in radians (from the road speed). */
	wheelAngle: number
	/** Pedal rotation in radians. */
	pedalAngle: number
	lineWidth?: number
}

export function drawBike(ctx: Ctx2D, o: BikeOptions): void {
	const r = o.size
	const lw = o.lineWidth ?? Math.max(2, r * 0.09)
	const axle = r * 2.1 // distance between wheel centers
	const x0 = o.x - axle / 2
	const x1 = o.x + axle / 2
	const y = o.y - r // wheel centers

	ctx.save()
	ctx.strokeStyle = o.color
	ctx.lineWidth = lw
	ctx.lineCap = 'round'

	// Wheels with rotating spokes
	for (const cx of [x0, x1]) {
		ctx.beginPath()
		ctx.arc(cx, y, r, 0, Math.PI * 2)
		ctx.stroke()
		for (let s = 0; s < 4; s++) {
			const a = o.wheelAngle + (s * Math.PI) / 4
			ctx.beginPath()
			ctx.moveTo(cx - Math.cos(a) * r * 0.85, y - Math.sin(a) * r * 0.85)
			ctx.lineTo(cx + Math.cos(a) * r * 0.85, y + Math.sin(a) * r * 0.85)
			ctx.stroke()
		}
	}

	// Frame: classic diamond
	const seatX = x0 + axle * 0.18
	const seatY = y - r * 0.95
	const pedalX = x0 + axle * 0.5
	const pedalY = y - r * 0.35
	const barX = x1 - axle * 0.1
	const barY = y - r * 1.05
	ctx.beginPath()
	ctx.moveTo(x0, y)
	ctx.lineTo(seatX, seatY)
	ctx.lineTo(pedalX, pedalY)
	ctx.moveTo(seatX, seatY)
	ctx.lineTo(barX, barY)
	ctx.lineTo(pedalX, pedalY)
	ctx.moveTo(pedalX, pedalY)
	ctx.lineTo(x1, y)
	ctx.stroke()

	// Handlebar hint + saddle
	ctx.beginPath()
	ctx.moveTo(barX, barY)
	ctx.lineTo(barX + r * 0.35, barY - r * 0.25)
	ctx.stroke()
	ctx.beginPath()
	ctx.moveTo(seatX - r * 0.25, seatY)
	ctx.lineTo(seatX + r * 0.25, seatY)
	ctx.stroke()

	// Pedals rotating around the crank
	ctx.beginPath()
	ctx.moveTo(pedalX - Math.cos(o.pedalAngle) * r * 0.42, pedalY - Math.sin(o.pedalAngle) * r * 0.42)
	ctx.lineTo(pedalX + Math.cos(o.pedalAngle) * r * 0.42, pedalY + Math.sin(o.pedalAngle) * r * 0.42)
	ctx.stroke()

	ctx.restore()
}

/** The template's hero element: custom SVG when available, bike otherwise. */
export function drawHeroBike(ctx: Ctx2D, svg: CanvasImageSource | null, o: BikeOptions): void {
	if (svg) {
		const w = o.size * 5.2
		const img = svg as { width: number; height: number }
		const ratio = img.width && img.height ? img.height / img.width : 0.6
		ctx.drawImage(svg, o.x - w / 2, o.y - w * ratio, w, w * ratio)
		return
	}
	drawBike(ctx, o)
}

// -- City: buildings with deterministic lit windows ---------------------------

export interface BuildingOptions {
	x: number
	groundY: number
	width: number
	height: number
	color: string
	/** Lit-window color. */
	windowColor: string
	seedIndex: number
	/** 0..1 lit-window brightness (audio-reactive). */
	lit?: number
}

export function drawBuilding(ctx: Ctx2D, o: BuildingOptions): void {
	ctx.fillStyle = o.color
	ctx.fillRect(o.x, o.groundY - o.height, o.width, o.height)

	const winW = Math.max(3, o.width * 0.14)
	const winH = winW * 1.4
	const cols = Math.max(1, Math.floor(o.width / (winW * 2.2)))
	const rows = Math.max(1, Math.floor(o.height / (winH * 2.2)))
	const lit = o.lit ?? 0.7
	for (let cx = 0; cx < cols; cx++) {
		for (let cy = 0; cy < rows; cy++) {
			// Deterministic per-building, per-window choice.
			const on = hash01(o.seedIndex * 997 + cx * 31 + cy * 7, 12345) < 0.55
			if (!on) continue
			const flicker = 0.35 + 0.65 * lit
			ctx.fillStyle = rgba(o.windowColor, flicker * (0.5 + 0.5 * lit))
			ctx.fillRect(
				o.x + o.width * ((cx + 0.7) / (cols + 1)) - winW / 2,
				o.groundY - o.height + o.height * ((cy + 0.8) / (rows + 1)) - winH / 2,
				winW,
				winH,
			)
		}
	}
}

// -- Nature: trees, mountains, clouds ------------------------------------------

export interface TreeOptions {
	x: number
	groundY: number
	size: number
	color: string
}

export function drawTree(ctx: Ctx2D, o: TreeOptions): void {
	ctx.fillStyle = o.color
	ctx.beginPath()
	ctx.moveTo(o.x, o.groundY - o.size * 2.2)
	ctx.lineTo(o.x - o.size * 0.75, o.groundY)
	ctx.lineTo(o.x + o.size * 0.75, o.groundY)
	ctx.closePath()
	ctx.fill()
	ctx.beginPath()
	ctx.moveTo(o.x, o.groundY - o.size * 3.1)
	ctx.lineTo(o.x - o.size * 0.55, o.groundY - o.size * 1.3)
	ctx.lineTo(o.x + o.size * 0.55, o.groundY - o.size * 1.3)
	ctx.closePath()
	ctx.fill()
}

export interface MountainOptions {
	x: number
	baseY: number
	width: number
	height: number
	color: string
}

export function drawMountain(ctx: Ctx2D, o: MountainOptions): void {
	ctx.fillStyle = o.color
	ctx.beginPath()
	ctx.moveTo(o.x - o.width / 2, o.baseY)
	ctx.lineTo(o.x, o.baseY - o.height)
	ctx.lineTo(o.x + o.width / 2, o.baseY)
	ctx.closePath()
	ctx.fill()
}

export interface CloudOptions {
	x: number
	y: number
	size: number
	color: string
}

export function drawCloud(ctx: Ctx2D, o: CloudOptions): void {
	ctx.fillStyle = o.color
	const s = o.size
	for (const [dx, dy, r] of [
		[-0.5, 0, 0.45],
		[0, -0.18, 0.6],
		[0.5, 0, 0.45],
	] as const) {
		ctx.beginPath()
		ctx.arc(o.x + dx * s, o.y + dy * s, r * s, 0, Math.PI * 2)
		ctx.fill()
	}
}

// -- Turnstiles (catracas): three rotating arms --------------------------------

export interface TurnstileOptions {
	x: number
	y: number
	radius: number
	color: string
	angle: number
}

export function drawTurnstile(ctx: Ctx2D, o: TurnstileOptions): void {
	ctx.save()
	ctx.strokeStyle = o.color
	ctx.lineWidth = Math.max(2, o.radius * 0.12)
	ctx.lineCap = 'round'

	// Hub
	ctx.beginPath()
	ctx.arc(o.x, o.y, o.radius * 0.16, 0, Math.PI * 2)
	ctx.stroke()

	// Three arms
	for (let i = 0; i < 3; i++) {
		const a = o.angle + (i * Math.PI * 2) / 3
		ctx.beginPath()
		ctx.moveTo(o.x, o.y)
		ctx.lineTo(o.x + Math.cos(a) * o.radius, o.y + Math.sin(a) * o.radius)
		ctx.stroke()
		ctx.beginPath()
		ctx.arc(
			o.x + Math.cos(a) * o.radius,
			o.y + Math.sin(a) * o.radius,
			o.radius * 0.09,
			0,
			Math.PI * 2,
		)
		ctx.fillStyle = o.color
		ctx.fill()
	}
	ctx.restore()
}

// -- Hearts ---------------------------------------------------------------------

export function drawHeart(ctx: Ctx2D, x: number, y: number, size: number, color: string): void {
	ctx.save()
	ctx.translate(x, y)
	ctx.scale(size, size)
	ctx.fillStyle = color
	ctx.beginPath()
	ctx.moveTo(0, 0.32)
	ctx.bezierCurveTo(0, -0.1, -0.55, -0.1, -0.55, 0.18)
	ctx.bezierCurveTo(-0.55, 0.5, 0, 0.72, 0, 1)
	ctx.bezierCurveTo(0, 0.72, 0.55, 0.5, 0.55, 0.18)
	ctx.bezierCurveTo(0.55, -0.1, 0, -0.1, 0, 0.32)
	ctx.fill()
	ctx.restore()
}

// -- Abstract cycling shapes: rings and chain links ------------------------------

export interface RingOptions {
	x: number
	y: number
	radius: number
	color: string
	/** Spokes rotate by this angle. */
	angle: number
	spokes?: number
	lineWidth?: number
}

export function drawRing(ctx: Ctx2D, o: RingOptions): void {
	ctx.save()
	ctx.strokeStyle = o.color
	ctx.lineWidth = o.lineWidth ?? Math.max(1.5, o.radius * 0.09)
	ctx.beginPath()
	ctx.arc(o.x, o.y, o.radius, 0, Math.PI * 2)
	ctx.stroke()
	const spokes = o.spokes ?? 3
	for (let i = 0; i < spokes; i++) {
		const a = o.angle + (i * Math.PI * 2) / spokes
		ctx.beginPath()
		ctx.moveTo(o.x, o.y)
		ctx.lineTo(o.x + Math.cos(a) * o.radius, o.y + Math.sin(a) * o.radius)
		ctx.stroke()
	}
	ctx.restore()
}

/** Chain-link: a stadium (rounded rectangle) connecting two points. */
export function drawChainLink(
	ctx: Ctx2D,
	x1: number,
	y1: number,
	x2: number,
	y2: number,
	width: number,
	color: string,
): void {
	const angle = Math.atan2(y2 - y1, x2 - x1)
	const length = Math.hypot(x2 - x1, y2 - y1)
	const straight = Math.max(0, length - width * 2)
	ctx.save()
	ctx.translate(x1, y1)
	ctx.rotate(angle)
	ctx.strokeStyle = color
	ctx.lineWidth = Math.max(1.5, width * 0.22)
	ctx.beginPath()
	// Rounded ends, straight middle — a chain link seen from the side.
	ctx.arc(width, 0, width, Math.PI / 2, (Math.PI * 3) / 2)
	ctx.lineTo(width + straight, -width)
	ctx.arc(width + straight, 0, width, -Math.PI / 2, Math.PI / 2)
	ctx.closePath()
	ctx.stroke()
	ctx.restore()
}
