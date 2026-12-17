<script lang="ts">
	import { appSettings } from './editor/state.svelte'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	import { goto } from '$app/navigation'
	import { resolve } from '$app/paths'
	import Button from '$lib/components/Button.svelte'
	import {
		deleteProject,
		exportProjectAsKary,
		importKaryFile,
		listProjectSummaries,
		setLastOpenedProject,
		type ProjectSummary,
	} from '$lib/kary/storage'
	import { formatRelativeTime } from '$lib/relativeTime'
	import CaretDownIcon from 'phosphor-svelte/lib/CaretDownIcon'
	import CaretUpIcon from 'phosphor-svelte/lib/CaretUpIcon'
	import DownloadSimpleIcon from 'phosphor-svelte/lib/DownloadSimpleIcon'
	import ExportIcon from 'phosphor-svelte/lib/ExportIcon'
	import MusicNotesIcon from 'phosphor-svelte/lib/MusicNotesIcon'
	import PlusIcon from 'phosphor-svelte/lib/PlusIcon'
	import TrashIcon from 'phosphor-svelte/lib/TrashIcon'
	import UploadIcon from 'phosphor-svelte/lib/UploadIcon'
	import { onMount } from 'svelte'
	import toast from 'svelte-french-toast'
	import StorageBlockedBanner from './StorageBlockedBanner.svelte'

	type SortKey = 'title' | 'artist' | 'modifiedAt'
	type SortDir = 'asc' | 'desc'

	let projects = $state<ProjectSummary[]>([])
	let loading = $state(true)
	let importInput = $state<HTMLInputElement>()
	let query = $state('')
	let sortKey = $state<SortKey>('modifiedAt')
	let sortDir = $state<SortDir>('desc')

	const visibleProjects = $derived.by(() => {
		const q = query.trim().toLowerCase()
		const filtered = q
			? projects.filter(
					(p) => p.title.toLowerCase().includes(q) || p.artist.toLowerCase().includes(q),
				)
			: projects.slice()

		const dir = sortDir === 'asc' ? 1 : -1
		filtered.sort((a, b) => {
			if (sortKey === 'modifiedAt') return (a.modifiedAt - b.modifiedAt) * dir
			return a[sortKey].localeCompare(b[sortKey], undefined, { sensitivity: 'base' }) * dir
		})
		return filtered
	})

	function toggleSort(key: SortKey) {
		if (sortKey === key) {
			sortDir = sortDir === 'asc' ? 'desc' : 'asc'
		} else {
			sortKey = key
			sortDir = key === 'modifiedAt' ? 'desc' : 'asc'
		}
	}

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
				loading: t(`Importando ${file.name}...`, `Importing ${file.name}...`),
				success: t('Projeto importado.', 'Project imported.'),
				error: (err) =>
					err instanceof Error
						? err.message
						: t('Falha ao importar o arquivo .kary.', 'Failed to import .kary file.'),
			})

			await loadProjects()
			await openProjectById(importedProjectId)
		} finally {
			if (input) {
				input.value = ''
			}
		}
	}

	async function handleExport(id: string, title: string) {
		const toastId = toast.loading(t('Salvando arquivo do projeto…', 'Saving project archive…'))
		try {
			const blob = await exportProjectAsKary(id)
			const url = URL.createObjectURL(blob)
			const a = document.createElement('a')
			a.href = url
			a.download = `${title || 'project'}.kary`
			a.click()
			URL.revokeObjectURL(url)
			toast.success(t('Arquivo salvo.', 'Archive saved.'), { id: toastId })
		} catch (e) {
			toast.error(t('Falha ao salvar o arquivo.', 'Failed to save archive.'), { id: toastId })
			console.error(e)
		}
	}

	async function handleDelete(id: string, title: string) {
		if (
			!confirm(
				t(`Excluir "${title}"? Não dá para desfazer.`, `Delete "${title}"? This cannot be undone.`),
			)
		)
			return
		await deleteProject(id)
		await loadProjects()
		toast.success(t(`Excluído "${title}".`, `Deleted "${title}".`))
	}
</script>

<svelte:head>
	<title>{import.meta.env.DEV && '[dev] '}{t('Início', 'Home')} - Ki-Karro-Okê</title>
</svelte:head>

