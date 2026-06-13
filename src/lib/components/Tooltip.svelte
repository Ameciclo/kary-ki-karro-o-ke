<script lang="ts">
	import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom'
	import { type Snippet } from 'svelte'

	interface Props {
		children: Snippet
		target: HTMLElement | undefined
	}

	let { target, children }: Props = $props()

	let tooltip = $state<HTMLElement>()

	$effect(() => {
		if (!target || !tooltip) return
		const targetEl = target
		const tooltipEl = tooltip

		let cleanupAutoUpdate: (() => void) | undefined

		function reposition() {
			computePosition(targetEl, tooltipEl, {
				placement: 'top',
				middleware: [offset(8), flip(), shift({ padding: 8 })],
			}).then(({ x, y }) => {
				tooltipEl.style.left = `${x}px`
				tooltipEl.style.top = `${y}px`
			})
		}

		function showPopover() {
			tooltipEl.showPopover()
			cleanupAutoUpdate = autoUpdate(targetEl, tooltipEl, reposition)
		}
		function hidePopover() {
			tooltipEl.hidePopover()
			cleanupAutoUpdate?.()
			cleanupAutoUpdate = undefined
		}

		targetEl.addEventListener('pointerenter', showPopover)
		targetEl.addEventListener('pointerleave', hidePopover)

		return () => {
			cleanupAutoUpdate?.()
			targetEl.removeEventListener('pointerenter', showPopover)
			targetEl.removeEventListener('pointerleave', hidePopover)
		}
	})
</script>

<div
	popover="hint"
	class="tooltip rounded border border-zinc-700 bg-zinc-800 px-4 py-0.5 text-xl font-medium text-zinc-300"
	bind:this={tooltip}
>
	{@render children()}
</div>

<style lang="postcss">
	.tooltip {
		margin: 0;
		inset: auto;
		position: fixed;
		top: 0;
		left: 0;
		width: unset;
		opacity: 0;
		@apply transition-opacity duration-150;

		&:popover-open {
			opacity: 1;

			@starting-style {
				opacity: 0;
			}
		}
	}
</style>
