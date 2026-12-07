// Shared direction of art. All geometry is a pure function of the media time.
// Canvas/OffscreenCanvas only; no DOM, external assets, clocks or random state.
import type { Ctx2D } from '../renderer'
import { parseCssColor } from '../color'
import { hash01 } from './elements'
import type { SceneFrame } from './scene'

export const TAU = Math.PI * 2
export const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x))
export const wrap = (x: number, period: number) => ((x % period) + period) % period
export const mix = (a: string, b: string, amount: number): string => {
	const x = parseCssColor(a),
		y = parseCssColor(b),
		k = clamp(amount)
	return (
		'#' +
		[x.r + (y.r - x.r) * k, x.g + (y.g - x.g) * k, x.b + (y.b - x.b) * k]
			.map((v) => Math.round(v).toString(16).padStart(2, '0'))
			.join('')
	)
}
const colorCache = new Map<string, ReturnType<typeof parseCssColor>>()
export function alpha(c: string, a: number): string {
	let v = colorCache.get(c)
	if (!v) {
		v = parseCssColor(c)
		if (colorCache.size >= 256) colorCache.clear()
		colorCache.set(c, v)
	}
	return `rgba(${v.r},${v.g},${v.b},${clamp(a) * v.a})`
}
export interface Palette {
	dark: string
	base: string
	mid: string
	accent: string
	light: string
	paper: string
}
// Cache color conversions, not frames; bounded even during color-picker editing.
const palettes = new Map<string, Palette>()
export function palette(f: SceneFrame): Palette {
	const key = `${f.color1}|${f.color2}`
	const prev = palettes.get(key)
	if (prev) return prev
	const dark = mix('#08121d', f.color1, 0.52)
	const base = mix(dark, f.color1, 0.57)
	const accent = mix(f.color2, '#ffffff', 0.22)
	const p = {
		dark,
		base,
		mid: mix(base, accent, 0.38),
		accent,
		light: mix(accent, '#fff5dc', 0.57),
		paper: mix(accent, '#fff9e8', 0.87),
	}
	if (palettes.size >= 32) palettes.clear()
	palettes.set(key, p)
	return p
}
export function scene(
	f: SceneFrame,
	paint: (c: Ctx2D, w: number, h: number, p: Palette, t: number) => void,
): void {
	const c = f.ctx,
		s = Math.min(f.width / 1600, f.height / 900)
	if (!(s > 0)) return
	c.save()
	try {
		c.scale(s, s)
		paint(c, f.width / s, f.height / s, palette(f), f.time * f.speed)
	} finally {
		c.restore()
	}
}
export function disk(c: Ctx2D, x: number, y: number, r: number, color: string): void {
	c.fillStyle = color
	c.beginPath()
	c.arc(x, y, Math.max(0, r), 0, TAU)
	c.fill()
}
export function stroke(c: Ctx2D, points: number[][], color: string, lw: number): void {
	if (!points.length) return
	c.strokeStyle = color
	c.lineWidth = lw
	c.lineCap = 'round'
	c.lineJoin = 'round'
	c.beginPath()
	points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
	c.stroke()
}
export function sky(c: Ctx2D, w: number, h: number, p: Palette, x = 0.78, y = 0.2): void {
	const g = c.createLinearGradient(0, 0, 0, h)
	g.addColorStop(0, p.dark)
	g.addColorStop(0.63, p.base)
	g.addColorStop(1, p.mid)
	c.fillStyle = g
	c.fillRect(0, 0, w, h)
	const r = Math.max(w, h) * 0.54,
		glow = c.createRadialGradient(w * x, h * y, 0, w * x, h * y, r)
	glow.addColorStop(0, alpha(p.accent, 0.3))
	glow.addColorStop(0.43, alpha(p.accent, 0.12))
	glow.addColorStop(1, alpha(p.accent, 0))
	c.fillStyle = glow
	c.fillRect(0, 0, w, h)
}
export function finish(c: Ctx2D, w: number, h: number, p: Palette): void {
	// Central reading field; low contrast without an obvious rectangular panel.
	const g = c.createRadialGradient(w * 0.5, h * 0.42, 0, w * 0.5, h * 0.42, Math.max(w, h) * 0.52)
	g.addColorStop(0, alpha(p.dark, 0.25))
	g.addColorStop(0.55, alpha(p.dark, 0.09))
	g.addColorStop(1, alpha(p.dark, 0))
	c.fillStyle = g
	c.fillRect(0, 0, w, h)
	const edge = c.createLinearGradient(0, 0, 0, h)
	edge.addColorStop(0, alpha(p.dark, 0.17))
	edge.addColorStop(0.22, alpha(p.dark, 0))
	edge.addColorStop(0.79, alpha(p.dark, 0))
	edge.addColorStop(1, alpha(p.dark, 0.3))
	c.fillStyle = edge
	c.fillRect(0, 0, w, h)
}
export function moon(c: Ctx2D, x: number, y: number, r: number, p: Palette, energy: number): void {
	const glow = c.createRadialGradient(x, y, r * 0.3, x, y, r * 2.5)
	glow.addColorStop(0, alpha(p.light, 0.22 + energy * 0.08))
	glow.addColorStop(1, alpha(p.light, 0))
	c.fillStyle = glow
	c.fillRect(x - r * 2.5, y - r * 2.5, r * 5, r * 5)
	disk(c, x, y, r, alpha(p.light, 0.64))
	c.save()
	c.beginPath()
	c.arc(x, y, r, 0, TAU)
	c.clip()
	for (let i = 0; i < 5; i++) {
		c.fillStyle = alpha(p.mid, 0.12 + i * 0.03)
		c.fillRect(x - r, y + r * (0.2 + i * 0.17), r * 2, 2 + i * 1.4)
	}
	c.restore()
}
export function dust(
	c: Ctx2D,
	w: number,
	h: number,
	f: SceneFrame,
	p: Palette,
	t: number,
	n = 25,
): void {
	for (let i = 0; i < n; i++) {
		const x = wrap(hash01(i + 809, f.seed) * w - t * (4 + hash01(i + 1001, f.seed) * 9), w),
			y = h * (0.045 + 0.63 * hash01(i + 900, f.seed))
		const a = (0.1 + 0.22 * hash01(i + 123, f.seed)) * (0.8 + 0.2 * Math.sin(t * 0.55 + i))
		disk(c, x, y, 1 + hash01(i + 600, f.seed) * 2, alpha(p.light, a))
	}
}
export function sprite(
	c: Ctx2D,
	img: CanvasImageSource,
	x: number,
	y: number,
	w: number,
	h: number,
): void {
	const source = img as {
		width?: number
		height?: number
		naturalWidth?: number
		naturalHeight?: number
		videoWidth?: number
		videoHeight?: number
	}
	const sw = source.naturalWidth || source.videoWidth || source.width || 1,
		sh = source.naturalHeight || source.videoHeight || source.height || 1
	const s = Math.min(w / sw, h / sh)
	c.drawImage(img, x - (sw * s) / 2, y - (sh * s) / 2, sw * s, sh * s)
}
// Bicycle based on a classic diamond frame. Wheels and cranks remain independent.
export function bike(
	c: Ctx2D,
	x: number,
	ground: number,
	r: number,
	angle: number,
	p: Palette,
	svg: CanvasImageSource | null,
	energy = 0,
): void {
	r = clamp(r, 12, 185)
	if (svg) {
		sprite(c, svg, x, ground - r * 1.27, r * 5.8, r * 2.54)
		return
	}
	c.save()
	c.translate(x, ground - r)
	c.scale(r, r)
	const back = -1.65,
		front = 1.65,
		ink = p.paper,
		accent = p.light
	// Ground shadow and rim/tire layers.
	c.fillStyle = alpha(p.dark, 0.55)
	c.beginPath()
	c.ellipse(0, 1.03, 2.78, 0.15, 0, 0, TAU)
	c.fill()
	for (const wx of [back, front]) {
		c.strokeStyle = alpha(p.dark, 0.85)
		c.lineWidth = 0.18
		c.beginPath()
		c.arc(wx, 0, 1, 0, TAU)
		c.stroke()
		c.strokeStyle = ink
		c.lineWidth = 0.069
		c.beginPath()
		c.arc(wx, 0, 1, 0, TAU)
		c.stroke()
		c.strokeStyle = alpha(p.light, 0.48)
		c.lineWidth = 0.021
		c.beginPath()
		c.arc(wx, 0, 0.89, 0, TAU)
		c.stroke()
		c.beginPath()
		for (let j = 0; j < 12; j++) {
			const a = angle + (j * TAU) / 12
			c.moveTo(wx, 0)
			c.lineTo(wx + Math.cos(a) * 0.89, Math.sin(a) * 0.89)
		}
		c.stroke()
		disk(c, wx, 0, 0.092, ink)
	}
	const seat = [-0.87, -1.36],
		crank = [-0.23, 0.05],
		head = [0.87, -1.12],
		fork = [1.02, -0.77]
	const frame = [[back, 0], seat, head, fork, crank, [back, 0]]
	stroke(c, frame, alpha(p.dark, 0.86), 0.145)
	stroke(c, frame, accent, 0.085)
	stroke(c, [seat, crank], alpha(p.dark, 0.85), 0.15)
	stroke(c, [seat, crank], ink, 0.09)
	stroke(c, [fork, [front, 0]], ink, 0.1)
	stroke(c, [head, [0.73, -1.58], [1.16, -1.61], [1.35, -1.49]], ink, 0.084)
	stroke(c, [seat, [-0.99, -1.67]], ink, 0.07)
	stroke(
		c,
		[
			[-1.3, -1.67],
			[-0.73, -1.67],
		],
		ink,
		0.13,
	)
	stroke(
		c,
		[
			[back, -0.1],
			[-0.23, -0.1],
		],
		alpha(p.light, 0.55),
		0.035,
	)
	stroke(
		c,
		[
			[back, 0.1],
			[-0.23, 0.2],
		],
		alpha(p.light, 0.55),
		0.035,
	)
	c.strokeStyle = ink
	c.lineWidth = 0.055
	c.beginPath()
	c.arc(crank[0], crank[1], 0.27, 0, TAU)
	c.stroke()
	disk(c, crank[0], crank[1], 0.07, ink)
	const a = angle * 0.42,
		px = crank[0] + Math.cos(a) * 0.39,
		py = crank[1] + Math.sin(a) * 0.39
	stroke(
		c,
		[
			[crank[0] - Math.cos(a) * 0.39, crank[1] - Math.sin(a) * 0.39],
			[px, py],
		],
		ink,
		0.07,
	)
	stroke(
		c,
		[
			[px - 0.13, py],
			[px + 0.13, py],
		],
		accent,
		0.08,
	)
	disk(c, 1.22, -1.35, 0.07, alpha(p.paper, 0.75 + 0.25 * energy))
	disk(c, -1.35, -1.3, 0.065, '#d96a61')
	c.restore()
}
export function road(
	c: Ctx2D,
	w: number,
	h: number,
	y: number,
	p: Palette,
	t: number,
	speed: number,
): void {
	c.fillStyle = p.dark
	c.fillRect(0, y, w, h - y)
	c.fillStyle = alpha(p.accent, 0.19)
	c.fillRect(0, y, w, 4)
	c.fillStyle = alpha(p.light, 0.18)
	c.fillRect(0, y + 12, w, 1.5)
	const period = 180,
		drift = wrap(t * speed, period)
	c.fillStyle = alpha(p.light, 0.28)
	for (let x = -drift - period; x < w; x += period)
		c.fillRect(x, y + (h - y) * 0.58, period * 0.37, 4)
}
export function gear(
	c: Ctx2D,
	x: number,
	y: number,
	r: number,
	a: number,
	p: Palette,
	opacity: number,
	teeth = 18,
): void {
	c.save()
	c.translate(x, y)
	c.rotate(a)
	c.strokeStyle = alpha(p.light, opacity)
	c.lineWidth = Math.max(1.4, r * 0.025)
	c.beginPath()
	for (let i = 0; i < teeth * 4; i++) {
		const q = (i * TAU) / (teeth * 4),
			v = i % 4 === 1 || i % 4 === 2 ? r : r * 0.86
		const px = Math.cos(q) * v,
			py = Math.sin(q) * v
		i ? c.lineTo(px, py) : c.moveTo(px, py)
	}
	c.closePath()
	c.stroke()
	c.beginPath()
	c.arc(0, 0, r * 0.69, 0, TAU)
	c.stroke()
	c.beginPath()
	c.arc(0, 0, r * 0.24, 0, TAU)
	c.stroke()
	for (let i = 0; i < 5; i++) {
		const q = (i * TAU) / 5
		stroke(
			c,
			[
				[Math.cos(q) * r * 0.26, Math.sin(q) * r * 0.26],
				[Math.cos(q) * r * 0.65, Math.sin(q) * r * 0.65],
			],
			alpha(p.light, opacity),
			Math.max(1.5, r * 0.055),
		)
		disk(
			c,
			Math.cos(q) * r * 0.42,
			Math.sin(q) * r * 0.42,
			r * 0.038,
			alpha(p.paper, opacity * 0.7),
		)
	}
	c.restore()
}
export function heart(
	c: Ctx2D,
	x: number,
	y: number,
	r: number,
	a: number,
	p: Palette,
	opacity: number,
	filled = false,
): void {
	c.save()
	c.translate(x, y)
	c.rotate(a)
	c.scale(r, r)
	c.beginPath()
	c.moveTo(0, 0.84)
	c.bezierCurveTo(-0.17, 0.66, -1.0, 0.16, -1, -0.3)
	c.bezierCurveTo(-1, -0.89, -0.28, -1.04, 0, -0.47)
	c.bezierCurveTo(0.28, -1.04, 1, -0.89, 1, -0.3)
	c.bezierCurveTo(1, 0.16, 0.17, 0.66, 0, 0.84)
	c.closePath()
	if (filled) {
		c.fillStyle = alpha(p.accent, opacity * 0.18)
		c.fill()
	}
	c.strokeStyle = alpha(p.light, opacity)
	c.lineWidth = 0.025
	c.stroke()
	c.restore()
}

