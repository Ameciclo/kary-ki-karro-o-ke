<script lang="ts">
	import { resolveCountdown } from '$lib/kary/countdown'
	import type { Countdown } from '$lib/kary/kary'
	import { countdownEditor, markDirty } from '../state.svelte'
	import { startDrag } from './drag'
	import { LANE_GAP, LANE_HEIGHT } from './lanes'

	let {
		pixelsPerSecond,
		lane,
		countdown = $bindable(),
		onDragStart,
		onDragEnd,
	}: {
		pixelsPerSecond: number
		lane: number
		countdown: Countdown
		onDragStart: () => void
		onDragEnd: () => void
	} = $props()

	let boxLeft = $derived(countdown.start * pixelsPerSecond)
	let boxWidth = $derived(Math.max(0, countdown.end - countdown.start) * pixelsPerSecond)
	let boxTop = $derived(lane * LANE_HEIGHT + LANE_GAP)

	let ticks = $derived(resolveCountdown(countdown))

	const MIN_WINDOW = 0.05

	function handleBodyMove(e: MouseEvent) {
		e.stopPropagation()
		const origStart = countdown.start
		const origEnd = countdown.end
		onDragStart()
		let moved = false

		startDrag(e, {
			onMove(_e, deltaX) {
				if (Math.abs(deltaX) > 2) moved = true
				let deltaSec = deltaX / pixelsPerSecond
				if (origStart + deltaSec < 0) deltaSec = -origStart
				countdown.start = origStart + deltaSec
				countdown.end = origEnd + deltaSec
			},
			onEnd(endEvent) {
				onDragEnd()
				if (moved) {
					markDirty()
				} else {
					countdownEditor.countdownId = countdown.id
					countdownEditor.anchorX = endEvent.clientX
					countdownEditor.anchorY = endEvent.clientY
				}
			},
		})
	}

	function handleResizeLeft(e: MouseEvent) {
		e.stopPropagation()
		const origStart = countdown.start
		const end = countdown.end
		onDragStart()
		startDrag(e, {
			onMove(_e, deltaX) {
				const deltaSec = deltaX / pixelsPerSecond
				countdown.start = Math.max(0, Math.min(end - MIN_WINDOW, origStart + deltaSec))
			},
			onEnd() {
				onDragEnd()
				markDirty()
			},
		})
	}

	function handleResizeRight(e: MouseEvent) {
		e.stopPropagation()
		const start = countdown.start
		const origEnd = countdown.end
		onDragStart()
		startDrag(e, {
			onMove(_e, deltaX) {
				const deltaSec = deltaX / pixelsPerSecond
				countdown.end = Math.max(start + MIN_WINDOW, origEnd + deltaSec)
			},
			onEnd() {
				onDragEnd()
				markDirty()
			},
		})
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="group absolute flex h-8 items-stretch rounded-sm border border-amber-500/50 bg-amber-600/40"
	style="left: {boxLeft}px; width: {boxWidth}px; top: {boxTop}px;"
	data-interactive
>
	<!-- Left resize handle -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="w-1 shrink-0 cursor-ew-resize rounded-l-sm bg-amber-400/30 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-amber-400/60"
		onmousedown={handleResizeLeft}
	></div>

	<!-- Body: draggable -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="relative min-w-0 flex-1 cursor-grab overflow-hidden active:cursor-grabbing"
		onmousedown={handleBodyMove}
	>
		<span class="pointer-events-none block truncate px-1 text-[10px] leading-8 text-amber-100">
			Countdown ×{ticks.length}
		</span>
	</div>

	<!-- Right resize handle -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="w-1 shrink-0 cursor-ew-resize rounded-r-sm bg-amber-400/30 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-amber-400/60"
		onmousedown={handleResizeRight}
	></div>
</div>

<!-- Grid beat markers: absolute timeline coords so they align with the tempo grid -->
{#each ticks as tick (tick.time)}
	<div
		class="pointer-events-none absolute z-10 h-8 w-px bg-amber-300/60"
		style="left: {tick.time * pixelsPerSecond}px; top: {boxTop}px;"
	></div>
{/each}
