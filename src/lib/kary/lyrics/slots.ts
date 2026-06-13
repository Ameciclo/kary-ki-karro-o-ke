// ---------------------------------------------------------------------------
// Shared slot algorithm — produces the draw/clear event list for a segment.
//
// The preview renderer and the export compiler both need the same batched
// slot algorithm. This module implements it once and exposes two interfaces:
//
//   1. computeSegmentEvents(segment, M, B, P, Q, F)
//        → SlotEvent[] — a list of (slot, line, drawTime, clearTime) tuples
//        covering the entire segment timeline.  Used by the export compiler
//        to emit DRAW/UNDRAW instructions.
//
//   2. querySegmentSlots(events, M, T, F)
//        → (SlotSnapshot | null)[] — the slot state at time T, evaluated
//        from the precomputed event list.  Used by the preview renderer.
//
// Both operate on the same event list, guaranteeing identical behaviour.
// ---------------------------------------------------------------------------

import { buildPaddedLines, type DisplayLine, type Segment } from './layout'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * A single slot assignment: a line drawn to a slot at `drawTime`,
 * cleared (fade-out begins) at `clearTime`.
 */
export interface SlotEvent {
	/** Slot index (0-based, 0..M-1). */
	slot: number
	/** The display line drawn, or null for an empty padding slot. */
	line: DisplayLine | null
	/** Absolute time when the line is drawn (fade-in starts). */
	drawTime: number
	/**
	 * Absolute time when fade-out begins.
	 * -1 means "not yet cleared" — the caller must supply a final clear
	 * time (e.g. segment end + Q) for lines that survive to the end.
	 * This value is always resolved by computeSegmentEvents.
	 */
	clearTime: number
	/**
	 * Final y-position (px from top of canvas) for this slot.
	 * Populated by `assignSlotPositions`. 0 until layout pass runs.
	 */
	y: number
	/**
	 * Final height (px) reserved for this slot occupancy. Equals the max
	 * height across all events on the same slot index within the segment,
	 * so slot reuses inherit a stable y. Populated by `assignSlotPositions`.
	 */
	height: number
}

/**
 * A snapshot of a slot at a specific time, suitable for rendering.
 */
export interface SlotSnapshot {
	line: DisplayLine
	drawTime: number
	clearTime: number
	/** Frozen y-position (px) for this slot, from `assignSlotPositions`. */
	y: number
	/** Reserved height (px), from `assignSlotPositions`. */
	height: number
}

// ---------------------------------------------------------------------------
// computeSegmentEvents
// ---------------------------------------------------------------------------

/**
 * Walk the batched slot algorithm for a single segment and produce the
 * complete list of slot events.
 *
 * This is the single canonical implementation of the algorithm described
 * in Preview.svelte's header comment. It mirrors the preview's
 * computeSegmentSlots logic exactly, but instead of querying "what's
 * visible at T?", it walks forward through the timeline and records
 * every draw/clear transition.
 *
 * @param segment The segment (break-delimited group of lyric lines).
 * @param M       Max simultaneous lines (overlay.lines), already clamped ≥ 1.
 * @param B       Batch size (overlay.batch), already clamped ≥ 1.
 * @param P       Predraw time in seconds.
 * @param Q       Postdraw time in seconds.
 * @param F       Fade duration in seconds.
 * @returns       Ordered list of slot events for the segment.
 */
