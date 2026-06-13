// ---------------------------------------------------------------------------
// Color helpers (perceptually uniform dot fill).
// Worker-safe: color parsing uses OffscreenCanvas, not document.
// ---------------------------------------------------------------------------

export interface RGBA {
	/** 0–255 (sRGB). */
	r: number
	g: number
	b: number
	/** 0–1. */
	a: number
}

let colorParseCtx: OffscreenCanvasRenderingContext2D | null = null
function getColorParseCtx(): OffscreenCanvasRenderingContext2D {
	if (!colorParseCtx) {
		colorParseCtx = new OffscreenCanvas(1, 1).getContext('2d')!
	}
	return colorParseCtx
}

/** Parse any CSS color string to sRGB RGBA via the canvas normalizer. */
export function parseCssColor(str: string): RGBA {
	const ctx = getColorParseCtx()
	ctx.fillStyle = '#000000'
	ctx.fillStyle = str
	const norm = ctx.fillStyle // normalized: '#rrggbb' or 'rgba(r, g, b, a)'
	if (norm.startsWith('#')) {
		return {
			r: parseInt(norm.slice(1, 3), 16),
			g: parseInt(norm.slice(3, 5), 16),
			b: parseInt(norm.slice(5, 7), 16),
			a: 1,
		}
	}
	const m = norm.match(/rgba?\(([^)]+)\)/)
	if (m) {
		const parts = m[1].split(',').map((p) => parseFloat(p.trim()))
		return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 }
	}
	return { r: 255, g: 255, b: 255, a: 1 }
}

function srgbToLinear(c: number): number {
	const x = c / 255
	return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
}
function linearToSrgb(c: number): number {
	const x = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055
	return Math.round(Math.min(1, Math.max(0, x)) * 255)
}

export interface Oklab {
	L: number
	a: number
	b: number
	alpha: number
}

export function rgbaToOklab(c: RGBA): Oklab {
	const lr = srgbToLinear(c.r)
	const lg = srgbToLinear(c.g)
	const lb = srgbToLinear(c.b)
	const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
	const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
	const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
	return {
		L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
		alpha: c.a,
	}
}

export function oklabToRgba(o: Oklab): RGBA {
	const l_ = o.L + 0.3963377774 * o.a + 0.2158037573 * o.b
	const m_ = o.L - 0.1055613458 * o.a - 0.0638541728 * o.b
	const s_ = o.L - 0.0894841775 * o.a - 1.291485548 * o.b
	const l = l_ * l_ * l_
	const m = m_ * m_ * m_
	const s = s_ * s_ * s_
	return {
		r: linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
		g: linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
		b: linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
		a: o.alpha,
	}
}

/** Perceptually uniform mix of two colors at t∈[0,1] via OKLab. */
export function mixOklab(c0: RGBA, c1: RGBA, t: number): RGBA {
	const a = rgbaToOklab(c0)
	const b = rgbaToOklab(c1)
	return oklabToRgba({
		L: a.L + (b.L - a.L) * t,
		a: a.a + (b.a - a.a) * t,
		b: a.b + (b.b - a.b) * t,
		alpha: a.alpha + (b.alpha - a.alpha) * t,
	})
}
