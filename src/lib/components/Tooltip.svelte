<script lang="ts">
	import { type Snippet } from 'svelte'

	interface Props {
		children: Snippet
		target: HTMLElement | undefined
	}

	let { target, children }: Props = $props()

	let tooltip = $state<HTMLElement>()

	$effect(() => {
		if (!target || !tooltip) return

		function generateId() {
			const random = Math.random().toString(36).substring(2, 8)
			return `--tooltip-${random}`
		}

		const id = generateId()

		target.style.setProperty('anchor-name', id)
		tooltip.style.setProperty('position-anchor', id)

		function showPopover() {
			tooltip?.showPopover()
		}
		function hidePopover() {
			tooltip?.hidePopover()
		}

		target.addEventListener('pointerenter', showPopover)
		target.addEventListener('pointerleave', hidePopover)

		return () => {
			target.style.removeProperty('anchor-name')
			tooltip?.style.removeProperty('position-anchor')
			target.removeEventListener('pointerenter', showPopover)
			target.removeEventListener('pointerleave', hidePopover)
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
		inset: auto;
		position-area: top;
		width: unset;
		opacity: 0;
		bottom: calc(anchor(top) + 8px);
		@apply transition-opacity duration-150;

		&:popover-open {
			opacity: 1;

			@starting-style {
				opacity: 0;
			}
		}
	}
</style>
