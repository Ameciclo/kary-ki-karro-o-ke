<script lang="ts">
	import { goto } from '$app/navigation'
	import Button from '$lib/components/Button.svelte'
	import Tooltip from '$lib/components/Tooltip.svelte'
	import ArrowRightIcon from 'phosphor-svelte/lib/ArrowRightIcon'
	import { newProjectData } from '../state.svelte'
	import { resolve } from '$app/paths'

	let nextButton = $state<HTMLButtonElement>()
</script>

<h1 class="mb-2 text-3xl font-semibold text-zinc-50">new project</h1>

<label class="flex flex-col gap-2">
	<span class="text-xl font-bold">Title</span>
	<input
		type="text"
		placeholder="cool song name"
		required
		class="rounded bg-zinc-800 px-4 py-2 outline outline-zinc-600 focus:outline-blue-400"
		bind:value={newProjectData.title}
	/>
</label>

<label class="flex flex-col gap-2">
	<span class="text-xl font-bold">Artist</span>
	<input
		type="text"
		placeholder="pop star"
		required
		class="rounded bg-zinc-800 px-4 py-2 outline outline-zinc-600 focus:outline-blue-400"
		bind:value={newProjectData.artist}
	/>
</label>

<label class="flex flex-col gap-2">
	<span class="text-xl font-bold">Creator</span>
	<input
		type="text"
		placeholder="producer / engineer"
		class="rounded bg-zinc-800 px-4 py-2 outline outline-zinc-600 focus:outline-blue-400"
		bind:value={newProjectData.creator}
	/>
</label>

{#if !newProjectData.title || !newProjectData.artist}
	<Tooltip target={nextButton}>
		<span class="text-sm">Fill out all fields to proceed.</span>
	</Tooltip>
{/if}
<Button
	class="mt-2"
	onclick={() => goto(resolve('/new/media'))}
	disabled={!newProjectData.title || !newProjectData.artist}
	bind:ref={nextButton}
>
	Next
	<ArrowRightIcon class="size-5" weight="bold" />
</Button>
