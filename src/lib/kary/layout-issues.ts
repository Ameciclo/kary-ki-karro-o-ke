// ---------------------------------------------------------------------------
// Layout Issues — detected problems with lyrics rendering layout
// ---------------------------------------------------------------------------

import { getFontString } from './font'
import type { Project } from './kary'
import type { LyricsDocument } from './lyrics/ast'
import { MIN_INTERLUDE_GAP } from './lyrics/commands'
import {
	buildPaddedLines,
	prepareInterludes,
	resolveInterludeWindow,
	type Segment,
} from './lyrics/layout'
import { lineContentWidth } from './lyrics/measure'

const CANVAS_W = 1920
const CANVAS_H = 1080

export type LayoutIssueSeverity = 'error' | 'warning'

export interface LayoutIssue {
	/** Stable identifier for deduplication (e.g. "lines-overflow", "line-too-long:3"). */
	id: string
	severity: LayoutIssueSeverity
	/** Short human-readable description. */
	message: string
	/** Guidance on how to fix the issue. */
	suggestion: string
	/** Optional 1-based lyric line index related to this issue. */
	lineIndex?: number
}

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
 *
 * `doc` and `segments` are the shared parsed/segmented lyrics from editor state
 * (passed in to avoid re-parsing here).
 */
export function detectLayoutIssues(
	project: Project | null,
	doc: LyricsDocument | null,
	segments: Segment[],
	duration: number,
): LayoutIssue[] {
	if (!project) return []

	const style = project.style
	const overlay = project.overlay
	const lyrics = project.lyrics
	if (!lyrics.trim()) return []

	const issues: LayoutIssue[] = []

	const mc = getMeasureCtx()
	if (mc) {
		mc.font = getFontString(style.fontFamily, style.textSize, style.fontWeight, style.fontStyle)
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
			suggestion: 'Decrease max lines, font size, or line spacing to fit within the canvas bounds.',
		})
	}

	if (!doc) return issues

	// Display lines carry wsDiscard + ruby sublines, so width measurement
	// matches the renderer (cell layout in discard mode, trimmed primary in
	// keep mode) instead of naively measuring the raw text.
	const displayLines = segments.flatMap((s) => s.groups.flatMap((g) => g.lines))

	// Check 2: Individual lines too long
	if (mc) {
		for (const line of displayLines) {
			const width = lineContentWidth(mc, line, style)
			if (width > CANVAS_W) {
				// Overflows the entire canvas — error
				issues.push({
					id: `line-too-long:${line.index}`,
					severity: 'error',
					message: `Line ${line.index} overflows the canvas.`,
					suggestion: 'Shorten the text or decrease the font size to fix.',
					lineIndex: line.index,
				})
			} else if (width > availableWidth) {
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

	// Check 4: Interlude gap windows
	if (doc) {
		const F = style.fadeDuration
		const P = overlay.predraw
		const Q = overlay.postdraw
		const placements = prepareInterludes(doc.nodes, project.timing, duration, P, Q, F)
		for (const p of placements) {
			const { start, end } = resolveInterludeWindow(
				p,
				project.interludes.find((o) => o.index === p.ordinal),
			)
			const lineIndex = p.prevIndex ?? p.nextIndex ?? undefined
			const span = end - start
			if (span <= 0) {
				issues.push({
					id: `interlude-no-gap:${p.ordinal}`,
					severity: 'error',
					message: `Interlude ${p.ordinal + 1} has no time to show — the surrounding lyrics leave no gap.`,
					suggestion:
						'Set an explicit end time on the preceding line, increase the gap between lyrics, or drag the interlude handles on the timeline.',
					lineIndex,
				})
			} else if (span < MIN_INTERLUDE_GAP) {
				issues.push({
					id: `interlude-short-gap:${p.ordinal}`,
					severity: 'warning',
					message: `Interlude ${p.ordinal + 1} fills only ${span.toFixed(2)}s — too short to be meaningful.`,
					suggestion: `Interludes are intended for instrumental breaks longer than ${MIN_INTERLUDE_GAP}s. Remove the marker or widen the gap.`,
					lineIndex,
				})
			}
		}
	}

	return issues
}
