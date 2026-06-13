<script lang="ts">
	import ArrowLeftIcon from 'phosphor-svelte/lib/ArrowLeftIcon'

	let { children } = $props()
</script>

<svelte:head>
	<title>{import.meta.env.DEV && '[dev] '}New Project - kary</title>
</svelte:head>

<section class="mx-auto flex min-h-screen max-w-[80ch] flex-col justify-center gap-4 p-4">
	<button
		class="-mb-4 flex w-max cursor-pointer items-center gap-1 border-b border-transparent hover:border-b-current"
		onclick={() => history.back()}
	>
		<ArrowLeftIcon />
		back
	</button>

	{@render children()}
</section>