<div class="flex h-screen">
	<aside class="flex w-64 shrink-0 flex-col gap-6 border-r border-zinc-700 p-6">
		<StorageBlockedBanner />
		<div>
			<h1 class="text-2xl font-bold text-zinc-50">Ki-Karro-Okê</h1>
			<h2 class="text-sm text-zinc-400">{t('derivado do Kary', 'derived from Kary')}</h2>
		</div>

		<div class="flex flex-col gap-3">
			<Button type="anchor" primary href="/new/metadata">
				<PlusIcon class="size-5" weight="bold" />
				{t('Novo', 'New')}
			</Button>
			<Button onclick={handleImport}>
				<UploadIcon class="size-5" weight="bold" />
				{t('Importar .kary', 'Import .kary')}
			</Button>
		</div>

		<p class="mt-auto text-xs text-zinc-600">
			v{__APP_VERSION__} · {__GIT_COMMIT__}
		</p>
	</aside>

	<main class="flex min-w-0 flex-1 flex-col">
		{#if loading}
			<p class="m-6 text-zinc-500">{t('Carregando projetos...', 'Loading projects...')}</p>
		{:else if projects.length === 0}
			<div class="flex flex-1 flex-col items-center justify-center gap-3 text-center">
				<MusicNotesIcon class="size-12 text-zinc-600" weight="duotone" />
				<p class="text-zinc-400">{t('Nenhum projeto ainda', 'No projects yet')}</p>
				<p class="text-sm text-zinc-600">
					{t(
						'Crie um com o botão “Novo” para começar.',
						'Create one with the New button to get started.',
					)}
				</p>
			</div>
		{:else}
			<input
				type="text"
				placeholder={t('Buscar projetos...', 'Search projects...')}
				bind:value={query}
				class="m-6 mb-4 block w-full max-w-sm rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
			/>

			<div class="min-h-0 flex-1 overflow-y-auto">
				<table class="w-full border-collapse text-left text-sm">
					<thead class="sticky top-0 bg-zinc-900">
						<tr class="border-b border-zinc-700 text-zinc-400">
							{#snippet header(key: SortKey, label: string, className?: string)}
								<th class=" py-2 font-medium {className} ">
									<button
										class="flex cursor-pointer items-center gap-1 hover:text-zinc-200"
										onclick={() => toggleSort(key)}
									>
										{label}
										{#if sortKey === key}
											{#if sortDir === 'asc'}
												<CaretUpIcon class="size-3" weight="bold" />
											{:else}
												<CaretDownIcon class="size-3" weight="bold" />
											{/if}
										{/if}
									</button>
								</th>
							{/snippet}
							{@render header('title', t('Título', 'Title'), 'pl-6')}
							{@render header('artist', t('Artista', 'Artist'))}
							{@render header('modifiedAt', t('Última edição', 'Last edited'), 'pr-6')}
							<th class="w-20"></th>
						</tr>
					</thead>
					<tbody>
						{#if visibleProjects.length === 0}
							<tr class="px-6">
								<td colspan="4" class="py-8 text-center text-zinc-500"
									>{t(
										`Nenhum projeto corresponde a "{query}".`,
										`No projects match "{query}".`,
									)}.</td
								>
							</tr>
						{:else}
							{#each visibleProjects as project (project.id)}
								<tr
									class="group cursor-pointer border-b border-zinc-800 transition-colors hover:bg-zinc-800"
									onclick={() => openProjectById(project.id)}
								>
									<td class="truncate py-3 pr-4 pl-6 font-medium text-zinc-200">
										{project.title || t('(sem título)', '(untitled)')}{project.parodyTitle
											? ` (${project.parodyTitle})`
											: ''}
									</td>
									<td class="truncate py-3 pr-4 text-zinc-400"
										>{project.artist}{project.parodyArtist ? ` (${project.parodyArtist})` : ''}</td
									>
									<td
										class="py-3 pr-4 whitespace-nowrap text-zinc-500"
										title={project.modifiedAt
											? new Date(project.modifiedAt).toLocaleString()
											: undefined}
									>
										{formatRelativeTime(project.modifiedAt)}
									</td>
									<td class="py-3 pr-4">
										<div class="flex items-center gap-1">
											<button
												class="cursor-pointer rounded p-2 text-zinc-500 opacity-0 transition-colors group-hover:opacity-100 hover:bg-zinc-700 hover:text-zinc-200"
												onclick={(e) => {
													e.stopPropagation()
													handleExport(project.id, project.title)
												}}
												title={t('Salvar .kary', 'Save .kary')}
											>
												<DownloadSimpleIcon class="size-4" />
											</button>
											<button
												class="cursor-pointer rounded p-2 text-zinc-500 opacity-0 transition-colors group-hover:opacity-100 hover:bg-zinc-700 hover:text-red-400"
												onclick={(e) => {
													e.stopPropagation()
													handleDelete(project.id, project.title)
												}}
												title={t('Excluir projeto', 'Delete project')}
											>
												<TrashIcon class="size-4" />
											</button>
										</div>
									</td>
								</tr>
							{/each}
						{/if}
					</tbody>
				</table>
			</div>
		{/if}
	</main>
</div>

<input
	type="file"
	accept=".kary"
	class="hidden"
	bind:this={importInput}
	onchange={handleImportSelection}
/>