export function computeSegmentEvents(
	segment: Segment,
	M: number,
	B: number,
	P: number,
	Q: number,
	F: number,
): SlotEvent[] {
	const padded = buildPaddedLines(segment, M, B)
	const N = padded.length
	const lines = segment.groups.flatMap((g) => g.lines)
	const effectiveSlots = Math.min(lines.length, M)

	const events: SlotEvent[] = []

	// Find first timed line for initial predraw check
	const firstTimedLine = padded.find((l) => l !== null && l.start !== -1)
	if (!firstTimedLine) {
		// No timed lines — emit static draws with no clear
		const initialCount = Math.min(effectiveSlots, N)
		for (let i = 0; i < initialCount; i++) {
			const line = padded[i]
			events.push({
				slot: i,
				line,
				drawTime: -Infinity,
				clearTime: Infinity,
				y: 0,
				height: 0,
			})
		}
		return events
	}

	const initialDrawTime = firstTimedLine.start - P

	// Step 1: initial fill — draw min(effectiveSlots, N) lines.
	const initialCount = Math.min(effectiveSlots, N)
	for (let i = 0; i < initialCount; i++) {
		const line = padded[i]
		if (line) {
			events.push({
				slot: i,
				line,
				drawTime: initialDrawTime,
				clearTime: -1, // resolved below
				y: 0,
				height: 0,
			})
		}
	}

	// If all lines fit in the available slots, skip batch cycling.
	if (N > effectiveSlots) {
		// Step 2-3 loop: advance batches.
		//
		// The preview evaluates this loop at time T and breaks early when
		// conditions aren't met. For the event list we need to walk the
		// *entire* timeline, so every branch that did `break` in the preview
		// instead just resolves to the deterministic event times.
		let Y = 0 // 0-based next slot to draw into
		let batchStart = 0 // index of the oldest uncleared batch's first line
		let nextDraw = effectiveSlots // index of the next line to draw (after initial fill)

		while (nextDraw < N) {
			const remaining = N - nextDraw
			const effectiveB = Math.min(B, remaining)

			// Compute outgoing batch end time
			let outgoingEndTime = -Infinity
			for (let i = batchStart; i < batchStart + effectiveB && i < N; i++) {
				const l = padded[i]
				if (l !== null) outgoingEndTime = Math.max(outgoingEndTime, l.end)
			}

			// Compute next batch trigger line (first non-null line in incoming batch)
			let nextBatchTriggerLine: DisplayLine | null = null
			for (let i = nextDraw; i < nextDraw + effectiveB && i < N; i++) {
				if (padded[i] !== null) {
					nextBatchTriggerLine = padded[i]
					break
				}
			}

			if (!nextBatchTriggerLine || nextBatchTriggerLine.start === -1) {
				// No timed incoming lines — can't trigger batch transition.
				// Mirror preview: when nextBatchTriggerLine is null, nextBatchReady
				// requires outgoingCleared; the outgoing gets Q-based clearTime,
				// and pointers advance.
				// Set clearTime on outgoing events.
				if (outgoingEndTime !== -Infinity) {
					const clearTime = outgoingEndTime + Q
					for (let i = 0; i < effectiveB; i++) {
						const slotIdx = (Y + i) % effectiveSlots
						setClearTimeOnSlot(events, slotIdx, clearTime)
					}
				}
				Y = (Y + effectiveB) % effectiveSlots
				batchStart += effectiveB
				nextDraw += effectiveB
				continue
			}

			const incomingDrawTimeBase = nextBatchTriggerLine.start - P

			// Determine which path the preview would take:
			//
			// Path A — outgoingCleared (natural expiry, T >= all outgoing l.end + Q):
			//   The outgoing batch's postdraw period has elapsed naturally.
			//   clearTime = outgoingEndTime + Q, clamped by force-clear window.
			//   Then step 3 draws at incomingDrawTimeBase.
			//
			// Path B — force-clear (outgoing done playing but Q not elapsed,
			//   overlaps with incoming predraw):
			//   The outgoing needs to be force-faded before the incoming can draw.
			//   drawTime pushed to max(incomingDrawTimeBase, outgoingEndTime + F).
			//   clearTime = drawTime - F.
			//
			// The preview decides between paths at runtime based on T. For the
			// event list we determine the path from the timing structure:
			// if the outgoing batch's natural expiry (outgoingEndTime + Q) happens
			// before the incoming batch's predraw trigger (incomingDrawTimeBase),
			// it's natural clear. Otherwise, check if force-clear is needed.

			const naturalClearTime = outgoingEndTime + Q

			// Will the outgoing batch have expired naturally before the incoming
			// batch's draw trigger fires? (T >= naturalEnd + Q before T >= triggerStart - P)
			// Note: "expired" means T >= l.end + Q for ALL outgoing lines.
			// Since outgoingEndTime = max of all l.end, this simplifies to
			// T >= outgoingEndTime + Q, i.e. naturalClearTime <= incomingDrawTimeBase.
			const naturallyClears =
				outgoingEndTime === -Infinity || naturalClearTime <= incomingDrawTimeBase

			if (naturallyClears) {
				// Path A: natural clear.
				let clearTime = naturalClearTime
				if (F > 0 && outgoingEndTime !== -Infinity) {
					// Clamp so fade completes before incoming draw.
					clearTime = Math.min(clearTime, incomingDrawTimeBase - F)
				}

				// Set clearTime on outgoing events
				if (outgoingEndTime !== -Infinity) {
					for (let i = 0; i < effectiveB; i++) {
						const slotIdx = (Y + i) % effectiveSlots
						setClearTimeOnSlot(events, slotIdx, clearTime)
					}
				}

				// Draw incoming batch at the natural time.
				const drawTime = incomingDrawTimeBase
				for (let i = 0; i < effectiveB; i++) {
					const slotIdx = (Y + i) % effectiveSlots
					const incomingLine = padded[nextDraw + i]
					if (incomingLine) {
						events.push({
							slot: slotIdx,
							line: incomingLine,
							drawTime,
							clearTime: -1,
							y: 0,
							height: 0,
						})
					}
				}
			} else {
				// Path B: outgoing hasn't expired naturally by the time
				// the incoming batch wants to draw.
				//
				// The preview checks outgoingDonePlaying (T >= l.end for all
				// outgoing lines). For event computation, "done playing"
				// happens at T = outgoingEndTime. Since the incoming trigger
				// fires at T = incomingDrawTimeBase, the outgoing is done
				// playing if outgoingEndTime <= incomingDrawTimeBase.
				const donePlaying = outgoingEndTime === -Infinity || outgoingEndTime <= incomingDrawTimeBase

				if (!donePlaying) {
					// Outgoing lines are still active when incoming wants to draw.
					// The preview breaks here — incoming batch doesn't draw yet.
					// But since we're computing the full timeline, the incoming
					// batch will draw once the outgoing lines finish.
					// drawTime is pushed to after outgoing ends + fade.
					const drawTime = outgoingEndTime + F
					const forceClearTime = drawTime - F // = outgoingEndTime

					for (let i = 0; i < effectiveB; i++) {
						const slotIdx = (Y + i) % effectiveSlots
						setClearTimeOnSlot(events, slotIdx, forceClearTime)
					}

					for (let i = 0; i < effectiveB; i++) {
						const slotIdx = (Y + i) % effectiveSlots
						const incomingLine = padded[nextDraw + i]
						if (incomingLine) {
							events.push({
								slot: slotIdx,
								line: incomingLine,
								drawTime,
								clearTime: -1,
								y: 0,
								height: 0,
							})
						}
					}
				} else {
					// Outgoing is done playing but Q hasn't elapsed.
					// Force-clear: start fade at forceClearTime so it completes
					// by drawTime. drawTime must be ≥ outgoingEndTime + F.
					let drawTime = Math.max(incomingDrawTimeBase, outgoingEndTime + F)
					const forceClearTime = drawTime - F

					for (let i = 0; i < effectiveB; i++) {
						const slotIdx = (Y + i) % effectiveSlots
						setClearTimeOnSlot(events, slotIdx, forceClearTime)
					}

					for (let i = 0; i < effectiveB; i++) {
						const slotIdx = (Y + i) % effectiveSlots
						const incomingLine = padded[nextDraw + i]
						if (incomingLine) {
							events.push({
								slot: slotIdx,
								line: incomingLine,
								drawTime,
								clearTime: -1,
								y: 0,
								height: 0,
							})
						}
					}
				}
			}

			// Advance pointers
			Y = (Y + effectiveB) % effectiveSlots
			batchStart += effectiveB
			nextDraw += effectiveB
		}

		// After all batches drawn, handle trailing batch clearing.
		// (Same as preview's post-loop: clear remaining non-final batches.)
		if (nextDraw >= N) {
			const totalBatches = Math.ceil((N - effectiveSlots) / B)
			const lastBatchStart = effectiveSlots + (totalBatches - 1) * B

			while (batchStart < lastBatchStart && batchStart < N) {
				const batchEnd = Math.min(batchStart + B, N)
				const effectiveB = batchEnd - batchStart

				let batchEndTime = -Infinity
				for (let i = batchStart; i < batchEnd; i++) {
					const l = padded[i]
					if (l !== null && l.end !== -1) batchEndTime = Math.max(batchEndTime, l.end)
				}

				// Clear with natural postdraw time (no force-clear clamping
				// in this phase — matches the preview).
				const clearTime = batchEndTime + Q
				for (let i = 0; i < effectiveB; i++) {
					const slotIdx = (Y + i) % effectiveSlots
					setClearTimeOnSlot(events, slotIdx, clearTime)
				}

				Y = (Y + effectiveB) % effectiveSlots
				batchStart += effectiveB
			}
		}
	}

	// Set clearTime for any remaining unclosed events (last batch).
	// Find the latest end time of all lines in the segment.
	let segmentEndTime = -Infinity
	for (const l of padded) {
		if (l !== null && l.end !== -1) segmentEndTime = Math.max(segmentEndTime, l.end)
	}
	const finalClearTime = segmentEndTime === -Infinity ? Infinity : segmentEndTime + Q

	for (const ev of events) {
		if (ev.clearTime === -1) {
			ev.clearTime = finalClearTime
		}
	}

	return events
}

