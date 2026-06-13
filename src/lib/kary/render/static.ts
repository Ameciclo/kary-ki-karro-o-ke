// ---------------------------------------------------------------------------
// Static preview fallback — when a project has no timings, the compiler emits
// no DRAW events (exports should not show frozen lyrics), but the editor
// preview still shows the first lines statically. This builds SlotStates the
// ProgramRenderer can draw via setStaticSlots(). Not part of the Program:
// drawTime -Infinity is not JSON-safe and static lyrics must not leak into
// exports.
// ---------------------------------------------------------------------------

import type { SlotState } from '../export/isa'
import type { Style } from '../kary'
import { computeLineHeight, type DisplayLine } from '../lyrics/layout'

/**
 * Lay out the first `maxSlots` display lines as always-visible slots,
 * positioned like the timed path (verticalPosition + lineSpacing + padding).
 */
export function buildStaticSlotStates(
	lines: DisplayLine[],
	style: Style,
	maxSlots: number,
	canvasHeight: number,
): SlotState[] {
	const lineCount = Math.min(lines.length, Math.max(1, maxSlots))
	const visibleLines = lines.slice(0, lineCount)
	const heights = visibleLines.map((l) => computeLineHeight(l, style))
	const totalHeight =
		heights.reduce((a, b) => a + b, 0) + Math.max(0, lineCount - 1) * style.lineSpacing

	let startY: number
	if (style.verticalPosition === 'top') startY = style.padding
	else if (style.verticalPosition === 'middle') startY = (canvasHeight - totalHeight) / 2
	else startY = canvasHeight - totalHeight - style.padding

	const slots: SlotState[] = []
	let cursor = startY
	for (let i = 0; i < lineCount; i++) {
		const line = visibleLines[i]
		slots.push({
			text: line.text,
			textColor: style.textColor,
			darkTextColor: style.darkTextColor,
			drawTime: -Infinity,
			clearTime: -1,
			fill: null,
			wsDiscard: line.wsDiscard,
			gaps: line.gaps.slice(),
			sublines: line.sublines.map((s) => ({
				kind: s.kind,
				langTag: s.langTag,
				text: s.text,
				tokens: s.tokens.slice(),
			})),
			y: cursor,
			height: heights[i],
		})
		cursor += heights[i] + style.lineSpacing
	}
	return slots
}
