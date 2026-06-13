<script lang="ts">
	import {
		autoUpdate,
		computePosition,
		flip,
		offset,
		shift,
		type VirtualElement,
	} from '@floating-ui/dom'
	import type { Snippet } from 'svelte'

	interface Props {
		/** Whether the popover is shown. Controlled by the parent. */
		open: boolean
		/** Viewport coords of the anchor point the popover flips around. */
		anchorX: number
		anchorY: number
		/** Called when the popover dismisses itself (Escape / click outside). */
		onClose: () => void
		/** Popover width (any CSS length). */
		width?: string
		children: Snippet
	}

	let { open, anchorX, anchorY, onClose, width = '20rem', children }: Props = $props()

	let popoverEl = $state<HTMLDivElement>()

	const virtualAnchor: VirtualElement = {
		getBoundingClientRect: () => ({
			x: anchorX,
			y: anchorY,
			top: anchorY,
			left: anchorX,
			right: anchorX,
			bottom: anchorY,
			width: 0,
			height: 0,
		}),
	}

	async function reposition() {
		if (!popoverEl) return
		const { x, y, placement, middlewareData } = await computePosition(virtualAnchor, popoverEl, {
			placement: 'bottom-start',
			middleware: [offset(8), flip(), shift({ padding: 8 })],
		})

		popoverEl.style.left = `${x}px`
		popoverEl.style.top = `${y}px`

		const side = placement.split('-')[0] as 'top' | 'right' | 'bottom' | 'left'
		popoverEl.style.transformOrigin = side === 'top' ? 'bottom center' : 'top center'
	}

	$effect(() => {
		if (!popoverEl) return
		if (open && !popoverEl.matches(':popover-open')) {
			popoverEl.showPopover()
		} else if (!open && popoverEl.matches(':popover-open')) {
			popoverEl.hidePopover()
		}
	})

	$effect(() => {
		// Track anchor coords so autoUpdate restarts when they change.
		void anchorX
		void anchorY
		if (!open || !popoverEl) return
		const cleanup = autoUpdate(virtualAnchor, popoverEl, reposition)
		return cleanup
	})

	function handleToggle(e: ToggleEvent) {
		// Native dismiss (Escape / light-dismiss) closed it while parent still open.
		if (e.newState === 'closed' && open) onClose()
	}
</script>

<div
	bind:this={popoverEl}
	popover="auto"
	ontoggle={handleToggle}
	class="popover max-h-[80vh] overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-900 p-4 text-zinc-200 shadow-xl"
	style="width: {width};"
>
	{@render children()}
</div>

<style lang="postcss">
	.popover {
		margin: 0;
		inset: auto;
		position: fixed;
		top: 0;
		left: 0;

		opacity: 0;
		transform: scale(0.96);
		transition:
			opacity 120ms ease,
			transform 120ms ease,
			overlay 120ms ease allow-discrete,
			display 120ms ease allow-discrete;

		&:popover-open {
			opacity: 1;
			transform: scale(1);

			@starting-style {
				opacity: 0;
				transform: scale(0.96);
			}
		}
	}
</style>