/**
 * Set the clearTime on the most recent unclosed event for a given slot.
 * (Finds the last event with this slot index that has clearTime === -1.)
 */
function setClearTimeOnSlot(events: SlotEvent[], slot: number, clearTime: number): void {
	for (let e = events.length - 1; e >= 0; e--) {
		if (events[e].slot === slot && events[e].clearTime === -1) {
			events[e].clearTime = clearTime
			return
		}
	}
}

// ---------------------------------------------------------------------------
// querySegmentSlots
// ---------------------------------------------------------------------------

/**
 * Evaluate the slot state at time T from a precomputed event list.
 *
 * For each slot, the most recent event whose drawTime ≤ T and whose
 * fade-out has not fully completed (clearTime + F > T) is "visible".
 *
 * @param events  Slot events from computeSegmentEvents.
 * @param M       Number of slots (effectiveSlots).
 * @param T       Current time.
 * @param F       Fade duration.
 * @returns       Array of length M, each element is the visible slot state
 *                or null if the slot is empty.
 */
export function querySegmentSlots(
	events: SlotEvent[],
	M: number,
	T: number,
	F: number,
): (SlotSnapshot | null)[] {
	const slots: (SlotSnapshot | null)[] = new Array(M).fill(null)

	for (const ev of events) {
		if (ev.line === null) continue
		if (ev.drawTime > T) continue // not yet drawn
		if (ev.clearTime !== -1 && T >= ev.clearTime + F) continue // fully faded out

		// This event is visible at time T — check if it's more recent than
		// what's currently in the slot.
		const existing = slots[ev.slot]
		if (existing === null || ev.drawTime > existing.drawTime) {
			slots[ev.slot] = {
				line: ev.line,
				drawTime: ev.drawTime,
				clearTime: ev.clearTime,
				y: ev.y,
				height: ev.height,
			}
		}
	}

	return slots
}

