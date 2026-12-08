<script lang="ts">
	import type { LineTiming } from '$lib/kary/kary'
	import {
		appSettings,
		editorState,
		markDirty,
		parsedLyrics,
		resetInterludeEdge,
		setInterludeEdge,
	} from '../state.svelte'
	import { prepareInterludes, resolveInterludeWindow } from '$lib/kary/lyrics/layout'
	import { startDrag } from './drag'

	const palette = $derived(
		appSettings.parodyMode && editorState.project?.activeLyrics === 'parody'
			? {
					glow: '236, 72, 153',
					lineBorder: 'border-pink-500/50',
					lineWeakBg: 'bg-pink-600/20',
					lineStrongBg: 'bg-pink-600/40',
					handle: 'bg-pink-400/30',
					handleHover: 'hover:bg-pink-400/60',
					label: 'text-pink-200/80',
				}
			: {
					glow: '56, 189, 248',
					lineBorder: 'border-sky-500/50',
					lineWeakBg: 'bg-sky-600/20',
					lineStrongBg: 'bg-sky-600/40',
					handle: 'bg-sky-400/30',
					handleHover: 'hover:bg-sky-400/60',
					label: 'text-sky-200/80',
				},
	)

	let {
		pixelsPerSecond,
		timelineWidth,
	}: {
		pixelsPerSecond: number
		timelineWidth: number
	} = $props()

	let dragging = $state(false)

	// -----------------------------------------------------------------------
	// Resolve line boxes from timing data
	// -----------------------------------------------------------------------

	interface LineBox {
		timing: LineTiming
		text: string
		start: number
		end: number
		x: number
		width: number
	}

	let lineBoxes = $derived.by((): LineBox[] => {
		const project = editorState.project
		if (!project) return []

		// Build text lookup from parsed lyrics
		const doc = parsedLyrics()
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const lineTexts = new Map<number, string>()
		if (doc) {
			let lyricIndex = 0
			for (const node of doc.nodes) {
				if (node.type === 'lyric') {
					lyricIndex++
					lineTexts.set(lyricIndex, node.text)
				}
			}
		}

		// Sort timings by start time
		const sorted = [...project.timing].sort((a, b) => a.start - b.start)

		return sorted.map((timing, i) => {
			// Resolve end time (same logic as layout.ts)
			let end: number
			if (timing.duration != null) {
				end = timing.start + timing.duration
			} else {
				// Find next timing's start
				const next = sorted[i + 1]
				if (next) {
					end = next.start
				} else {
					end = editorState.duration || timing.start + 2
				}
			}

			return {
				timing,
				text: lineTexts.get(timing.lineIndex) ?? `Line ${timing.lineIndex}`,
				start: timing.start,
				end,
				x: timing.start * pixelsPerSecond,
				width: Math.max((end - timing.start) * pixelsPerSecond, 2),
			}
		})
	})

	// -----------------------------------------------------------------------
	// Overlay params for predraw/postdraw/fade
	// -----------------------------------------------------------------------

	let P = $derived(editorState.project?.overlay.predraw ?? 0)
	let Q = $derived(editorState.project?.overlay.postdraw ?? 0)
	let F = $derived(editorState.project?.style.fadeDuration ?? 0)

	// -----------------------------------------------------------------------
	// Interlude boxes (auto gap window + manual override)
	// -----------------------------------------------------------------------

	interface InterludeBox {
		ordinal: number
		count: number
		start: number
		end: number
		x: number
		width: number
		startOverridden: boolean
		endOverridden: boolean
		invalid: boolean
	}

	let interludeBoxes = $derived.by((): InterludeBox[] => {
		const project = editorState.project
		const doc = parsedLyrics()
		if (!project || !doc) return []
		const placements = prepareInterludes(doc.nodes, project.timing, editorState.duration, P, Q, F)
		return placements.map((p) => {
			const override = project.interludes.find((o) => o.index === p.ordinal)
			const { start, end } = resolveInterludeWindow(p, override)
			return {
				ordinal: p.ordinal,
				count: p.count,
				start,
				end,
				x: start * pixelsPerSecond,
				width: Math.max((end - start) * pixelsPerSecond, 2),
				startOverridden: override?.start != null,
				endOverridden: override?.end != null,
				invalid: end - start <= 0,
			}
		})
	})

	// Native dblclick never fires on these handles because startDrag()
	// preventDefaults the mousedown. Detect the double-click manually.
	let lastEdgeClick: { ordinal: number; edge: 'start' | 'end'; time: number } | null = null
	const DBLCLICK_MS = 300

	function isDoubleEdgeClick(ordinal: number, edge: 'start' | 'end'): boolean {
		const now = Date.now()
		if (
			lastEdgeClick &&
			lastEdgeClick.ordinal === ordinal &&
			lastEdgeClick.edge === edge &&
			now - lastEdgeClick.time < DBLCLICK_MS
		) {
			lastEdgeClick = null
			return true
		}
		lastEdgeClick = { ordinal, edge, time: now }
		return false
	}

	function handleInterludeResizeLeft(e: MouseEvent, box: InterludeBox) {
		e.stopPropagation()
		if (isDoubleEdgeClick(box.ordinal, 'start')) {
			resetInterludeEdge(box.ordinal, 'start')
			return
		}
		const origStart = box.start
		const maxStart = box.end - 0.01
		dragging = true
		startDrag(e, {
			onMove(_e, deltaX) {
				const deltaSec = deltaX / pixelsPerSecond
				const newStart = Math.min(Math.max(0, origStart + deltaSec), maxStart)
				setInterludeEdge(box.ordinal, 'start', newStart)
			},
			onEnd() {
				dragging = false
				markDirty()
			},
		})
	}

	function handleInterludeResizeRight(e: MouseEvent, box: InterludeBox) {
		e.stopPropagation()
		if (isDoubleEdgeClick(box.ordinal, 'end')) {
			resetInterludeEdge(box.ordinal, 'end')
			return
		}
		const origEnd = box.end
		const minEnd = box.start + 0.01
		const maxEnd = editorState.duration || origEnd
		dragging = true
		startDrag(e, {
			onMove(_e, deltaX) {
				const deltaSec = deltaX / pixelsPerSecond
				const newEnd = Math.min(Math.max(minEnd, origEnd + deltaSec), maxEnd)
				setInterludeEdge(box.ordinal, 'end', newEnd)
			},
			onEnd() {
				dragging = false
				markDirty()
			},
		})
	}

	// -----------------------------------------------------------------------
	// Line box drag interactions
	// -----------------------------------------------------------------------

	function handleLineMove(e: MouseEvent, timing: LineTiming) {
		e.stopPropagation()
		const origStart = timing.start
		const lineDuration = getLineDuration(timing)
		dragging = true

		// Space/ripple tool: the dragged line and everything that starts after
		// it slide together — dragging right opens a gap, left closes it.
		const ripple = appSettings.rippleMode
		const project = editorState.project
		const followers = ripple
			? (project?.timing.filter((t) => t !== timing && t.start >= origStart - 0.001) ?? [])
			: []
		const origFollowerStarts = followers.map((t) => t.start)

		startDrag(e, {
			onMove(_e, deltaX) {
				const deltaSec = deltaX / pixelsPerSecond
				let newStart = Math.max(0, origStart + deltaSec)

				if (ripple) {
					const shift = newStart - origStart
					timing.start = newStart
					for (let i = 0; i < followers.length; i++) {
						followers[i].start = Math.max(0, origFollowerStarts[i] + shift)
					}
					return
				}

				// Prevent overlapping with adjacent lines
				const prevLine = getPrevLine(timing)
				const nextLine = getNextLine(timing)
				if (prevLine) newStart = Math.max(newStart, getLineEnd(prevLine))
				if (nextLine) newStart = Math.min(newStart, nextLine.start - lineDuration)

				timing.start = Math.max(0, newStart)
			},
			onEnd() {
				dragging = false
				markDirty()
			},
		})
	}

	function handleLineResizeLeft(e: MouseEvent, timing: LineTiming) {
		e.stopPropagation()
		const origStart = timing.start
		const origEnd = getLineEnd(timing)
		const origWordOffsets = timing.wordTimings.map((wt) => wt.offset)
		dragging = true

		startDrag(e, {
			onMove(_e, deltaX) {
				const deltaSec = deltaX / pixelsPerSecond
				let newStart = Math.max(0, Math.min(origStart + deltaSec, origEnd - 0.01))

				// Prevent overlapping with previous line
				const prevLine = getPrevLine(timing)
				if (prevLine) newStart = Math.max(newStart, getLineEnd(prevLine))

				timing.start = newStart
				timing.duration = origEnd - newStart

				// Adjust word offsets to maintain absolute positions
				const startDiff = origStart - newStart
				for (let i = 0; i < timing.wordTimings.length; i++) {
					timing.wordTimings[i].offset = origWordOffsets[i] + startDiff
				}
			},
			onEnd() {
				dragging = false
				markDirty()
			},
		})
	}

	function handleLineResizeRight(e: MouseEvent, timing: LineTiming) {
		e.stopPropagation()
		const origEnd = getLineEnd(timing)
		dragging = true

		startDrag(e, {
			onMove(_e, deltaX) {
				const deltaSec = deltaX / pixelsPerSecond
				let newEnd = Math.max(timing.start + 0.01, origEnd + deltaSec)

				// Prevent overlapping with next line
				const nextLine = getNextLine(timing)
				if (nextLine) newEnd = Math.min(newEnd, nextLine.start)

				timing.duration = newEnd - timing.start
			},
			onEnd() {
				dragging = false
				markDirty()
			},
		})
	}

	// -----------------------------------------------------------------------
	// Word box drag interactions
	// -----------------------------------------------------------------------

	function handleWordMove(e: MouseEvent, timing: LineTiming, wordIdx: number) {
		e.stopPropagation()
		const wt = timing.wordTimings[wordIdx]
		const origStart = timing.start
		const origLineDuration = timing.duration
		const origOffsets = timing.wordTimings.map((w) => w.offset)
		const origDurations = timing.wordTimings.map((w) => w.duration)
		const wordDur = getWordDuration(timing, wordIdx)
		const lineDuration = getLineDuration(timing)
		const isFirst = wordIdx === 0
		const prevLine = getPrevLine(timing)
		const minLineStart = prevLine ? getLineEnd(prevLine) : 0
		dragging = true

		startDrag(e, {
			onMove(_e, deltaX) {
				// Reset to original snapshot (prior frame's hug may have mutated)
				timing.start = origStart
				timing.duration = origLineDuration
				for (let i = 0; i < timing.wordTimings.length; i++) {
					timing.wordTimings[i].offset = origOffsets[i]
					timing.wordTimings[i].duration = origDurations[i]
				}

				const deltaSec = deltaX / pixelsPerSecond
				let newOffset = origOffsets[wordIdx] + deltaSec

				// First word may go negative — hug then shifts line.start to compensate.
				// Clamp so line.start cannot cross prev line end (or 0).
				const minOffsetClamp = isFirst ? minLineStart - origStart : 0
				newOffset = Math.max(minOffsetClamp, Math.min(newOffset, lineDuration - wordDur))

				// Auto-shorten previous word if we move into its window
				const prevWord = timing.wordTimings[wordIdx - 1]
				if (prevWord) {
					const prevEnd = prevWord.offset + getWordDuration(timing, wordIdx - 1)
					if (newOffset < prevEnd) {
						prevWord.duration = Math.max(0.01, newOffset - prevWord.offset)
					}
				}

				// Prevent overlapping with next word
				const nextWord = timing.wordTimings[wordIdx + 1]
				if (nextWord) {
					newOffset = Math.min(newOffset, nextWord.offset - wordDur)
				}

				wt.offset = newOffset
				hugLineToWords(timing)
			},
			onEnd() {
				dragging = false
				hugLineToWords(timing)
				markDirty()
			},
		})
	}

	function handleWordResizeLeft(e: MouseEvent, timing: LineTiming, wordIdx: number) {
		e.stopPropagation()
		const wt = timing.wordTimings[wordIdx]
		const origStart = timing.start
		const origLineDuration = timing.duration
		const origOffsets = timing.wordTimings.map((w) => w.offset)
		const origDurations = timing.wordTimings.map((w) => w.duration)
		const origOffset = origOffsets[wordIdx]
		const origWordEnd = origOffset + getWordDuration(timing, wordIdx)
		const isFirst = wordIdx === 0
		const prevLine = getPrevLine(timing)
		const minLineStart = prevLine ? getLineEnd(prevLine) : 0
		dragging = true

		startDrag(e, {
			onMove(_e, deltaX) {
				// Reset to original snapshot
				timing.start = origStart
				timing.duration = origLineDuration
				for (let i = 0; i < timing.wordTimings.length; i++) {
					timing.wordTimings[i].offset = origOffsets[i]
					timing.wordTimings[i].duration = origDurations[i]
				}

				const deltaSec = deltaX / pixelsPerSecond
				let newOffset = origOffset + deltaSec

				// Prevent overlapping with previous word
				const prevWord = timing.wordTimings[wordIdx - 1]
				if (prevWord) {
					const prevEnd = origOffsets[wordIdx - 1] + getWordDuration(timing, wordIdx - 1)
					newOffset = Math.max(newOffset, prevEnd)
				}

				// First word may go negative — hug shifts line.start to compensate.
				const minOffsetClamp = isFirst ? minLineStart - origStart : 0
				newOffset = Math.max(minOffsetClamp, newOffset)

				const newDuration = origWordEnd - newOffset
				if (newDuration < 0.01) return
				wt.offset = newOffset
				wt.duration = newDuration
				hugLineToWords(timing)
			},
			onEnd() {
				dragging = false
				hugLineToWords(timing)
				markDirty()
			},
		})
	}

	function handleWordResizeRight(e: MouseEvent, timing: LineTiming, wordIdx: number) {
		e.stopPropagation()
		const wt = timing.wordTimings[wordIdx]
		const origDuration = getWordDuration(timing, wordIdx)
		dragging = true

		startDrag(e, {
			onMove(_e, deltaX) {
				const deltaSec = deltaX / pixelsPerSecond
				let newDuration = Math.max(0.01, origDuration + deltaSec)

				// Clamp to next word start
				const nextWord = timing.wordTimings[wordIdx + 1]
				if (nextWord) {
					const maxEnd = nextWord.offset
					if (wt.offset + newDuration > maxEnd) {
						newDuration = maxEnd - wt.offset
					}
				}

				wt.duration = Math.max(0.01, newDuration)
				hugLineToWords(timing)
			},
			onEnd() {
				dragging = false
				hugLineToWords(timing)
				markDirty()
			},
		})
	}

	// -----------------------------------------------------------------------
	// Helpers
	// -----------------------------------------------------------------------

	function getLineEnd(timing: LineTiming): number {
		if (timing.duration != null) return timing.start + timing.duration

		const project = editorState.project
		if (!project) return timing.start + 2

		const sorted = [...project.timing].sort((a, b) => a.start - b.start)
		const idx = sorted.findIndex((t) => t.lineIndex === timing.lineIndex)
		const next = sorted[idx + 1]
		return next ? next.start : editorState.duration || timing.start + 2
	}

	function getLineDuration(timing: LineTiming): number {
		return getLineEnd(timing) - timing.start
	}

	function getSortedTimings(): LineTiming[] {
		const project = editorState.project
		if (!project) return []
		return [...project.timing].sort((a, b) => a.start - b.start)
	}

	function getPrevLine(timing: LineTiming): LineTiming | undefined {
		const sorted = getSortedTimings()
		const idx = sorted.findIndex((t) => t.lineIndex === timing.lineIndex)
		return idx > 0 ? sorted[idx - 1] : undefined
	}

	function getNextLine(timing: LineTiming): LineTiming | undefined {
		const sorted = getSortedTimings()
		const idx = sorted.findIndex((t) => t.lineIndex === timing.lineIndex)
		return idx >= 0 && idx < sorted.length - 1 ? sorted[idx + 1] : undefined
	}

	function getWordDuration(timing: LineTiming, wordIdx: number): number {
		const wt = timing.wordTimings[wordIdx]
		if (wt.duration != null) return wt.duration

		// Extend to next word's offset or line duration
		const next = timing.wordTimings[wordIdx + 1]
		if (next) return next.offset - wt.offset
		return getLineDuration(timing) - wt.offset
	}

	function getWordWidth(timing: LineTiming, wordIdx: number): number {
		return getWordDuration(timing, wordIdx) * pixelsPerSecond
	}

	/**
	 * Auto-hug line start/duration to tightly wrap its word timings.
	 * Adjusts word offsets so the first word starts at offset 0.
	 */
	function hugLineToWords(timing: LineTiming): void {
		if (timing.wordTimings.length === 0) return

		const minOffset = Math.min(...timing.wordTimings.map((wt) => wt.offset))
		const maxEnd = Math.max(
			...timing.wordTimings.map((wt, i) => wt.offset + getWordDuration(timing, i)),
		)

		// Shift line start and adjust word offsets
		timing.start = timing.start + minOffset
		for (const wt of timing.wordTimings) {
			wt.offset -= minOffset
		}
		timing.duration = maxEnd - minOffset
	}

	// Build word text lookup
	let wordTexts = $derived.by(() => {
		const doc = parsedLyrics()
		if (!doc) return new Map<number, string[]>()
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const result = new Map<number, string[]>()
		let lyricIndex = 0
		for (const node of doc.nodes) {
			if (node.type === 'lyric') {
				lyricIndex++
				result.set(lyricIndex, node.text.split(/\s+/).filter(Boolean))
			}
		}
		return result
	})
