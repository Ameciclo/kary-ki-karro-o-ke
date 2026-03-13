<script module lang="ts">
	export type ButtonProps = ButtonElementProps | AnchorElementProps

	interface ButtonElementProps extends HTMLButtonAttributes {
		large?: boolean
		primary?: boolean
		ref?: HTMLButtonElement
	}

	interface AnchorElementProps extends HTMLAnchorAttributes {
		type: 'anchor'
		large?: boolean
		primary?: boolean
		ref?: HTMLAnchorElement
	}
</script>

<script lang="ts">
	import clsx from 'clsx'
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements'

	let {
		type,
		large = false,
		primary = false,
		children,
		ref = $bindable(),
		...props
	}: ButtonProps = $props()

	const disabled = $derived(
		('disabled' in props && props.disabled) ||
			props['aria-disabled'] === 'true' ||
			props['aria-disabled'] === true,
	)

	const classes = $derived(
		clsx([
			'flex items-center justify-center transition duration-75 font-semibold',
			primary ? 'bg-blue-600 text-white ' : 'bg-white text-black font-medium',
			large ? 'gap-3 px-10 py-6 text-2xl rounded-lg' : 'gap-2 px-4 py-1 rounded',
			disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:brightness-85',
			props.class,
		]),
	)
</script>

{#if type === 'anchor'}
	<a {...props as HTMLAnchorAttributes} class={classes} bind:this={ref}>
		{@render children?.()}
	</a>
{:else}
	<button {...props as HTMLButtonAttributes} class={classes} bind:this={ref}>
		{@render children?.()}
	</button>
{/if}
