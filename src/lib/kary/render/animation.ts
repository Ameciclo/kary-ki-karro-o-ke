// ---------------------------------------------------------------------------
// Procedural background animations.
//
// Every theme is a pure function of (time, seed): no hidden state, so the
// preview and the exported frames are pixel-identical, and seeking backwards
// is free. Randomness comes from a stateless hash of (index, seed) instead of
// a PRNG sequence, so any frame can be rendered independently.
// ---------------------------------------------------------------------------

import type { AnimationTheme } from '../kary'
import type { Ctx2D } from './renderer'

export type { Ctx2D }

export interface AnimationFrame {
	ctx: Ctx2D
	width: number
	height: number
	/** Absolute time in seconds. */
	time: number
	/** Deterministic seed. */
	seed: number
	/** Speed multiplier; 1 = normal. */
	speed: number
	/** Palette. */
	color1: string
	color2: string
	/** How many moving elements the template draws. */
	count?: number
	/** Element size multiplier. */
	scale?: number
	/** Visual intensity 0..1 (templates). */
	intensity?: number
}

export const animationThemes: { id: AnimationTheme; label: string }[] = [
	{ id: 'aurora', label: 'Aurora — cortinas de luz suaves' },
	{ id: 'waves', label: 'Ondas — mar embaixo' },
	{ id: 'particles', label: 'Partículas — poeira flutuante' },
	{ id: 'starfield', label: 'Estrelas — céu com cintilar' },
	{ id: 'bubbles', label: 'Bolhas — subindo devagar' },
]

/** Stateless hash → [0, 1). Stable across frames and platforms. */
function hash01(index: number, seed: number): number {
	let h = (index * 0x9e3779b1 + seed * 0x85ebca6b) >>> 0
	h ^= h >>> 16
	h = Math.imul(h, 0x7feb352d) >>> 0
	h ^= h >>> 15
	h = Math.imul(h, 0x846ca68b) >>> 0
	h ^= h >>> 16
	// `^` yields a signed int32 — force it back to unsigned before dividing.
	return (h >>> 0) / 0x100000000
}

function clamp01(value: number): number {
	return Math.min(1, Math.max(0, value))
}

/** Convert '#rrggbb' to rgba() with alpha — cheap, no color model math. */
function rgba(hex: string, alpha: number): string {
	const m = hex.trim().match(/^#?([0-9a-f]{6})$/i)
	if (!m) return hex
	const n = parseInt(m[1], 16)
	const r = (n >> 16) & 0xff
	const g = (n >> 8) & 0xff
	const b = n & 0xff
	return `rgba(${r}, ${g}, ${b}, ${clamp01(alpha).toFixed(3)})`
}

// -- Aurora: vertical light curtains drifting sideways -----------------------

function drawAurora(f: AnimationFrame): void {
	const { ctx, width, height, seed, color1, color2 } = f
	const t = f.time * f.speed
	ctx.fillStyle = color1
	ctx.fillRect(0, 0, width, height)

	const bands = 5
	for (let i = 0; i < bands; i++) {
		const phase = hash01(i, seed) * Math.PI * 2
		const drift = Math.sin(t * (0.2 + 0.1 * hash01(i + 99, seed)) + phase)
		const x = (0.5 + 0.3 * drift) * width
		const w = (0.25 + 0.15 * hash01(i + 7, seed)) * width
		const alpha = 0.18 + 0.1 * Math.sin(t * 0.5 + phase)
		const grad = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0)
		grad.addColorStop(0, rgba(color2, 0))
		grad.addColorStop(0.5, rgba(color2, alpha))
		grad.addColorStop(1, rgba(color2, 0))
		ctx.fillStyle = grad
		ctx.fillRect(x - w / 2, 0, w, height)
	}
}

// -- Waves: layered sine bands at the bottom ---------------------------------

function drawWaves(f: AnimationFrame): void {
	const { ctx, width, height, seed, color1, color2 } = f
	const t = f.time * f.speed
	ctx.fillStyle = color1
	ctx.fillRect(0, 0, width, height)

	const layers = 4
	for (let i = 0; i < layers; i++) {
		const amp = (0.04 + 0.03 * hash01(i, seed)) * height
		const base = height * (0.72 + 0.07 * i)
		const wavelength = width * (0.8 + 0.5 * hash01(i + 13, seed))
		const speed = 0.3 + 0.25 * hash01(i + 31, seed)

		ctx.beginPath()
		ctx.moveTo(0, height)
		for (let x = 0; x <= width; x += 16) {
			const y =
				base +
				amp * Math.sin((x / wavelength) * Math.PI * 2 + t * speed + hash01(i + 5, seed) * 6.28)
			ctx.lineTo(x, y)
		}
		ctx.lineTo(width, height)
		ctx.closePath()
		ctx.fillStyle = rgba(color2, 0.16 + 0.1 * (1 - i / layers))
		ctx.fill()
	}
}

