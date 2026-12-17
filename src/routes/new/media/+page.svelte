<script lang="ts">
	import { appSettings } from '../../editor/state.svelte'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	import ArrowRightIcon from 'phosphor-svelte/lib/ArrowRightIcon'
	import ArrowSquareOutIcon from 'phosphor-svelte/lib/ArrowSquareOutIcon'
	import ImageIcon from 'phosphor-svelte/lib/ImageIcon'
	import MusicNotesIcon from 'phosphor-svelte/lib/MusicNotesIcon'
	import PlusIcon from 'phosphor-svelte/lib/PlusIcon'
	import VideoIcon from 'phosphor-svelte/lib/VideoIcon'
	import toast from 'svelte-french-toast'
	import { browser } from '$app/environment'
	import { goto } from '$app/navigation'
	import Button from '$lib/components/Button.svelte'
	import type { AudioEntry, BackgroundLayer, Project } from '$lib/kary/kary'
	import { defaultColorLayer, defaultOverlay, defaultStyle, defaultTempo } from '$lib/kary/defaults'
	import {
		createProject,
		generateProjectId,
		moveTempMediaToProject,
		setLastOpenedProject,
	} from '$lib/kary/storage'
	import {
		newProjectData,
		newTempOpfsFile,
		tempOpfsFiles,
		type TempOpfsFile,
	} from '../state.svelte'
	import PreviewDialog from './PreviewDialog.svelte'
	import { resolve } from '$app/paths'
	import { parseBlob } from 'music-metadata'
	import { safeExternalUrl } from '$lib/kary/plugins/external-url'
	import { canCreateProject } from '../validation'
	import { saveWizard } from '$lib/kary/wizard'
	import { onDestroy } from 'svelte'
	import AddServerDialog from '$lib/components/AddServerDialog.svelte'
	import { loadServiceRegistry } from '$lib/kary/services/storage'
	import { createJob, fetchJobFile, pollJob, searchSources } from '$lib/kary/services/client'
	import type { DownloadSearchResult } from '$lib/kary/services/types'
	import {
		combineSuggestions,
		metadataSuggestions,
		type MetadataSuggestion,
	} from '$lib/kary/audio/metadata-suggestions'
	import { opfsAvailable } from '$lib/kary/storage'
	import StorageBlockedBanner from '../../StorageBlockedBanner.svelte'
	import { onMount } from 'svelte'

	let files = $state(browser ? new DataTransfer().files : (null! as FileList))
	let fileInput = $state<HTMLInputElement>()
	let availableStorage = $state<number>()
	let copying = $state(false)
	let creating = $state(false)
	let storageBlocked = $state(false)
	let previewDialog = $state<ReturnType<typeof PreviewDialog>>()
	let titleSuggestions = $state<MetadataSuggestion[]>([])
	let artistSuggestions = $state<MetadataSuggestion[]>([])
	let searchSuggestions = $state<MetadataSuggestion[]>([])
	const allSuggestions = $derived(
		combineSuggestions(titleSuggestions, artistSuggestions, searchSuggestions),
	)
	let downloadName = $state('')
	let downloadUrl = $state('')
	let downloadBusy = $state(false)
	let searching = $state(false)
	let downloadStatus = $state('')
	let downloadError = $state('')
	let searchResults = $state<DownloadSearchResult[]>([])
	let addServerOpen = $state(false)
	let serverDialogTab = $state<'add' | 'edit'>('add')
	let registry = $state(loadServiceRegistry())
	let serverId = $state('')
	let aborter: AbortController | null = null

	$effect(() => {
		if (!serverId && registry.servers.length)
			serverId =
				registry.serviceDefaults.download ?? registry.defaultServerId ?? registry.servers[0].id
	})
	onMount(async () => {
		storageBlocked = !(await opfsAvailable())
	})
	onMount(() => {
		window.addEventListener('focus', refreshServers)
		return () => window.removeEventListener('focus', refreshServers)
	})
	onDestroy(() => aborter?.abort())

	function refreshServers() {
		registry = loadServiceRegistry()
		if (!registry.servers.some((server) => server.id === serverId))
			serverId =
				registry.serviceDefaults.download ??
				registry.defaultServerId ??
				registry.servers[0]?.id ??
				''
	}

	async function storeFile(file: File) {
		const opfsFile = newTempOpfsFile(file)
		if (opfsFile.kind === 'audio') {
			let metadata: { title?: string; artist?: string } = {}
			try {
				const parsed = await parseBlob(file, { skipCovers: true })
				metadata = { title: parsed.common.title, artist: parsed.common.artist }
			} catch {
				// The filename remains available when the file has no readable tags.
			}
			const suggestions = metadataSuggestions(file.name, metadata)
			titleSuggestions = suggestions.titles
			artistSuggestions = suggestions.artists
		}
		const opfs = await navigator.storage.getDirectory()
		const handle = await opfs.getFileHandle(opfsFile.path, { create: true })
		const writable = await handle.createWritable()
		await writable.write(file)
		await writable.close()
		$tempOpfsFiles[opfsFile.id] = opfsFile
	}

	async function searchMusic() {
		const server = registry.servers.find((entry) => entry.id === serverId)
		if (!server || !downloadName.trim()) {
			downloadError = t(
				'Informe a busca e selecione um servidor.',
				'Enter a search and select a server.',
			)
			return
		}
		downloadBusy = true
		searching = true
		downloadError = ''
		downloadStatus = t('Buscando músicas…', 'Searching for music…')
		searchResults = []
		try {
			searchResults = await searchSources(server, downloadName.trim())
			downloadStatus = searchResults.length
				? ''
				: t('Nenhum resultado encontrado.', 'No results found.')
		} catch (error) {
			downloadStatus = ''
			downloadError = error instanceof Error ? error.message : String(error)
		} finally {
			downloadBusy = false
			searching = false
		}
	}

	async function downloadMusic(url: string, result?: DownloadSearchResult) {
		if (downloadBusy || copying || creating) return
		try {
			const parsed = new URL(url)
			if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error()
		} catch {
			downloadError = t('Informe uma URL HTTP ou HTTPS válida.', 'Enter a valid HTTP or HTTPS URL.')
			return
		}
		downloadBusy = true
		downloadError = ''
		downloadStatus = t('Baixando áudio…', 'Downloading audio…')
		aborter = new AbortController()
		try {
			let audio: File | null = null
			try {
				const response = await fetch(url, { mode: 'cors', signal: aborter.signal })
				if (response.ok) {
					const blob = await response.blob()
					if (blob.size && blob.type.toLowerCase().startsWith('audio/')) {
						const name = decodeURIComponent(new URL(url).pathname.split('/').pop() || 'audio')
						audio = new File([blob], name, { type: blob.type })
					}
				}
			} catch (error) {
				if (aborter.signal.aborted) throw error
			}
			if (!audio) {
				const server = registry.servers.find((entry) => entry.id === serverId)
				if (!server)
					throw new Error(
						t(
							'Esta fonte exige um servidor de download configurado.',
							'This source requires a configured download server.',
						),
					)
				const created = await createJob(server, { service: 'download', params: { url } })
				const job = await pollJob(server, created.jobId, {
					signal: aborter.signal,
					onUpdate: (update) => {
						downloadStatus = `${t('Download:', 'Download:')} ${update.state}${update.progress != null ? ` ${Math.round(update.progress * 100)}%` : ''}`
					},
				})
				if (job.state !== 'done') throw new Error(job.error || job.state)
				if (!job.files?.some((file) => file.name === 'audio.wav'))
					throw new Error(t('O servidor não retornou o áudio.', 'The server did not return audio.'))
				const blob = await fetchJobFile(server, job.id, 'audio.wav')
				audio = new File(
					[blob],
					`${(result?.title || 'musica').replace(/[\\/:*?"<>|]/g, '').slice(0, 120) || 'musica'}.wav`,
					{ type: 'audio/wav' },
				)
			}
			await storeFile(audio)
			searchSuggestions = [
				...(result?.title ? [{ value: result.title, source: 'search' as const }] : []),
				...(result?.channel ? [{ value: result.channel, source: 'search' as const }] : []),
			]
			searchResults = []
			downloadStatus = t(
				'Áudio adicionado. Confira as sugestões acima; o canal pode não ser o artista.',
				'Audio added. Review the suggestions above; the channel may not be the artist.',
			)
		} catch (error) {
			downloadError = error instanceof Error ? error.message : String(error)
			downloadStatus = ''
		} finally {
			downloadBusy = false
			aborter = null
		}
	}

	$effect(() => {
		async function checkStorage() {
			const estimate = await navigator.storage.estimate()
			const available = estimate.quota! - estimate.usage!
			availableStorage = available
		}

		files

		checkStorage()
	})

	function formatBytes(bytes: number) {
		if (bytes === 0) return '0 B'
		const k = 1024
		const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
		const i = Math.floor(Math.log(bytes) / Math.log(k))
		return parseFloat((bytes / k ** i).toFixed(2)) + ' ' + sizes[i]
	}

	$effect(() => {
		if (!files.length) return

		async function copy() {
			copying = true
			const skipped = []

			try {
				for (const file of files) {
					if (
						!file.type.startsWith('audio/') &&
						!file.type.startsWith('video/') &&
						!file.type.startsWith('image/')
					) {
						skipped.push(file.name)
						continue
					}

					await storeFile(file)
					if (file.type.startsWith('audio/')) searchSuggestions = []
				}
			} catch (error) {
				toast.error(error instanceof Error ? error.message : String(error))
			} finally {
				copying = false
			}

			if (skipped.length) {
				toast.error(`Skipped unsupported files: ${skipped.join(', ')}`)
			}
		}

		copy()
	})

	async function createNewProject(withWizard = false) {
		if (
			storageBlocked ||
			!canCreateProject(
				newProjectData.title,
				newProjectData.artist,
				copying || downloadBusy || creating,
			)
		)
			return
		creating = true
		try {
			const projectId = generateProjectId()
			const tempFiles = Object.values($tempOpfsFiles)

			// Build initial layers and audio entries
			const layers: BackgroundLayer[] = []
			const audio: AudioEntry[] = []

			for (const tf of tempFiles) {
				if (tf.kind === 'audio') {
					audio.push({ kind: 'audio', path: tf.path, name: tf.name, volume: 1, enabled: true })
				} else if (tf.kind === 'video') {
					layers.push({
						kind: 'video',
						path: tf.path,
						name: tf.name,
						volume: 0,
						enabled: true,
						opacity: 1,
						startTime: 0,
					})
				} else if (tf.kind === 'image') {
					layers.push({
						kind: 'image',
						path: tf.path,
						name: tf.name,
						enabled: true,
						opacity: 1,
						scale: 1,
						x: 0,
						y: 0,
						rotation: 0,
					})
				}
			}

			// Add default background color layer if no video layer
			if (!layers.some((l) => l.kind === 'video')) {
				layers.unshift({ ...defaultColorLayer })
			}

			const project: Project = {
				metadata: {
					title: newProjectData.title,
					artist: newProjectData.artist,
					creator: newProjectData.creator,
					parodyTitle: newProjectData.parodyTitle.trim() || undefined,
					parodyArtist: newProjectData.parodyArtist.trim() || undefined,
				},
				layers,
				audio,
				overlay: { ...defaultOverlay },
				style: { ...defaultStyle },
				lyrics: '',
				parodyLyrics: '',
				activeLyrics: 'original',
				timing: [],
				textElements: [],
				interludes: [],
				countdowns: [],
				tempo: { ...defaultTempo },
			}

			// Create project in OPFS
			await createProject(projectId, project)

			// Move temp media files into project directory
			await moveTempMediaToProject(projectId, tempFiles)

			// Clean up wizard state
			tempOpfsFiles.set({})
			newProjectData.title = ''
			newProjectData.artist = ''
			newProjectData.creator = ''
			newProjectData.parodyTitle = ''
			newProjectData.parodyArtist = ''
			setLastOpenedProject(projectId)
			if (withWizard) {
				try {
					saveWizard(projectId, { step: 0, open: true })
				} catch {
					toast.error(
						t(
							'Não foi possível salvar o progresso do assistente.',
							'Could not save wizard progress.',
						),
					)
				}
			}

			// Navigate to editor
			await goto(resolve('/editor'))
		} catch (e) {
			console.error('Failed to create project:', e)
			toast.error(
				t('Falha ao criar o projeto.', 'Failed to create project.') +
					` ${e instanceof Error ? e.message : String(e)}`,
			)
		} finally {
			creating = false
		}
	}
