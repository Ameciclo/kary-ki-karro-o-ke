// ---------------------------------------------------------------------------
// Canonical text measurement shared by the canvas renderers (preview + export)
// and the layout-issue detector.
//
// Letter-spacing is treated as a gap *between* adjacent glyphs only — n-1 gaps
// for n glyphs, with no trailing gap after the final glyph. This matches the
// native renderer. Canvas `measureText` with `letterSpacing` set instead adds a
// trailing gap after every glyph (n gaps), so widths derived from it must trim
// one `letterSpacing` to agree with native.
// ---------------------------------------------------------------------------

import type { Style } from '../kary'
import type { GapKind } from './ast'
import { getFontString } from '../font'

/** Minimal line shape needed for content measurement (DisplayLine or SlotState). */
export interface MeasurableLine {
	text: string
	sublines: { kind: string; tokens: string[] }[]
	wsDiscard: boolean
	/** Per-boundary gap kind (length `tokens - 1`). Empty defaults to all-auto. */
	gaps: GapKind[]
}

/** True if `ch` is a CJK ideograph or Japanese kana — kept tight by `auto`. */
export function isCJK(ch: string): boolean {
	return /[\p{Ideographic}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(ch)
}

/**
 * Whether the boundary between `left` and `right` should render a space.
 * `auto` renders a space unless both adjacent glyphs are CJK.
 */
export function gapRendersSpace(kind: GapKind, left: string, right: string): boolean {
	if (kind === 'tight') return false
	if (kind === 'space') return true
	const l = [...left].at(-1) ?? ''
	const r = [...right][0] ?? ''
	return !(isCJK(l) && isCJK(r))
}

/**
 * Advance (px) of a kept space between discard-mode cells: the primary-font
 * space glyph, trimmed of the trailing letter-spacing gap (matches native).
 */
export function spaceGapWidth(c: MeasureCtx, style: Style): number {
	c.font = getFontString(style.fontFamily, style.textSize, style.fontWeight, style.fontStyle)
	c.letterSpacing = `${style.letterSpacing}px`
	return trimTrailing(c.measureText(' ').width, ' ', style.letterSpacing)
}

/** Minimal canvas-context surface needed for measurement. */
export interface MeasureCtx {
	font: string
	letterSpacing: string
	measureText(text: string): TextMetrics
}

/**
 * Remove the trailing letter-spacing gap that canvas `measureText` adds after
 * the final glyph, yielding the true inter-glyph (n-1 gaps) advance width.
 */
export function trimTrailing(width: number, text: string, letterSpacing: number): number {
	return text.length > 0 ? width - letterSpacing : 0
}

/** Configure `c` for the primary font and return a token's visible width. */
export function primaryTokenWidth(c: MeasureCtx, token: string, style: Style): number {
	c.font = getFontString(style.fontFamily, style.textSize, style.fontWeight, style.fontStyle)
	c.letterSpacing = `${style.letterSpacing}px`
	return trimTrailing(c.measureText(token).width, token, style.letterSpacing)
}

/** Configure `c` for the ruby font (no letter-spacing) and return a token width. */
export function rubyTokenWidth(c: MeasureCtx, token: string, style: Style): number {
	const rubyPx = style.textSize * style.rubySize
	const rubyFamily = style.rubyFontFamily || style.fontFamily
	c.font = getFontString(rubyFamily, rubyPx, style.rubyFontWeight, style.rubyFontStyle)
	c.letterSpacing = '0px'
	return c.measureText(token).width
}

/**
 * Rendered content width (px) of a primary line as the canvas renderers draw
 * it. Keep mode = trimmed whole-text width; discard mode = sum of per-token
 * cell widths (max of primary/ruby token) plus inter-cell letter-spacing.
 */
export function lineContentWidth(c: MeasureCtx, line: MeasurableLine, style: Style): number {
	const tokens = line.text.split(/\s+/).filter((s) => s.length > 0)
	if (tokens.length === 0) return 0

	if (!line.wsDiscard) {
		c.font = getFontString(style.fontFamily, style.textSize, style.fontWeight, style.fontStyle)
		c.letterSpacing = `${style.letterSpacing}px`
		return trimTrailing(c.measureText(line.text).width, line.text, style.letterSpacing)
	}

	const rubyTokens = line.sublines.find((s) => s.kind === 'ruby')?.tokens ?? []
	let total = 0
	for (let i = 0; i < tokens.length; i++) {
		const pw = primaryTokenWidth(c, tokens[i], style)
		const r = rubyTokens[i]
		const rw = r != null && r !== '_' ? rubyTokenWidth(c, r, style) : 0
		total += Math.max(pw, rw)
	}
	const space = spaceGapWidth(c, style)
	for (let i = 0; i < tokens.length - 1; i++) {
		total += gapRendersSpace(line.gaps[i] ?? 'auto', tokens[i], tokens[i + 1])
			? space
			: style.letterSpacing
	}
	return total
}

/**
 * Compute the left edge (px) at which a primary line of the given content width
 * should be drawn for the requested alignment, anchored at `xPos`.
 */
export function lineTextLeft(
	xPos: number,
	contentWidth: number,
	textAlign: Style['textAlign'],
): number {
	if (textAlign === 'left') return xPos
	if (textAlign === 'right') return xPos - contentWidth
	return xPos - contentWidth / 2
}