</script>

{#if dragging}
	<div class="fixed inset-0 z-9999 cursor-grabbing"></div>
{/if}

<div class="relative h-16 border-b border-zinc-800" style="width: {timelineWidth}px;">
	{#each lineBoxes as box (box.timing.lineIndex)}
		{@const predrawX = (box.start - P) * pixelsPerSecond}
		{@const predrawWidth = P * pixelsPerSecond}
		{@const postdrawWidth = Q * pixelsPerSecond}
		{@const fadeOutWidth = F * pixelsPerSecond}

		<!-- Predraw region -->
		{#if P > 0}
			<div
				class="pointer-events-none absolute top-1 h-14 rounded-l-sm"
				style="
					left: {Math.max(0, predrawX)}px;
					width: {predrawWidth - Math.max(0, -predrawX)}px;
					background: linear-gradient(to right,
						rgba({palette.glow}, 0),
						rgba({palette.glow}, 0.15) {F > 0 && P > 0 ? `${Math.min((F / P) * 100, 100)}%` : '0%'},
						rgba({palette.glow}, 0.15));
				"
			></div>
		{/if}

		<!-- Postdraw region -->
		{#if Q > 0}
			<div
				class="pointer-events-none absolute top-1 h-14"
				style="
					left: {box.x + box.width}px;
					width: {postdrawWidth}px;
					background: linear-gradient(to right,
						rgba({palette.glow}, 0.15),
						rgba({palette.glow}, 0.15) {Q > 0 && F > 0 ? `${Math.max(0, ((Q - F) / Q) * 100)}%` : '100%'},
						rgba({palette.glow}, 0));
				"
			></div>
		{/if}

		<!-- Fade-out tail (extends beyond postdraw) -->
		{#if F > 0}
			<div
				class="pointer-events-none absolute top-1 h-14 rounded-r-sm"
				style="
					left: {(box.end + Q) * pixelsPerSecond}px;
					width: {fadeOutWidth}px;
					background: linear-gradient(to right, rgba({palette.glow}, 0.1), rgba({palette.glow}, 0));
				"
			></div>
		{/if}

		<!-- Line box -->
		{@const hasWords = box.timing.wordTimings.length > 0}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="group absolute top-1 flex h-14 items-stretch rounded-sm border {palette.lineBorder} {hasWords
				? palette.lineWeakBg
				: palette.lineStrongBg}"
			style="left: {box.x}px; width: {box.width}px;"
			data-interactive
		>
			{#if !hasWords}
				<!-- Left resize handle -->
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="w-1.5 shrink-0 cursor-ew-resize rounded-l-sm {palette.handle} opacity-0 transition-opacity group-hover:opacity-100 {palette.handleHover}"
					onmousedown={(e) => handleLineResizeLeft(e, box.timing)}
				></div>
			{/if}

			<!-- Body: draggable (only without word timings), shows text + word boxes -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="relative min-w-0 flex-1 overflow-hidden {hasWords
					? ''
					: 'cursor-grab active:cursor-grabbing'}"
				onmousedown={hasWords ? undefined : (e) => handleLineMove(e, box.timing)}
			>
				<!-- Line text label -->
				<div class="pointer-events-none truncate px-1 text-[10px] leading-4 {palette.label}">
					{box.text}
				</div>

				<!-- Word timing boxes -->
				{#if box.timing.wordTimings.length > 0}
					{@const words = wordTexts.get(box.timing.lineIndex) ?? []}
					<div class="pointer-events-auto absolute right-0 bottom-0.5 left-0 h-7">
						{#each box.timing.wordTimings as wt, wi (wi)}
							{@const wordX = wt.offset * pixelsPerSecond}
							{@const wordW = getWordWidth(box.timing, wi)}
							<!-- svelte-ignore a11y_no_static_element_interactions -->
							<div
								class="group/word absolute flex h-7 items-stretch rounded-sm border border-amber-400/50 bg-amber-500/30"
								style="left: {wordX}px; width: {Math.max(wordW, 2)}px;"
								data-interactive
							>
								<!-- Left resize handle -->
								<!-- svelte-ignore a11y_no_static_element_interactions -->
								<div
									class="w-1 shrink-0 cursor-ew-resize rounded-l-sm bg-amber-400/30 opacity-0 transition-opacity group-hover/word:opacity-100 hover:bg-amber-400/60"
									onmousedown={(e) => handleWordResizeLeft(e, box.timing, wi)}
								></div>

								<!-- Body -->
								<!-- svelte-ignore a11y_no_static_element_interactions -->
								<div
									class="min-w-0 flex-1 cursor-grab overflow-hidden active:cursor-grabbing"
									onmousedown={(e) => handleWordMove(e, box.timing, wi)}
								>
									<span
										class="pointer-events-none block truncate px-0.5 text-[9px] leading-7 text-amber-200/70"
									>
										{words[wi] ?? ''}
									</span>
								</div>

								<!-- Right resize handle -->
								<!-- svelte-ignore a11y_no_static_element_interactions -->
								<div
									class="w-1 shrink-0 cursor-ew-resize rounded-r-sm bg-amber-400/30 opacity-0 transition-opacity group-hover/word:opacity-100 hover:bg-amber-400/60"
									onmousedown={(e) => handleWordResizeRight(e, box.timing, wi)}
								></div>
							</div>
						{/each}
					</div>
				{/if}
			</div>

			{#if !hasWords}
				<!-- Right resize handle -->
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="w-1.5 shrink-0 cursor-ew-resize rounded-r-sm {palette.handle} opacity-0 transition-opacity group-hover:opacity-100 {palette.handleHover}"
					onmousedown={(e) => handleLineResizeRight(e, box.timing)}
				></div>
			{/if}
		</div>
	{/each}

	<!-- Interlude boxes -->
	{#each interludeBoxes as box (box.ordinal)}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="group/il absolute top-1 flex h-14 items-stretch rounded-sm border {box.invalid
				? 'border-red-500/70 bg-red-600/20'
				: 'border-fuchsia-500/60 bg-fuchsia-600/25'}"
			style="left: {box.x}px; width: {box.width}px;"
			data-interactive
			title={box.invalid
				? 'Interlude has no gap to show in — set an end time on the preceding line or widen the gap.'
				: 'Interlude — drag handles to override timing, double-click a handle to reset to auto.'}
		>
			<!-- Left (start) handle: double-click resets to auto -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="w-1.5 shrink-0 cursor-ew-resize rounded-l-sm transition-opacity hover:bg-fuchsia-300/70 {box.startOverridden
					? 'bg-fuchsia-300/70'
					: 'bg-fuchsia-400/30 opacity-0 group-hover/il:opacity-100'}"
				title={box.startOverridden
					? 'Start pinned — double-click to reset to auto'
					: 'Drag to pin start'}
				onmousedown={(e) => handleInterludeResizeLeft(e, box)}
			></div>

			<!-- Body -->
			<div class="pointer-events-none min-w-0 flex-1 overflow-hidden">
				<div class="truncate px-1 text-[10px] leading-4 text-fuchsia-200/80">
					Interlude {box.ordinal + 1} · {box.count} dots
				</div>
			</div>

			<!-- Right (end) handle: double-click resets to auto -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="w-1.5 shrink-0 cursor-ew-resize rounded-r-sm transition-opacity hover:bg-fuchsia-300/70 {box.endOverridden
					? 'bg-fuchsia-300/70'
					: 'bg-fuchsia-400/30 opacity-0 group-hover/il:opacity-100'}"
				title={box.endOverridden ? 'End pinned — double-click to reset to auto' : 'Drag to pin end'}
				onmousedown={(e) => handleInterludeResizeRight(e, box)}
			></div>
		</div>
	{/each}
</div>
