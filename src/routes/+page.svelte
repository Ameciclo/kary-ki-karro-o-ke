<script lang="ts">
	import { goto } from '$app/navigation'
	import Button from '$lib/components/Button.svelte'
	import {
		deleteProject,
		importKaryFile,
		listProjectSummaries,
		setLastOpenedProject,
		type ProjectSummary,
	} from '$lib/kary/storage'
	import FolderOpenIcon from 'phosphor-svelte/lib/FolderOpenIcon'
	import PlusIcon from 'phosphor-svelte/lib/PlusIcon'
	import TrashIcon from 'phosphor-svelte/lib/TrashIcon'
	import UploadIcon from 'phosphor-svelte/lib/UploadIcon'
	import toast from 'svelte-french-toast'
	import { onMount } from 'svelte'
	import { resolve } from '$app/paths'

	let projects = $state<ProjectSummary[]>([])
	let loading = $state(true)
	let importInput = $state<HTMLInputElement>()

	onMount(() => {
		loadProjects()
	})

	async function loadProjects() {
		loading = true
		projects = await listProjectSummaries()
		loading = false
	}

	async function openProjectById(id: string) {
		setLastOpenedProject(id)
		await goto(resolve('/editor'))
	}

	async function handleImport() {
		importInput?.click()
	}

	async function handleImportSelection(event: Event) {
		const input = event.currentTarget as HTMLInputElement | null
		const file = input?.files?.[0]
		if (!file) return

		try {
			const importedProjectId = await toast.promise(importKaryFile(file), {
				loading: `Importing ${file.name}...`,
				success: 'Project imported.',
				error: (err) => (err instanceof Error ? err.message : 'Failed to import .kary file.'),
			})

			await loadProjects()
			await openProjectById(importedProjectId)
		} finally {
			if (input) {
				input.value = ''
			}
		}
	}

	async function handleDelete(id: string, title: string) {
		if (!confirm(`Delete "${title}"? This cannot be undone.`)) return
		await deleteProject(id)
		await loadProjects()
		toast.success(`Deleted "${title}".`)
	}
</script>

<section class="mx-auto flex min-h-screen max-w-[80ch] flex-col justify-center gap-2 p-4">
	<h1 class="text-3xl font-bold text-zinc-50">kary</h1>
	<h2 class="text-xl">a karaoke song editor</h2>

	<div class="mt-6 grid grid-cols-2 gap-8">
		<Button type="anchor" large primary href="/new/metadata">
			<PlusIcon class="size-7" weight="bold" />
			New
		</Button>
		<Button large onclick={handleImport}>
			<UploadIcon class="size-7" weight="bold" />
			Import .kary
		</Button>
	</div>

	{#if loading}
		<p class="mt-8 text-zinc-500">Loading projects...</p>
	{:else if projects.length > 0}
		<h3 class="mt-8 text-lg font-semibold text-zinc-50">Projects</h3>
		<div class="space-y-1">
			{#each projects as project (project.id)}
				<div class="flex items-center gap-3 rounded transition-colors hover:bg-zinc-800">
					<button
						class="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-4 py-3 text-left"
						onclick={() => openProjectById(project.id)}
					>
						<FolderOpenIcon class="size-5 shrink-0 text-zinc-400" weight="bold" />
						<div class="min-w-0">
							<p class="truncate font-medium text-zinc-200">{project.title || '(untitled)'}</p>
							{#if project.artist}
								<p class="truncate text-sm text-zinc-500">{project.artist}</p>
							{/if}
						</div>
					</button>
					<button
						class="mr-2 cursor-pointer rounded p-2 text-zinc-500 transition-colors hover:bg-zinc-700 hover:text-red-400"
						onclick={() => handleDelete(project.id, project.title)}
						title="Delete project"
					>
						<TrashIcon class="size-4" />
					</button>
				</div>
			{/each}
		</div>
	{/if}
</section>

<input
	type="file"
	accept=".kary"
	class="hidden"
	bind:this={importInput}
	onchange={handleImportSelection}
/>

<style>
</style>
