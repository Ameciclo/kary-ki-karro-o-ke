<script lang="ts">
	import { appSettings, saveAppSettings } from './editor/state.svelte'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	import { goto } from '$app/navigation'
	import { resolve } from '$app/paths'
	import Button from '$lib/components/Button.svelte'
	import ThemeSelector from '$lib/components/ThemeSelector.svelte'
	import {
		deleteProject,
		exportProjectAsKary,
		importAcervoFile,
		importProjectFiles,
		listProjectSummaries,
		setLastOpenedProject,
		type ProjectSummary,
	} from '$lib/kary/storage'
	import {
		matchesChecklistFilter,
		type ChecklistFilterState,
		type ProjectChecklistKey,
	} from '$lib/kary/checklist'
	import { formatRelativeTime } from '$lib/relativeTime'
	import BookOpenIcon from 'phosphor-svelte/lib/BookOpenIcon'
	import CaretDownIcon from 'phosphor-svelte/lib/CaretDownIcon'
	import CaretUpIcon from 'phosphor-svelte/lib/CaretUpIcon'
	import DownloadSimpleIcon from 'phosphor-svelte/lib/DownloadSimpleIcon'
	import ExportIcon from 'phosphor-svelte/lib/ExportIcon'
	import FilmStripIcon from 'phosphor-svelte/lib/FilmStripIcon'
	import ImageSquareIcon from 'phosphor-svelte/lib/ImageSquareIcon'
	import MusicNotesIcon from 'phosphor-svelte/lib/MusicNotesIcon'
	import NotePencilIcon from 'phosphor-svelte/lib/NotePencilIcon'
	import PlusIcon from 'phosphor-svelte/lib/PlusIcon'
	import TextAaIcon from 'phosphor-svelte/lib/TextAaIcon'
	import WaveformIcon from 'phosphor-svelte/lib/WaveformIcon'
	import TrashIcon from 'phosphor-svelte/lib/TrashIcon'
	import UploadIcon from 'phosphor-svelte/lib/UploadIcon'
	import { onMount } from 'svelte'
	import toast from 'svelte-french-toast'
	import StorageBlockedBanner from './StorageBlockedBanner.svelte'

	type SortKey = 'title' | 'artist' | 'modifiedAt'
	type SortDir = 'asc' | 'desc'

	const checklistItems = [
		{
			key: 'lyrics',
			icon: TextAaIcon,
			label: ['Letra', 'Lyrics'],
			hint: ['letra escrita', 'lyrics written'],
		},
		{
			key: 'parody',
			icon: NotePencilIcon,
			label: ['Paródia', 'Parody'],
			hint: ['letra da paródia escrita', 'parody lyrics written'],
		},
		{
			key: 'timing',
			icon: WaveformIcon,
			label: ['Sincronia', 'Timing'],
			hint: ['sincronia marcada', 'timing set'],
		},
		{
			key: 'audio',
			icon: MusicNotesIcon,
			label: ['Música', 'Music'],
			hint: ['áudio adicionado', 'audio added'],
		},
		{
			key: 'cover',
			icon: ImageSquareIcon,
			label: ['Capa', 'Cover'],
			hint: ['capa ou imagem adicionada', 'cover or image added'],
		},
		{
			key: 'video',
			icon: FilmStripIcon,
			label: ['Vídeo', 'Video'],
			hint: ['vídeo adicionado', 'video added'],
		},
	] as const

	type ChecklistFilters = Record<ProjectChecklistKey, ChecklistFilterState>

	function createChecklistFilters(): ChecklistFilters {
		return {
			lyrics: 'any',
			parody: 'any',
			timing: 'any',
			audio: 'any',
			cover: 'any',
			video: 'any',
		}
	}

	const filterCycle: ChecklistFilterState[] = ['any', 'done', 'missing']

	let projects = $state<ProjectSummary[]>([])
	let loading = $state(true)
	let importInput = $state<HTMLInputElement>()
	let acervoInput = $state<HTMLInputElement>()
	let query = $state('')
	let sortKey = $state<SortKey>('modifiedAt')
	let sortDir = $state<SortDir>('desc')
	let checklistFilters = $state<ChecklistFilters>(createChecklistFilters())

	const hasActiveChecklistFilters = $derived(
		checklistItems.some((item) => checklistFilters[item.key] !== 'any'),
	)

	const visibleProjects = $derived.by(() => {
		const q = query.trim().toLowerCase()
		let filtered = q
			? projects.filter(
					(p) => p.title.toLowerCase().includes(q) || p.artist.toLowerCase().includes(q),
				)
			: projects.slice()

		for (const item of checklistItems) {
			const state = checklistFilters[item.key]
			if (state !== 'any') {
				filtered = filtered.filter((p) => matchesChecklistFilter(p.checklist, item.key, state))
			}
		}

		const dir = sortDir === 'asc' ? 1 : -1
		filtered.sort((a, b) => {
			if (sortKey === 'modifiedAt') return (a.modifiedAt - b.modifiedAt) * dir
			return a[sortKey].localeCompare(b[sortKey], undefined, { sensitivity: 'base' }) * dir
		})
		return filtered
	})

	function cycleChecklistFilter(key: ProjectChecklistKey) {
		const current = checklistFilters[key]
		const next = filterCycle[(filterCycle.indexOf(current) + 1) % filterCycle.length]
		checklistFilters[key] = next
	}

	function clearChecklistFilters() {
		checklistFilters = createChecklistFilters()
	}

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

	function changeTheme(theme: typeof appSettings.theme) {
		appSettings.theme = theme
		saveAppSettings()
	}

	async function handleImport() {
		importInput?.click()
	}

	async function handleAcervoImport() {
		acervoInput?.click()
	}

	async function handleImportSelection(event: Event) {
		const input = event.currentTarget as HTMLInputElement | null
		const files = Array.from(input?.files ?? [])
		if (files.length === 0) return

		const toastId = toast.loading(
			t(
				`Importando ${files.length > 1 ? `${files.length} arquivos` : files[0].name}...`,
				`Importing ${files.length > 1 ? `${files.length} files` : files[0].name}...`,
			),
		)
		try {
			const result = await importProjectFiles(files)
			if (result.created.length === 0) {
				throw new Error(
					result.errors[0]?.message ??
						t('Falha ao importar o projeto.', 'Failed to import project.'),
				)
			}

			await loadProjects()
			const createdMsg = t(
				`${result.created.length} projeto(s) importado(s).`,
				`${result.created.length} project(s) imported.`,
			)
			if (result.warnings.length > 0) {
				toast.success(`${createdMsg} ${result.warnings[0]}`, { id: toastId })
			} else {
				toast.success(createdMsg, { id: toastId })
			}
			if (result.created.length === 1) {
				await openProjectById(result.created[0])
			}
		} catch (err) {
			toast.error(
				err instanceof Error
					? err.message
					: t('Falha ao importar o arquivo.', 'Failed to import file.'),
				{ id: toastId },
			)
		} finally {
			if (input) {
				input.value = ''
			}
		}
	}

	async function handleAcervoSelection(event: Event) {
		const input = event.currentTarget as HTMLInputElement | null
		const files = Array.from(input?.files ?? [])
		if (files.length === 0) return

		const toastId = toast.loading(t('Importando acervo...', 'Importing catalog...'))
		try {
			let created = 0
			let skipped = 0
			let total = 0
			const errors: { name: string; message: string }[] = []
			for (const file of files) {
				const result = await importAcervoFile(file)
				created += result.created.length
				skipped += result.skipped
				total += result.total
				errors.push(...result.errors)
			}
			if (created === 0 && errors.length > 0) {
				throw new Error(errors[0].message)
			}
			await loadProjects()
			const msg =
				skipped > 0
					? t(
							`${created} de ${total} paródias importadas (${skipped} já existiam).`,
							`${created} of ${total} parodies imported (${skipped} already existed).`,
						)
					: t(`${created} paródias importadas.`, `${created} parodies imported.`)
			toast.success(msg, { id: toastId })
		} catch (err) {
			toast.error(
				err instanceof Error
					? err.message
					: t('Falha ao importar o acervo.', 'Failed to import catalog.'),
				{ id: toastId },
			)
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
			<Button onclick={handleAcervoImport}>
				<BookOpenIcon class="size-5" weight="bold" />
				{t('Importar acervo', 'Import catalog')}
			</Button>
		</div>

		<div class="mt-auto space-y-2">
			<span class="block text-xs text-zinc-500">{t('Tema', 'Theme')}</span>
			<ThemeSelector
				value={appSettings.theme}
				language={appSettings.language}
				onChange={changeTheme}
			/>
		</div>

		<p class="text-xs text-zinc-600">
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
			<div class="m-6 mb-4 flex flex-wrap items-center gap-3">
				<input
					type="text"
					placeholder={t('Buscar projetos...', 'Search projects...')}
					bind:value={query}
					class="block w-full max-w-sm rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
				/>
				<div
					class="flex flex-wrap items-center gap-1.5"
					role="group"
					aria-label={t('Filtrar por itens do projeto', 'Filter by project items')}
				>
					{#each checklistItems as item (item.key)}
						{@const state = checklistFilters[item.key]}
						{@const Icon = item.icon}
						{@const label = t(item.label[0], item.label[1])}
						{@const stateText =
							state === 'done'
								? t('com item', 'has item')
								: state === 'missing'
									? t('sem item', 'missing item')
									: t('qualquer', 'any')}
						<button
							type="button"
							class="flex cursor-pointer items-center gap-1.5 rounded border px-2 py-1 text-xs transition-colors {state ===
							'done'
								? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
								: state === 'missing'
									? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
									: 'border-zinc-700 bg-zinc-800 text-zinc-400 hover:border-zinc-500 hover:text-zinc-200'}"
							onclick={() => cycleChecklistFilter(item.key)}
							title={`${label}: ${stateText}`}
							aria-label={`${label}: ${stateText}`}
						>
							<Icon
								class="size-3.5"
								weight={state === 'any' ? 'regular' : 'fill'}
								aria-hidden="true"
							/>
							<span>{label}</span>
							{#if state === 'done'}
								<span class="text-[10px] font-semibold" aria-hidden="true">✓</span>
							{:else if state === 'missing'}
								<span class="text-[10px] font-semibold" aria-hidden="true">–</span>
							{/if}
						</button>
					{/each}
					{#if hasActiveChecklistFilters}
						<button
							type="button"
							class="cursor-pointer rounded px-2 py-1 text-xs text-zinc-400 underline-offset-2 hover:text-zinc-200 hover:underline"
							onclick={clearChecklistFilters}
						>
							{t('Limpar filtros', 'Clear filters')}
						</button>
					{/if}
				</div>
			</div>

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
							<th class="py-2 pr-4 font-medium">
								<div
									class="flex items-center gap-1.5"
									title={t(
										'Itens do projeto: ícone aceso = feito',
										'Project items: lit icon = done',
									)}
								>
									{#each checklistItems as item (item.key)}
										{@const Icon = item.icon}
										<span
											class="inline-flex text-zinc-500"
											role="img"
											aria-label={t(item.label[0], item.label[1])}
											title={t(item.label[0], item.label[1])}
										>
											<Icon class="size-4" aria-hidden="true" />
										</span>
									{/each}
								</div>
							</th>
							{@render header('modifiedAt', t('Última edição', 'Last edited'), 'pr-6')}
							<th class="w-20"></th>
						</tr>
					</thead>
					<tbody>
						{#if visibleProjects.length === 0}
							<tr class="px-6">
								<td colspan="5" class="py-8 text-center text-zinc-500">
									{#if query.trim() && hasActiveChecklistFilters}
										{t(
											'Nenhum projeto corresponde à busca e aos filtros.',
											'No projects match the search and filters.',
										)}
									{:else if query.trim()}
										{t(`Nenhum projeto corresponde a "{query}".`, `No projects match "{query}".`)}
									{:else}
										{t('Nenhum projeto corresponde aos filtros.', 'No projects match the filters.')}
									{/if}
								</td>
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
									<td class="py-3 pr-4">
										<div
											class="flex items-center gap-1.5"
											role="list"
											aria-label={t('Itens do projeto', 'Project items')}
										>
											{#each checklistItems as item (item.key)}
												{@const done = project.checklist[item.key]}
												{@const Icon = item.icon}
												<span
													class="inline-flex transition-colors {done
														? 'text-emerald-400'
														: 'text-zinc-700'}"
													role="listitem"
													title={`${t(item.label[0], item.label[1])}: ${
														done ? t(item.hint[0], item.hint[1]) : t('pendente', 'missing')
													}`}
													aria-label={`${t(item.label[0], item.label[1])}: ${
														done ? t(item.hint[0], item.hint[1]) : t('pendente', 'missing')
													}`}
												>
													<Icon
														class="size-4"
														weight={done ? 'fill' : 'regular'}
														aria-hidden="true"
													/>
												</span>
											{/each}
										</div>
									</td>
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
	accept=".kary,.kleproj,.keproj,.zip,application/zip"
	multiple
	class="hidden"
	bind:this={importInput}
	onchange={handleImportSelection}
/>

<input
	type="file"
	accept=".json,.zip,application/json,application/zip"
	multiple
	class="hidden"
	bind:this={acervoInput}
	onchange={handleAcervoSelection}
/>
