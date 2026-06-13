<script lang="ts">
	import type { TextElement } from '$lib/kary/kary'
	import { markDirty, textElementEditor } from '../state.svelte'
	import { startDrag } from './drag'
	import { LANE_GAP, LANE_HEIGHT } from './lanes'

	let {
		pixelsPerSecond,
		lane,
		element = $bindable(),
		onDragStart,
		onDragEnd,
	}: {
		pixelsPerSecond: number
		lane: number
		element: TextElement
		onDragStart: () => void
		onDragEnd: () => void
	} = $props()

	let boxLeft = $derived(element.start * pixelsPerSecond)
	let boxWidth = $derived(element.duration * pixelsPerSecond)
	let boxTop = $derived(lane * LANE_HEIGHT + LANE_GAP)

	let fadeInWidth = $derived(element.fadeIn * pixelsPerSecond)
	let fadeOutWidth = $derived(element.fadeOut * pixelsPerSecond)

	const MIN_DURATION = 0.1

	function handleResizeLeft(e: MouseEvent) {
		e.stopPropagation()
		const origStart = element.start
		const origEnd = element.start + element.duration
		onDragStart()

		startDrag(e, {
			onMove(_e, deltaX) {
				const deltaSec = deltaX / pixelsPerSecond
				let newStart = Math.max(0, origStart + deltaSec)
				if (origEnd - newStart < MIN_DURATION) {
					newStart = origEnd - MIN_DURATION
				}
				element.start = newStart
				element.duration = origEnd - newStart
			},
			onEnd() {
				onDragEnd()
				markDirty()
			},
		})
	}

	function handleResizeRight(e: MouseEvent) {
		e.stopPropagation()
		const origDuration = element.duration
		onDragStart()

		startDrag(e, {
			onMove(_e, deltaX) {
				const deltaSec = deltaX / pixelsPerSecond
				element.duration = Math.max(MIN_DURATION, origDuration + deltaSec)
			},
			onEnd() {
				onDragEnd()
				markDirty()
			},
		})
	}

	function handleBodyMove(e: MouseEvent) {
		e.stopPropagation()
		const origStart = element.start
		onDragStart()
		let moved = false

		startDrag(e, {
			onMove(_e, deltaX) {
				if (Math.abs(deltaX) > 2) {
					moved = true
				}
				const deltaSec = deltaX / pixelsPerSecond
				element.start = Math.max(0, origStart + deltaSec)
			},
			onEnd(endEvent) {
				onDragEnd()
				if (moved) {
					markDirty()
				} else {
					textElementEditor.elementId = element.id
					textElementEditor.anchorX = endEvent.clientX
					textElementEditor.anchorY = endEvent.clientY
				}
			},
		})
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="group absolute flex h-8 items-stretch rounded-sm border border-violet-500/50 bg-violet-600/40"
	style="left: {boxLeft}px; width: {boxWidth}px; top: {boxTop}px;"
	data-interactive
>
	<!-- Left resize handle -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="w-1 shrink-0 cursor-ew-resize rounded-l-sm bg-violet-400/30 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-violet-400/60"
		onmousedown={handleResizeLeft}
	></div>

	<!-- Body: draggable, shows text -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="relative min-w-0 flex-1 cursor-grab overflow-hidden active:cursor-grabbing"
		onmousedown={handleBodyMove}
	>
		<span class="pointer-events-none block truncate px-1 text-[10px] leading-8 text-violet-100">
			{element.text}
		</span>

		{#if element.fadeIn > 0}
			<div
				class="pointer-events-none absolute inset-y-0 left-0"
				style="
					width: {Math.min(fadeInWidth, boxWidth)}px;
					background: linear-gradient(to right, rgba(139, 92, 246, 0.5), transparent);
				"
			></div>
		{/if}

		{#if element.fadeOut > 0}
			<div
				class="pointer-events-none absolute inset-y-0 right-0"
				style="
					width: {Math.min(fadeOutWidth, boxWidth)}px;
					background: linear-gradient(to left, rgba(139, 92, 246, 0.5), transparent);
				"
			></div>
		{/if}
	</div>

	<!-- Right resize handle -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="w-1 shrink-0 cursor-ew-resize rounded-r-sm bg-violet-400/30 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-violet-400/60"
		onmousedown={handleResizeRight}
	></div>
</div>
