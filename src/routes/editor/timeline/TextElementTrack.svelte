<script lang="ts">
	import type { TextElement } from '$lib/kary/kary'
	import { textElementEditor, markDirty } from '../state.svelte'
	import { startDrag } from './drag'

	let {
		pixelsPerSecond,
		timelineWidth,
		element = $bindable(),
	}: {
		pixelsPerSecond: number
		timelineWidth: number
		element: TextElement
	} = $props()

	let dragging = $state(false)

	// -----------------------------------------------------------------------
	// Computed box position
	// -----------------------------------------------------------------------

	let boxLeft = $derived(element.start * pixelsPerSecond)
	let boxWidth = $derived(element.duration * pixelsPerSecond)

	// -----------------------------------------------------------------------
	// Fade indicator widths
	// -----------------------------------------------------------------------

	let fadeInWidth = $derived(element.fadeIn * pixelsPerSecond)
	let fadeOutWidth = $derived(element.fadeOut * pixelsPerSecond)

	// -----------------------------------------------------------------------
	// Drag interactions
	// -----------------------------------------------------------------------

	const MIN_DURATION = 0.1

	function handleResizeLeft(e: MouseEvent) {
		e.stopPropagation()
		const origStart = element.start
		const origEnd = element.start + element.duration
		dragging = true

		startDrag(e, {
			onMove(_e, deltaX) {
				const deltaSec = deltaX / pixelsPerSecond
				let newStart = Math.max(0, origStart + deltaSec)
				// Keep end fixed, enforce minimum duration
				if (origEnd - newStart < MIN_DURATION) {
					newStart = origEnd - MIN_DURATION
				}
				element.start = newStart
				element.duration = origEnd - newStart
			},
			onEnd() {
				dragging = false
				markDirty()
			},
		})
	}

	function handleResizeRight(e: MouseEvent) {
		e.stopPropagation()
		const origDuration = element.duration
		dragging = true

		startDrag(e, {
			onMove(_e, deltaX) {
				const deltaSec = deltaX / pixelsPerSecond
				element.duration = Math.max(MIN_DURATION, origDuration + deltaSec)
			},
			onEnd() {
				dragging = false
				markDirty()
			},
		})
	}

	function handleBodyMove(e: MouseEvent) {
		e.stopPropagation()
		const origStart = element.start
		dragging = true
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
				dragging = false
				if (moved) {
					markDirty()
				} else {
					// No movement — treat as a click, open the popup
					textElementEditor.elementId = element.id
					textElementEditor.anchorX = endEvent.clientX
					textElementEditor.anchorY = endEvent.clientY
				}
			},
		})
	}
</script>

{#if dragging}
	<div class="fixed inset-0 z-9999 cursor-grabbing"></div>
{/if}

<div
	class="relative h-10 border-b border-zinc-800"
	style="width: {timelineWidth}px;"
	data-interactive
>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="group absolute top-1 flex h-8 items-stretch rounded-sm border border-violet-500/50 bg-violet-600/40"
		style="left: {boxLeft}px; width: {boxWidth}px;"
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
			<!-- Text label -->
			<span class="pointer-events-none block truncate px-1 text-[10px] leading-8 text-violet-100">
				{element.text}
			</span>

			<!-- Fade-in indicator (left edge gradient) -->
			{#if element.fadeIn > 0}
				<div
					class="pointer-events-none absolute inset-y-0 left-0"
					style="
						width: {Math.min(fadeInWidth, boxWidth)}px;
						background: linear-gradient(to right, rgba(139, 92, 246, 0.5), transparent);
					"
				></div>
			{/if}

			<!-- Fade-out indicator (right edge gradient) -->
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
</div>