// ---------------------------------------------------------------------------
// Ameciclo mark — catraca (turnstile rosette) + coração, vectorized from the
// official logo SVGs so each part can move, pulse and separate independently.
// Both silhouettes are normalized: centered, unit max radius, clockwise.
// ---------------------------------------------------------------------------
export const CATRACA: number[][] = [
	[0.7597, 0.2059],
	[0.7567, 0.3032],
	[0.7962, 0.3541],
	[0.8453, 0.3873],
	[0.8707, 0.4321],
	[0.8394, 0.5173],
	[0.7776, 0.5837],
	[0.6744, 0.5528],
	[0.6112, 0.5406],
	[0.5258, 0.5874],
	[0.4705, 0.6677],
	[0.4763, 0.7318],
	[0.4995, 0.7863],
	[0.4244, 0.8925],
	[0.3365, 0.9149],
	[0.2945, 0.8851],
	[0.2663, 0.833],
	[0.2198, 0.7886],
	[0.1226, 0.7818],
	[0.0328, 0.8195],
	[-0.0069, 0.9349],
	[-0.0371, 0.9767],
	[-0.1275, 0.9837],
	[-0.2137, 0.9551],
	[-0.2328, 0.9073],
	[-0.2284, 0.8482],
	[-0.3216, 0.7273],
	[-0.4176, 0.7105],
	[-0.4735, 0.7424],
	[-0.5134, 0.7862],
	[-0.5614, 0.805],
	[-0.6413, 0.7619],
	[-0.6885, 0.6408],
	[-0.6528, 0.5936],
	[-0.6318, 0.5327],
	[-0.666, 0.4415],
	[-0.7376, 0.3754],
	[-0.8019, 0.372],
	[-0.8591, 0.3873],
	[-0.9535, 0.2978],
	[-0.9632, 0.2076],
	[-0.9278, 0.1703],
	[-0.8722, 0.1498],
	[-0.8216, 0.11],
	[-0.8011, 0.0148],
	[-0.8778, -0.1171],
	[-0.9342, -0.1353],
	[-0.9712, -0.171],
	[-0.9652, -0.2616],
	[-0.9247, -0.3427],
	[-0.8747, -0.3549],
	[-0.8168, -0.3421],
	[-0.6839, -0.4172],
	[-0.6536, -0.5098],
	[-0.6773, -0.5697],
	[-0.7149, -0.6154],
	[-0.7267, -0.6655],
	[-0.6727, -0.7385],
	[-0.546, -0.7681],
	[-0.5043, -0.726],
	[-0.4471, -0.6964],
	[-0.352, -0.7173],
	[-0.2764, -0.7788],
	[-0.2638, -0.8419],
	[-0.2536, -0.9493],
	[-0.1688, -0.9814],
	[-0.0781, -0.9783],
	[-0.0463, -0.9379],
	[-0.0339, -0.8799],
	[-0.0017, -0.8242],
	[0.0896, -0.7903],
	[0.2311, -0.8475],
	[0.2571, -0.9008],
	[0.2978, -0.9323],
	[0.3866, -0.9135],
	[0.4611, -0.8618],
	[0.4661, -0.8106],
	[0.442, -0.6908],
	[0.5005, -0.6129],
	[0.5878, -0.5697],
	[0.6505, -0.5846],
	[0.7012, -0.6154],
	[0.7524, -0.6199],
	[0.8169, -0.5561],
	[0.8282, -0.4265],
	[0.7806, -0.3912],
	[0.7432, -0.3387],
	[0.7504, -0.2415],
	[0.8005, -0.158],
	[0.8612, -0.1366],
	[0.966, -0.1113],
	[0.9858, -0.0227],
	[0.9697, 0.0666],
	[0.9252, 0.0924],
	[0.8661, 0.0964],
	[0.8063, 0.1203],
]
export const AMECICLO_HEART: number[][] = [
	[-0.1161, 0.8266],
	[-0.1161, 0.8266],
	[-0.1605, 0.7764],
	[-0.222, 0.7101],
	[-0.295, 0.6338],
	[-0.3737, 0.5533],
	[-0.4525, 0.4745],
	[-0.6253, 0.3008],
	[-0.7439, 0.1713],
	[-0.8199, 0.07],
	[-0.8653, -0.0189],
	[-0.8919, -0.1111],
	[-0.9052, -0.2216],
	[-0.9052, -0.2216],
	[-0.8997, -0.3342],
	[-0.8769, -0.4424],
	[-0.8381, -0.5399],
	[-0.7846, -0.62],
	[-0.7174, -0.6796],
	[-0.6322, -0.7291],
	[-0.538, -0.7652],
	[-0.4439, -0.7843],
	[-0.359, -0.783],
	[-0.3044, -0.7686],
	[-0.2428, -0.7436],
	[-0.2428, -0.7436],
	[-0.1805, -0.7114],
	[-0.124, -0.6752],
	[-0.0798, -0.6384],
	[-0.0467, -0.6077],
	[-0.0194, -0.594],
	[0.0101, -0.5984],
	[0.0501, -0.622],
	[0.1085, -0.6662],
	[0.1893, -0.7212],
	[0.2689, -0.7586],
	[0.3492, -0.7788],
	[0.3492, -0.7788],
	[0.4319, -0.7824],
	[0.5189, -0.7697],
	[0.6437, -0.72],
	[0.7502, -0.6369],
	[0.8323, -0.5282],
	[0.8839, -0.4022],
	[0.8991, -0.2669],
	[0.8868, -0.1617],
	[0.8587, -0.0579],
	[0.8156, 0.0425],
	[0.7583, 0.1372],
	[0.7583, 0.1372],
	[0.6878, 0.2243],
	[0.6579, 0.2552],
	[0.6113, 0.3017],
	[0.5526, 0.3593],
	[0.4863, 0.4236],
	[0.4171, 0.49],
	[0.3457, 0.5595],
	[0.2732, 0.6325],
	[0.205, 0.7034],
	[0.1463, 0.7668],
	[0.1024, 0.817],
	[0.1024, 0.817],
	[0.0691, 0.8572],
	[0.0396, 0.8924],
	[0.0157, 0.9204],
	[-0.0006, 0.9391],
	[-0.0077, 0.9463],
	[-0.0146, 0.9407],
	[-0.0307, 0.9239],
	[-0.0542, 0.898],
	[-0.0832, 0.8649],
	[-0.1161, 0.8266],
]
// True relative placement from the source SVGs: the heart is concentric with
// the catraca and spans ~58% of its radius.
export const AMECICLO_HEART_R = 0.5824
function silhouette(
	c: Ctx2D,
	pts: number[][],
	x: number,
	y: number,
	r: number,
	a: number,
	color: string,
): void {
	if (!(r > 0)) return
	c.save()
	c.translate(x, y)
	c.rotate(a)
	c.fillStyle = color
	c.beginPath()
	pts.forEach(([px, py], i) => (i ? c.lineTo(px * r, py * r) : c.moveTo(px * r, py * r)))
	c.closePath()
	c.fill()
	c.restore()
}
// The white turnstile rosette of the Ameciclo logo.
export function catraca(
	c: Ctx2D,
	x: number,
	y: number,
	r: number,
	a: number,
	p: Palette,
	opacity = 1,
): void {
	silhouette(c, CATRACA, x, y, r, a, alpha(mix('#ffffff', p.paper, 0.45), opacity))
}
// The red heart of the Ameciclo logo (kept recognizably red in any palette).
export function amecicloHeart(
	c: Ctx2D,
	x: number,
	y: number,
	r: number,
	a: number,
	p: Palette,
	opacity = 1,
): void {
	silhouette(c, AMECICLO_HEART, x, y, r, a, alpha(mix('#ff0000', p.accent, 0.12), opacity))
}
export interface AmecicloMotion {
	// Catraca: drifts up and spins away while the heart keeps beating alone.
	lift?: number // 0..1 separation amount
	gearAngle?: number // radians
	gearScale?: number
	heartScale?: number
	opacity?: number
}
export function amecicloMark(
	c: Ctx2D,
	x: number,
	y: number,
	r: number,
	p: Palette,
	m: AmecicloMotion = {},
): void {
	const lift = clamp(m.lift ?? 0),
		gs = clamp(m.gearScale ?? 1, 0.05, 20),
		hs = clamp(m.heartScale ?? 1, 0.05, 20),
		o = m.opacity ?? 1
	// Gear lifts away with a slow spin; the heart stays put, pulsing.
	catraca(c, x, y - r * lift * 0.62, r * gs, m.gearAngle ?? 0, p, o * (1 - lift * 0.45))
	amecicloHeart(c, x, y, r * AMECICLO_HEART_R * hs, 0, p, o)
}
