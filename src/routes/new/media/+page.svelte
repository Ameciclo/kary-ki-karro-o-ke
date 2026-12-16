<script lang="ts">
	import { appSettings } from '../../editor/state.svelte'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	import ArrowRightIcon from 'phosphor-svelte/lib/ArrowRightIcon'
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
	import {
		metadataSuggestions,
		type MetadataSuggestion,
	} from '$lib/kary/audio/metadata-suggestions'

	let files = $state(browser ? new DataTransfer().files : (null! as FileList))
	let fileInput = $state<HTMLInputElement>()
	let availableStorage = $state<number>()
	let copying = $state(false)
	let creating = $state(false)
	let previewDialog = $state<ReturnType<typeof PreviewDialog>>()
	let titleSuggestions = $state<MetadataSuggestion[]>([])
	let artistSuggestions = $state<MetadataSuggestion[]>([])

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
			const opfs = await navigator.storage.getDirectory()
			const skipped = []

			for (const file of files) {
				if (
					!file.type.startsWith('audio/') &&
					!file.type.startsWith('video/') &&
					!file.type.startsWith('image/')
				) {
					skipped.push(file.name)
					continue
				}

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
				const handle = await opfs.getFileHandle(opfsFile.path, { create: true })
				const writable = await handle.createWritable()
				await writable.write(file)
				await writable.close()
				$tempOpfsFiles[opfsFile.id] = opfsFile
			}
			copying = false

			if (skipped.length) {
				toast.error(`Skipped unsupported files: ${skipped.join(', ')}`)
			}
		}

		copy()
	})

	async function createNewProject() {
		if (
			copying ||
			creating ||
			!newProjectData.title.trim() ||
			!newProjectData.artist.trim() ||
			!Object.values($tempOpfsFiles).some((file) => file.kind === 'audio')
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

			// Navigate to editor
			await goto(resolve('/editor'))
		} catch (e) {
			console.error('Failed to create project:', e)
			toast.error(t('Falha ao criar o projeto.', 'Failed to create project.'))
		} finally {
			creating = false
		}
	}
</script>

<section class="mb-2 space-y-1 text-pretty">
	<h1 class="text-3xl font-semibold text-zinc-50">{t('Novo projeto', 'New project')}</h1>

	<div class="space-y-3 py-4">
		<label class="flex flex-col gap-1">
			<span>{t('Título da música', 'Song title')}</span>
			<input
				class="rounded bg-zinc-800 px-4 py-2 outline outline-zinc-600 focus:outline-blue-400"
				bind:value={newProjectData.title}
			/>
		</label>
		{#if titleSuggestions.length}
			<div class="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
				<span>{t('Sugestões:', 'Suggestions:')}</span>
				{#each titleSuggestions as suggestion (suggestion.source)}
					<button
						type="button"
						class="rounded-full border border-sky-800 bg-sky-950/40 px-2 py-1 text-sky-200 hover:bg-sky-900"
						onclick={() => (newProjectData.title = suggestion.value)}
					>
						{suggestion.value}
						<span class="text-sky-400"
							>· {suggestion.source === 'metadata'
								? t('metadados', 'metadata')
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
		{#if artistSuggestions.length}
			<div class="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
				<span>{t('Sugestões:', 'Suggestions:')}</span>
				{#each artistSuggestions as suggestion (suggestion.source)}
					<button
						type="button"
						class="rounded-full border border-sky-800 bg-sky-950/40 px-2 py-1 text-sky-200 hover:bg-sky-900"
						onclick={() => (newProjectData.artist = suggestion.value)}
					>
						{suggestion.value} <span class="text-sky-400">· {t('metadados', 'metadata')}</span>
					</button>
				{/each}
			</div>
		{/if}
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

	<p class="text-lg">
		{t(
			'Adicione pelo menos um arquivo de áudio. Clique nas sugestões de título e artista para preencher os campos. Você também pode adicionar imagens ou vídeos.',
			'Add at least one audio file. Click title and artist suggestions to fill the fields. You can also add images or videos.',
		)}
	</p>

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

<input
	type="file"
	accept="audio/*,video/*,image/*"
	class="hidden"
	bind:files
	bind:this={fileInput}
/>

<Button onclick={() => fileInput?.click()} disabled={copying || creating} class="mt-8">
	<PlusIcon class="size-5" weight="bold" />
	{t('Adicionar', 'Add')}
</Button>

<Button
	primary
	class="mt-2"
	disabled={!Object.values($tempOpfsFiles).some((file) => file.kind === 'audio') ||
		!newProjectData.title.trim() ||
		!newProjectData.artist.trim() ||
		copying ||
		creating}
	onclick={createNewProject}
>
	{creating ? t('Criando...', 'Creating...') : t('Criar projeto', 'Create project')}
	<ArrowRightIcon class="size-5" weight="bold" />
</Button>