// -- Particles: soft dots drifting up with a horizontal sway -----------------

function drawParticles(f: AnimationFrame): void {
	const { ctx, width, height, seed, color1, color2 } = f
	const t = f.time * f.speed
	ctx.fillStyle = color1
	ctx.fillRect(0, 0, width, height)

	const count = 90
	for (let i = 0; i < count; i++) {
		const x0 = hash01(i, seed)
		const y0 = hash01(i + 501, seed)
		const rise = (0.02 + 0.05 * hash01(i + 77, seed)) * t
		const sway = 0.03 * Math.sin(t * (0.5 + hash01(i + 9, seed)) + i)

		// Modulo positioning keeps particles on screen, forever.
		const x = (((x0 + sway) % 1) + 1) % 1
		const y = 1 - ((((y0 + rise) % 1) + 1) % 1)

		const r = (2 + 6 * hash01(i + 201, seed)) * (width / 1920)
		const alpha = 0.25 + 0.4 * hash01(i + 303, seed)
		const grad = ctx.createRadialGradient(x * width, y * height, 0, x * width, y * height, r * 3)
		grad.addColorStop(0, rgba(color2, alpha))
		grad.addColorStop(1, rgba(color2, 0))
		ctx.fillStyle = grad
		ctx.beginPath()
		ctx.arc(x * width, y * height, r * 3, 0, Math.PI * 2)
		ctx.fill()
	}
}

// -- Starfield: twinkling dots with a slow parallax drift ---------------------

function drawStarfield(f: AnimationFrame): void {
	const { ctx, width, height, seed, color1, color2 } = f
	const t = f.time * f.speed
	ctx.fillStyle = color1
	ctx.fillRect(0, 0, width, height)

	const count = 160
	for (let i = 0; i < count; i++) {
		const depth = 0.3 + 0.7 * hash01(i, seed)
		const x = (((hash01(i + 11, seed) + 0.004 * depth * t) % 1) + 1) % 1
		const y = hash01(i + 23, seed)

		const r = (1 + 2.5 * depth) * (width / 1920)
		const twinkle = 0.5 + 0.5 * Math.sin(t * (1 + 2 * hash01(i + 41, seed)) + i * 1.7)
		const alpha = (0.25 + 0.6 * twinkle) * depth
		ctx.fillStyle = rgba(color2, alpha)
		ctx.beginPath()
		ctx.arc(x * width, y * height, r, 0, Math.PI * 2)
		ctx.fill()
	}
}

// -- Bubbles: circles rising with a wobble ------------------------------------

function drawBubbles(f: AnimationFrame): void {
	const { ctx, width, height, seed, color1, color2 } = f
	const t = f.time * f.speed
	ctx.fillStyle = color1
	ctx.fillRect(0, 0, width, height)

	const count = 24
	for (let i = 0; i < count; i++) {
		const rise = (0.03 + 0.06 * hash01(i, seed)) * t
		const y = 1 - ((((hash01(i + 61, seed) + rise) % 1) + 1) % 1)
		const wobble = 0.02 * Math.sin(t * (1 + hash01(i + 3, seed)) + i)
		const x = (((hash01(i + 17, seed) + wobble) % 1) + 1) % 1

		const r = (12 + 40 * hash01(i + 29, seed)) * (width / 1920)
		const alpha = 0.12 + 0.12 * hash01(i + 43, seed)
		ctx.beginPath()
		ctx.arc(x * width, y * height, r, 0, Math.PI * 2)
		ctx.fillStyle = rgba(color2, alpha)
		ctx.fill()
		// Little highlight to sell the "bubble" look.
		ctx.beginPath()
		ctx.arc(x * width - r * 0.3, y * height - r * 0.3, r * 0.25, 0, Math.PI * 2)
		ctx.fillStyle = rgba(color2, alpha * 1.6)
		ctx.fill()
	}
}

const painters: Partial<Record<AnimationTheme, (f: AnimationFrame) => void>> = {
	aurora: drawAurora,
	waves: drawWaves,
	particles: drawParticles,
	starfield: drawStarfield,
	bubbles: drawBubbles,
}

/** Draw one animation frame. Pure: same (theme, seed, time) → same pixels. */
export function drawAnimation(theme: AnimationTheme, frame: AnimationFrame): void {
	const painter = painters[theme] ?? drawAurora
	painter(frame)
}

export { hash01 }