</script>

<section class="mb-2 space-y-1 text-pretty">
	<StorageBlockedBanner />
	<h1 class="text-3xl font-semibold text-zinc-50">{t('Novo projeto', 'New project')}</h1>

	<div class="space-y-3 py-4">
		<label class="flex flex-col gap-1">
			<span>{t('Título da música', 'Song title')}</span>
			<input
				class="rounded bg-zinc-800 px-4 py-2 outline outline-zinc-600 focus:outline-blue-400"
				bind:value={newProjectData.title}
			/>
		</label>
		{#if allSuggestions.length}
			<div class="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
				<span>{t('Sugestões:', 'Suggestions:')}</span>
				{#each allSuggestions as suggestion (suggestion.value)}
					<button
						type="button"
						class="rounded-full border border-sky-800 bg-sky-950/40 px-2 py-1 text-sky-200 hover:bg-sky-900"
						onclick={() => (newProjectData.title = suggestion.value)}
					>
						{suggestion.value}
						<span class="text-sky-400"
							>· {suggestion.source === 'metadata'
								? t('metadados', 'metadata')
								: suggestion.source === 'search'
									? t('busca', 'search')
									: t('arquivo', 'filename')}</span
						>
					</button>
				{/each}
			</div>
		{/if}
		<label class="flex flex-col gap-1">
			<span>{t('Artista', 'Artist')}</span>
			<input
				class="rounded bg-zinc-800 px-4 py-2 outline outline-zinc-600 focus:outline-blue-400"
				bind:value={newProjectData.artist}
			/>
		</label>
		{#if allSuggestions.length}
			<div class="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
				<span>{t('Sugestões:', 'Suggestions:')}</span>
				{#each allSuggestions as suggestion (suggestion.value)}
					<button
						type="button"
						class="rounded-full border border-sky-800 bg-sky-950/40 px-2 py-1 text-sky-200 hover:bg-sky-900"
						onclick={() => (newProjectData.artist = suggestion.value)}
					>
						{suggestion.value}
						<span class="text-sky-400"
							>· {suggestion.source === 'metadata'
								? t('metadados', 'metadata')
								: suggestion.source === 'search'
									? t('busca', 'search')
									: t('arquivo', 'filename')}</span
						>
					</button>
				{/each}
			</div>
		{/if}
		<details class="rounded border border-zinc-700 bg-zinc-900 p-3">
			<summary class="cursor-pointer text-sm font-medium"
				>{t('Campos adicionais (paródia)', 'Additional fields (parody)')}</summary
			>
			<div class="mt-3 space-y-3">
				<label class="flex flex-col gap-1">
					<span>{t('Nome da paródia (opcional)', 'Parody title (optional)')}</span>
					<input
						class="rounded bg-zinc-800 px-4 py-2 outline outline-zinc-600 focus:outline-blue-400"
						bind:value={newProjectData.parodyTitle}
					/>
				</label>
				<label class="flex flex-col gap-1">
					<span>{t('Parodeador(a) (opcional)', 'Parody author (optional)')}</span>
					<input
						class="rounded bg-zinc-800 px-4 py-2 outline outline-zinc-600 focus:outline-blue-400"
						bind:value={newProjectData.parodyArtist}
					/>
				</label>
				<label class="flex flex-col gap-1">
					<span>{t('Criador(a) do projeto (opcional)', 'Project creator (optional)')}</span>
					<input
						class="rounded bg-zinc-800 px-4 py-2 outline outline-zinc-600 focus:outline-blue-400"
						bind:value={newProjectData.creator}
					/>
				</label>
			</div>
		</details>
	</div>

	<div class="mt-4">
		<p class="mb-2 text-sm text-zinc-400">
			{t(
				'A mídia é opcional: adicione um arquivo agora ou depois no editor.',
				'Media is optional: add a file now or later in the editor.',
			)}
		</p>
		<input
			type="file"
			accept="audio/*,video/*,image/*"
			class="hidden"
			bind:files
			bind:this={fileInput}
		/>
		<Button onclick={() => fileInput?.click()} disabled={copying || creating || downloadBusy}>
			<PlusIcon class="size-5" weight="bold" />
			{t('Adicionar arquivo', 'Add file')}
		</Button>
	</div>

	<details class="my-4 rounded border border-zinc-700 bg-zinc-900 p-3">
		<summary class="cursor-pointer font-medium"
			>{t('Buscar ou baixar música', 'Search or download music')}</summary
		>
		<div class="mt-3 space-y-3 text-sm">
			<p class="text-xs text-amber-300">
				{t(
					'Use somente fontes autorizadas. A busca por nome e algumas URLs exigem o servidor local.',
					'Use authorized sources only. Name searches and some URLs require the local server.',
				)}
			</p>
			<label class="block space-y-1"
				><span>{t('Nome e artista', 'Song and artist')}</span>
				<input
					class="w-full rounded bg-zinc-800 px-3 py-2"
					bind:value={downloadName}
					placeholder={t('Nome da música e artista', 'Song title and artist')}
				/>
			</label>
			<label class="block space-y-1"
				><span>{t('URL (opcional)', 'URL (optional)')}</span>
				<input
					class="w-full rounded bg-zinc-800 px-3 py-2"
					bind:value={downloadUrl}
					type="url"
					placeholder="https://…"
				/>
			</label>
			{#if safeExternalUrl(downloadUrl)}
				<a
					class="inline-block text-xs text-sky-300 underline hover:text-sky-100"
					href={safeExternalUrl(downloadUrl) ?? undefined}
					target="_blank"
					rel="noopener noreferrer"
				>
					{t('Abrir fonte original', 'Open original source')} ↗
				</a>
			{/if}
			<label class="block space-y-1"
				><span>{t('Servidor de download', 'Download server')}</span>
				<select
					class="w-full rounded bg-zinc-800 px-3 py-2"
					value={serverId}
					onchange={(e) => {
						const value = e.currentTarget.value
						if (value === '__add__') {
							serverDialogTab = 'add'
							addServerOpen = true
							e.currentTarget.value = serverId
							return
						}
						serverId = value
					}}
				>
					<option value="">{t('Nenhum servidor', 'No server')}</option>
					{#each registry.servers as server (server.id)}<option value={server.id}
							>{server.name}</option
						>{/each}
					<option value="__add__">+ {t('Adicionar servidor…', 'Add server…')}</option>
				</select>
			</label>
			<div class="flex flex-wrap gap-3 text-xs">
				<button
					type="button"
					class="text-sky-300 hover:underline"
					onclick={() => {
						serverDialogTab = 'edit'
						addServerOpen = true
					}}
				>
					{t('Editar servidores', 'Edit servers')}
				</button>
				<a
					class="text-zinc-400 underline hover:text-zinc-200"
					href="/install"
					target="_blank"
					rel="noopener noreferrer"
				>
					{t('Como instalar o servidor?', 'How to install the server?')}
				</a>
			</div>
			{#if addServerOpen}<AddServerDialog
					open
					initialTab={serverDialogTab}
					onclose={() => (addServerOpen = false)}
					onchanged={refreshServers}
					onadded={(id) => {
						refreshServers()
						serverId = id
					}}
				/>{/if}
			<div class="flex flex-wrap gap-2">
				<button
					type="button"
					class="inline-flex items-center gap-2 rounded bg-zinc-700 px-3 py-2 disabled:opacity-50"
					disabled={downloadBusy || copying || creating || !downloadName.trim()}
					onclick={searchMusic}
					>{#if searching}<span
							aria-hidden="true"
							class="size-4 animate-spin rounded-full border-2 border-zinc-500 border-t-white"
						></span>{/if}
					{searching ? t('Buscando…', 'Searching…') : t('Buscar', 'Search')}</button
				>
				<button
					type="button"
					class="rounded bg-zinc-700 px-3 py-2 disabled:opacity-50"
					disabled={downloadBusy || copying || creating || !downloadUrl.trim()}
					onclick={() => downloadMusic(downloadUrl)}>{t('Baixar URL', 'Download URL')}</button
				>
			</div>
			{#each searchResults as result, index (index)}
				<div class="flex items-center rounded border border-zinc-700 hover:bg-zinc-800">
					<button
						type="button"
						class="min-w-0 flex-1 p-2 text-left disabled:opacity-50"
						disabled={downloadBusy}
						onclick={() => downloadMusic(result.url, result)}
					>
						<span class="block">{result.title}</span><span class="text-xs text-zinc-400"
							>{result.channel ?? ''}</span
						>
					</button>
					{#if safeExternalUrl(result.url)}
						<a
							class="mr-2 shrink-0 rounded p-2 text-zinc-400 hover:bg-zinc-700 hover:text-sky-200"
							href={safeExternalUrl(result.url) ?? undefined}
							target="_blank"
							rel="noopener noreferrer"
							title={t('Abrir fonte original', 'Open original source')}
							aria-label={t(
								`Abrir fonte original: ${result.title}`,
								`Open original source: ${result.title}`,
							)}
						>
							<ArrowSquareOutIcon class="size-4" aria-hidden="true" />
						</a>
					{/if}
				</div>
			{/each}
			{#if downloadStatus}<p role="status" class="text-xs text-sky-300">{downloadStatus}</p>{/if}
			{#if downloadError}<p role="alert" class="text-xs text-red-300">{downloadError}</p>{/if}
		</div>
	</details>

	{#if availableStorage == null}
		<p>{t('Verificando armazenamento disponível...', 'Checking available storage...')}</p>
	{:else}
		<p>
			{t('Armazenamento disponível estimado:', 'Estimated available storage:')}
			{formatBytes(availableStorage)}
		</p>
	{/if}

	{#if copying}
		<p>{t('Copiando arquivos para o armazenamento...', 'Copying files to storage...')}</p>
	{/if}
</section>

<section>
	{#each Object.values($tempOpfsFiles) as file, i (file.id)}
		<button
			class={[
				'flex w-full cursor-pointer items-center gap-3 border-t px-4 py-2 text-left transition-colors duration-75 hover:bg-zinc-800 active:brightness-90',
				i > 0 ? 'border-zinc-700' : 'border-transparent',
			]}
			onclick={() => previewDialog?.open(file)}
		>
			{#if file.kind === 'audio'}
				<MusicNotesIcon class="size-8" weight="light" />
			{:else if file.kind === 'video'}
				<VideoIcon class="size-8" weight="light" />
			{:else if file.kind === 'image'}
				<ImageIcon class="size-8" weight="light" />
			{/if}
			<div class="flex flex-col">
				<p class="font-medium">{file.name}</p>
				<p class="text-sm text-zinc-400">{formatBytes(file.size)}</p>
			</div>
			<div class="grow"></div>
			<!--
			<button
				class="cursor-pointer text-zinc-400 transition-colors duration-75 hover:text-red-400"
				onclick={() => removeOpfsFile(file.id)}
			>
				<XIcon class="size-5" />
			</button> -->
		</button>
	{/each}
</section>

<PreviewDialog bind:this={previewDialog} />

<Button
	primary
	class="mt-2"
	disabled={storageBlocked ||
		!canCreateProject(
			newProjectData.title,
			newProjectData.artist,
			copying || downloadBusy || creating,
		)}
	onclick={() => createNewProject(false)}
>
	{creating ? t('Criando...', 'Creating...') : t('Criar e abrir editor', 'Create and open editor')}
	<ArrowRightIcon class="size-5" weight="bold" />
</Button>
<Button
	class="mt-2"
	disabled={storageBlocked ||
		!canCreateProject(
			newProjectData.title,
			newProjectData.artist,
			copying || downloadBusy || creating,
		)}
	onclick={() => createNewProject(true)}
>
	{t('Continuar com assistente', 'Continue with wizard')}
	<ArrowRightIcon class="size-5" weight="bold" />
</Button>