// ---------------------------------------------------------------------------
// assignSlotPositions
// ---------------------------------------------------------------------------

export type VerticalPosition = 'top' | 'middle' | 'bottom'

export interface SlotLayoutParams {
	/** Returns the rendered height (px) of a DisplayLine, including any sublines. */
	getLineHeight: (line: DisplayLine) => number
	/** Vertical gap (px) inserted between adjacent slots. */
	lineSpacing: number
	/** Canvas / preview area height in px. */
	canvasHeight: number
	/** Padding (px) reserved between the slot block and the canvas edge. */
	padding: number
	/** Where to anchor the slot block within the canvas. */
	verticalPosition: VerticalPosition
}

/**
 * Walk a precomputed event list and stamp each event with a deterministic
 * y-position and reserved height.
 *
 * For each physical slot index used in the segment, we reserve `max(height
 * over all events on that slot)` so a slot occupied by successive lines of
 * different heights keeps a stable y. The block of all used slots is then
 * anchored according to `verticalPosition`. Result: y is a pure function of
 * the segment + style + canvas dims — scrubbing and verticalPosition changes
 * recompute correctly without any live cache.
 *
 * Mutates `events` in place.
 */
export function assignSlotPositions(events: SlotEvent[], params: SlotLayoutParams): void {
	if (events.length === 0) return

	const slotHeights = new Map<number, number>()
	for (const ev of events) {
		if (!ev.line) continue
		const h = params.getLineHeight(ev.line)
		const prev = slotHeights.get(ev.slot) ?? 0
		if (h > prev) slotHeights.set(ev.slot, h)
	}

	const slotIndices = [...slotHeights.keys()].sort((a, b) => a - b)
	const slotRelY = new Map<number, number>()
	let cursor = 0
	for (const idx of slotIndices) {
		slotRelY.set(idx, cursor)
		cursor += (slotHeights.get(idx) ?? 0) + params.lineSpacing
	}
	const totalHeight = Math.max(0, cursor - params.lineSpacing)

	let startY: number
	if (params.verticalPosition === 'top') {
		startY = params.padding
	} else if (params.verticalPosition === 'middle') {
		startY = (params.canvasHeight - totalHeight) / 2
	} else {
		startY = params.canvasHeight - totalHeight - params.padding
	}

	for (const ev of events) {
		ev.height = slotHeights.get(ev.slot) ?? 0
		ev.y = startY + (slotRelY.get(ev.slot) ?? 0)
	}
}
