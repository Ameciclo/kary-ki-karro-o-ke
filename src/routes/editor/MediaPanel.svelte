<script lang="ts">
	import { appSettings } from './state.svelte'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	import ArrowDownIcon from 'phosphor-svelte/lib/ArrowDownIcon'
	import ArrowUpIcon from 'phosphor-svelte/lib/ArrowUpIcon'
	import CaretDownIcon from 'phosphor-svelte/lib/CaretDownIcon'
	import CaretRightIcon from 'phosphor-svelte/lib/CaretRightIcon'
	import EyeIcon from 'phosphor-svelte/lib/EyeIcon'
	import EyeSlashIcon from 'phosphor-svelte/lib/EyeSlashIcon'
	import ImageIcon from 'phosphor-svelte/lib/ImageIcon'
	import MusicNotesIcon from 'phosphor-svelte/lib/MusicNotesIcon'
	import PlusIcon from 'phosphor-svelte/lib/PlusIcon'
	import PlayIcon from 'phosphor-svelte/lib/PlayIcon'
	import SparkleIcon from 'phosphor-svelte/lib/SparkleIcon'
	import StopIcon from 'phosphor-svelte/lib/StopIcon'
	import TrashIcon from 'phosphor-svelte/lib/TrashIcon'
	import VideoIcon from 'phosphor-svelte/lib/VideoIcon'
	import toast from 'svelte-french-toast'
	import {
		defaultAnimationLayer,
		defaultColorLayer,
		defaultGradientLayer,
	} from '$lib/kary/defaults'
	import { backgroundCatalogue } from '$lib/kary/render/backgrounds'
	import type { AnimationTheme, BackgroundLayer } from '$lib/kary/kary'
	import {
		addMediaFile,
		editorState,
		markDirty,
		moveLayer,
		removeAnimationSvg,
		removeAudio,
		removeLayer,
		setAnimationSvg,
		toggleAudioEnabled,
		toggleLayerEnabled,
	} from './state.svelte'

	let fileInput = $state<HTMLInputElement>()
	let previewUrl = $state<string | null>(null)
	let previewType = $state<'audio' | 'video' | null>(null)
	let previewKey = $state<string | null>(null)
	let audioPreview = $state<HTMLAudioElement>()
	let videoPreview = $state<HTMLVideoElement>()
	let uploading = $state(false)

	// Drag-and-drop state
	let dragIndex = $state<number | null>(null)

	function formatBytes(bytes: number): string {
		if (bytes === 0) return '0 B'
		const k = 1024
		const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
		const i = Math.floor(Math.log(bytes) / Math.log(k))
		return parseFloat((bytes / k ** i).toFixed(2)) + ' ' + sizes[i]
	}

	function getFileSize(path: string): number | null {
		const file = editorState.mediaFiles.get(path)
		return file ? file.size : null
	}

	function togglePreview(key: string, path: string, type: 'audio' | 'video') {
		if (previewKey === key) {
			stopPreview()
			return
		}

		stopPreview()

		const file = editorState.mediaFiles.get(path)
		if (!file) return

		previewUrl = URL.createObjectURL(file)
		previewType = type
		previewKey = key
	}

	function stopPreview() {
		if (previewUrl) URL.revokeObjectURL(previewUrl)
		if (audioPreview) {
			audioPreview.pause()
			audioPreview.src = ''
		}
		if (videoPreview) {
			videoPreview.pause()
			videoPreview.src = ''
		}
		previewUrl = null
		previewType = null
		previewKey = null
	}

	async function handleFiles(fileList: FileList) {
		uploading = true
		const skipped: string[] = []

		for (const file of fileList) {
			if (
				!file.type.startsWith('audio/') &&
				!file.type.startsWith('video/') &&
				!file.type.startsWith('image/')
			) {
				skipped.push(file.name)
				continue
			}
			await addMediaFile(file)
		}

		uploading = false

		if (skipped.length) {
			toast.error(
				t(
					`Arquivos não suportados ignorados: ${skipped.join(', ')}`,
					t(
						`Arquivos não suportados ignorados: ${skipped.join(', ')}`,
						`Skipped unsupported files: ${skipped.join(', ')}`,
					),
				),
			)
		}
	}

	function addColorLayer() {
		if (!editorState.project) return
		editorState.project.layers.push({ ...defaultColorLayer })
		markDirty()
	}

	function addGradientLayer() {
		if (!editorState.project) return
		editorState.project.layers.push({ ...defaultGradientLayer })
		markDirty()
	}

	function addAnimationLayer() {
		if (!editorState.project) return
		// A fresh seed every time, so two animation layers differ by default.
		editorState.project.layers.push({
			...defaultAnimationLayer,
			seed: Math.floor(Math.random() * 1_000_000),
		})
		markDirty()
	}

	function handleDragStart(index: number) {
		dragIndex = index
	}

	function handleDragOver(e: DragEvent, index: number) {
		e.preventDefault()
		if (dragIndex === null || dragIndex === index) return
		moveLayer(dragIndex, index)
		dragIndex = index
	}

	function handleDragEnd() {
		dragIndex = null
	}

	function layerLabel(layer: BackgroundLayer): string {
		switch (layer.kind) {
			case 'color':
				return t('Cor', 'Color')
			case 'gradient':
				return t('Gradiente', 'Gradient')
			case 'video':
				return layer.name || t('Vídeo', 'Video')
			case 'image':
				return layer.name || t('Imagem', 'Image')
			case 'animation':
				return t('Animação', 'Animation')
		}
	}

	let collapsed = $state<Set<number>>(new Set())

	function toggleCollapse(i: number) {
		const next = new Set(collapsed)
		if (next.has(i)) next.delete(i)
		else next.add(i)
		collapsed = next
	}

	function isCollapsed(i: number): boolean {
		return collapsed.has(i)
	}
</script>

<div class="p-4">
	{#if editorState.project}
		<div class="space-y-4">
			<!-- ============================================================ -->
			<!-- Background Layers -->
			<!-- ============================================================ -->
			<fieldset class="space-y-2">
				<legend class="text-sm font-medium text-zinc-300">{t('Camadas', 'Layers')}</legend>
				<p class="text-xs text-zinc-500">
					{t('Composição de baixo para cima', 'Bottom-to-top compositing order')}
				</p>

				{#each editorState.project.layers as layer, i (i)}
					{@const size = 'path' in layer && getFileSize(layer.path)}

					<div
						class="rounded bg-zinc-800 px-3 py-2 {'enabled' in layer && !layer.enabled
							? 'opacity-50'
							: ''}"
					>
						<!-- Layer header row -->
						<div class="flex items-center gap-2">
							<button
								class="cursor-pointer rounded p-0.5 text-zinc-500 transition-colors hover:bg-zinc-700 hover:text-zinc-200"
								title={isCollapsed(i) ? t('Expandir camada', 'Expand layer') : t('Recolher camada', 'Collapse layer')}
								onclick={() => toggleCollapse(i)}
							>
								{#if isCollapsed(i)}
									<CaretRightIcon class="size-4" weight="bold" />
								{:else}
									<CaretDownIcon class="size-4" weight="bold" />
								{/if}
							</button>
							{#if layer.kind === 'color'}
								<div
									class="size-5 shrink-0 rounded border border-zinc-600"
									style="background-color: {layer.color}"
								></div>
							{:else if layer.kind === 'gradient'}
								<div
									class="size-5 shrink-0 rounded border border-zinc-600"
									style="background: linear-gradient({layer.direction}deg, {layer.color1}, {layer.color2})"
								></div>
							{:else if layer.kind === 'video'}
								<VideoIcon class="size-5 shrink-0 text-zinc-400" weight="bold" />
							{:else if layer.kind === 'image'}
								<ImageIcon class="size-5 shrink-0 text-zinc-400" weight="bold" />
							{:else if layer.kind === 'animation'}
								<SparkleIcon class="size-5 shrink-0 text-zinc-400" weight="bold" />
							{/if}

							<div class="min-w-0 flex-1">
								<p class="truncate text-sm text-zinc-200">{layerLabel(layer)}</p>
								{#if typeof size === 'number'}
									<p class="text-xs text-zinc-500">{formatBytes(size)}</p>
								{/if}
							</div>

							<div class="flex shrink-0 items-center gap-1">
								<!-- Move up -->
								{#if i > 0}
									<button
										class="cursor-pointer rounded p-1 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-zinc-200"
										title={t('Mover para cima', 'Move up')}
										onclick={() => moveLayer(i, i - 1)}
									>
										<ArrowUpIcon class="size-4" weight="bold" />
									</button>
								{/if}
								<!-- Move down -->
								{#if i < editorState.project!.layers.length - 1}
									<button
										class="cursor-pointer rounded p-1 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-zinc-200"
										title={t('Mover para baixo', 'Move down')}
										onclick={() => moveLayer(i, i + 1)}
									>
										<ArrowDownIcon class="size-4" weight="bold" />
									</button>
								{/if}
								<!-- Enable/disable for video/image layers -->
								{#if 'enabled' in layer}
									<button
										class="cursor-pointer rounded p-1 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-zinc-200"
										title={layer.enabled ? t('Desativar', 'Disable') : t('Ativar', 'Enable')}
										onclick={() => toggleLayerEnabled(i)}
									>
										{#if layer.enabled}
											<EyeIcon class="size-4" weight="bold" />
										{:else}
											<EyeSlashIcon class="size-4" weight="bold" />
										{/if}
									</button>
								{/if}
								<!-- Preview for video -->
								{#if layer.kind === 'video'}
									<button
										class="cursor-pointer rounded p-1 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-zinc-200"
										title={previewKey === `layer-${i}`
											? t('Parar prévia', 'Stop preview')
											: t('Prévia', 'Preview')}
										onclick={() => togglePreview(`layer-${i}`, layer.path, 'video')}
									>
										{#if previewKey === `layer-${i}`}
											<StopIcon class="size-4" weight="bold" />
										{:else}
											<PlayIcon class="size-4" weight="bold" />
										{/if}
									</button>
								{/if}
								<!-- Remove -->
								<button
									class="cursor-pointer rounded p-1 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-red-400"
									title={t('Remover camada', 'Remove layer')}
									onclick={() => {
										if (previewKey === `layer-${i}`) stopPreview()
										removeLayer(i)
									}}
								>
									<TrashIcon class="size-4" weight="bold" />
								</button>
							</div>
						</div>

						<!-- Layer-specific controls -->
						{#if !isCollapsed(i)}
						<div class="mt-2 space-y-2">
							{#if layer.kind === 'color'}
								<!-- Color picker -->
								<label class="flex items-center gap-2">
									<span class="w-16 text-xs text-zinc-400">{t('Cor', 'Color')}</span>
									<input
										type="color"
										class="h-7 w-7 shrink-0 cursor-pointer rounded border border-zinc-600 bg-zinc-800"
										value={layer.color}
										oninput={(e) => {
											layer.color = e.currentTarget.value
											markDirty()
										}}
									/>
									<input
										type="text"
										class="block w-full rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
										value={layer.color}
										oninput={(e) => {
											layer.color = e.currentTarget.value
											markDirty()
										}}
									/>
								</label>
								<!-- Backdrop blur -->
								<label class="flex items-center gap-2">
									<span class="w-16 text-xs text-zinc-400">{t('Blur', 'Blur')}</span>
									<input
										type="range"
										min="0"
										max="50"
										step="1"
										class="flex-1"
										value={layer.backdropBlur}
										oninput={(e) => {
											layer.backdropBlur = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
									<input
										type="number"
										min="0"
										max="50"
										step="1"
										class="w-14 rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
										value={layer.backdropBlur}
										oninput={(e) => {
											layer.backdropBlur = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
								</label>
								{#if layer.backdropBlur > 0}
									<!-- Backdrop blur mask mode -->
									<label class="flex items-center gap-2">
										<span class="w-16 text-xs text-zinc-400">{t('Área do blur', 'Blur area')}</span>
										<select
											class="flex-1 rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
											value={layer.backdropBlurMode}
											onchange={(e) => {
												layer.backdropBlurMode = e.currentTarget.value as 'alpha' | 'screen'
												markDirty()
											}}
										>
											<option value="alpha">{t('Máscara alfa', 'Alpha mask')}</option>
											<option value="screen">{t('Tela inteira', 'Entire screen')}</option>
										</select>
									</label>
								{/if}
							{:else if layer.kind === 'gradient'}
								<!-- Color 1 -->
								<label class="flex items-center gap-2">
									<span class="w-16 text-xs text-zinc-400">Color 1</span>
									<input
										type="color"
										class="h-7 w-7 shrink-0 cursor-pointer rounded border border-zinc-600 bg-zinc-800"
										value={layer.color1}
										oninput={(e) => {
											layer.color1 = e.currentTarget.value
											markDirty()
										}}
									/>
									<input
										type="text"
										class="block w-full rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
										value={layer.color1}
										oninput={(e) => {
											layer.color1 = e.currentTarget.value
											markDirty()
										}}
									/>
								</label>
								<!-- Color 2 -->
								<label class="flex items-center gap-2">
									<span class="w-16 text-xs text-zinc-400">Color 2</span>
									<input
										type="color"
										class="h-7 w-7 shrink-0 cursor-pointer rounded border border-zinc-600 bg-zinc-800"
										value={layer.color2}
										oninput={(e) => {
											layer.color2 = e.currentTarget.value
											markDirty()
										}}
									/>
									<input
										type="text"
										class="block w-full rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
										value={layer.color2}
										oninput={(e) => {
											layer.color2 = e.currentTarget.value
											markDirty()
										}}
									/>
								</label>
								<!-- Direction -->
								<label class="flex items-center gap-2">
									<span class="w-16 text-xs text-zinc-400">Angle</span>
									<input
										type="range"
										min="0"
										max="360"
										step="1"
										class="flex-1"
										value={layer.direction}
										oninput={(e) => {
											layer.direction = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
									<input
										type="number"
										min="0"
										max="360"
										step="1"
										class="w-14 rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
										value={layer.direction}
										oninput={(e) => {
											layer.direction = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
								</label>
								<!-- Stop positions -->
								<label class="flex items-center gap-2">
									<span class="w-16 text-xs text-zinc-400">Stop 1</span>
									<input
										type="range"
										min="0"
										max="1"
										step="0.01"
										class="flex-1"
										value={layer.stop1}
										oninput={(e) => {
											layer.stop1 = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
									<input
										type="number"
										min="0"
										max="1"
										step="0.01"
										class="w-14 rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
										value={layer.stop1}
										oninput={(e) => {
											layer.stop1 = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
								</label>
								<label class="flex items-center gap-2">
									<span class="w-16 text-xs text-zinc-400">Stop 2</span>
									<input
										type="range"
										min="0"
										max="1"
										step="0.01"
										class="flex-1"
										value={layer.stop2}
										oninput={(e) => {
											layer.stop2 = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
									<input
										type="number"
										min="0"
										max="1"
										step="0.01"
										class="w-14 rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
										value={layer.stop2}
										oninput={(e) => {
											layer.stop2 = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
								</label>
								<!-- Backdrop blur -->
								<label class="flex items-center gap-2">
									<span class="w-16 text-xs text-zinc-400">{t('Blur', 'Blur')}</span>
									<input
										type="range"
										min="0"
										max="50"
										step="1"
										class="flex-1"
										value={layer.backdropBlur}
										oninput={(e) => {
											layer.backdropBlur = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
									<input
										type="number"
										min="0"
										max="50"
										step="1"
										class="w-14 rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
										value={layer.backdropBlur}
										oninput={(e) => {
											layer.backdropBlur = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
								</label>
								{#if layer.backdropBlur > 0}
									<!-- Backdrop blur mask mode -->
									<label class="flex items-center gap-2">
										<span class="w-16 text-xs text-zinc-400">{t('Área do blur', 'Blur area')}</span>
										<select
											class="flex-1 rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
											value={layer.backdropBlurMode}
											onchange={(e) => {
												layer.backdropBlurMode = e.currentTarget.value as 'alpha' | 'screen'
												markDirty()
											}}
										>
											<option value="alpha">{t('Máscara alfa', 'Alpha mask')}</option>
											<option value="screen">{t('Tela inteira', 'Entire screen')}</option>
										</select>
									</label>
								{/if}
							{:else if layer.kind === 'video'}
								<!-- Volume -->
								<label class="flex items-center gap-2">
									<span class="w-16 text-xs text-zinc-400">Volume</span>
									<input
										type="range"
										min="0"
										max="1"
										step="0.01"
										class="flex-1"
										value={layer.volume}
										oninput={(e) => {
											layer.volume = Number(e.currentTarget.value)
											const el = editorState.videoElements.get(layer.path)
											if (el) el.volume = layer.volume
											markDirty()
										}}
									/>
									<input
										type="number"
										min="0"
										max="1"
										step="0.01"
										class="w-14 rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
										value={layer.volume}
										oninput={(e) => {
											layer.volume = Number(e.currentTarget.value)
											const el = editorState.videoElements.get(layer.path)
											if (el) el.volume = layer.volume
											markDirty()
										}}
									/>
								</label>
								<!-- Start time -->
								<label class="flex items-center gap-2">
									<span class="w-16 text-xs text-zinc-400">{t('Tempo inicial', 'Start time')}</span>
									<input
										type="number"
										step="0.0001"
										class="w-20 rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
										value={layer.startTime}
										oninput={(e) => {
											layer.startTime = Number(e.currentTarget.value)
											editorState.videoStartTimes.set(layer.path, layer.startTime)
											markDirty()
										}}
									/>
									<span class="text-xs text-zinc-500">s</span>
								</label>
							{:else if layer.kind === 'image'}
								<!-- Scale -->
								<label class="flex items-center gap-2">
									<span class="w-16 text-xs text-zinc-400">Scale</span>
									<input
										type="range"
										min="0.01"
										max="3"
										step="0.01"
										class="flex-1"
										value={layer.scale}
										oninput={(e) => {
											layer.scale = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
									<input
										type="number"
										min="0.01"
										max="10"
										step="0.01"
										class="w-14 rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
										value={layer.scale}
										oninput={(e) => {
											layer.scale = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
								</label>
								<!-- X offset -->
								<label class="flex items-center gap-2">
									<span class="w-16 text-xs text-zinc-400">X</span>
									<input
										type="range"
										min="-960"
										max="960"
										step="1"
										class="flex-1"
										value={layer.x}
										oninput={(e) => {
											layer.x = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
									<input
										type="number"
										step="1"
										class="w-14 rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
										value={layer.x}
										oninput={(e) => {
											layer.x = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
								</label>
								<!-- Y offset -->
								<label class="flex items-center gap-2">
									<span class="w-16 text-xs text-zinc-400">Y</span>
									<input
										type="range"
										min="-540"
										max="540"
										step="1"
										class="flex-1"
										value={layer.y}
										oninput={(e) => {
											layer.y = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
									<input
										type="number"
										step="1"
										class="w-14 rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
										value={layer.y}
										oninput={(e) => {
											layer.y = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
								</label>
								<!-- Rotation -->
								<label class="flex items-center gap-2">
									<span class="w-16 text-xs text-zinc-400">Rotate</span>
									<input
										type="range"
										min="0"
										max="360"
										step="1"
										class="flex-1"
										value={layer.rotation}
										oninput={(e) => {
											layer.rotation = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
									<input
										type="number"
										min="0"
										max="360"
										step="1"
										class="w-14 rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
										value={layer.rotation}
										oninput={(e) => {
											layer.rotation = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
								</label>
								{@const size = getFileSize(layer.path)}
								{#if size != null}
									<p class="text-xs text-zinc-500">{formatBytes(size)}</p>
								{/if}
							{/if}
							{#if layer.kind === 'animation'}
								<!-- Theme -->
								<label class="flex items-center gap-2">
									<span class="w-16 text-xs text-zinc-400">Tema</span>
									<select
										class="flex-1 rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
										value={layer.theme}
										onchange={(e) => {
											layer.theme = e.currentTarget.value as AnimationTheme
											markDirty()
										}}
									>
										{#each backgroundCatalogue as theme (theme.id)}
											<option value={theme.id}>{theme.label}</option>
										{/each}
									</select>
								</label>
								<!-- Colors -->
								<label class="flex items-center gap-2">
									<span class="w-16 text-xs text-zinc-400">Fundo</span>
									<input
										type="color"
										class="h-7 w-7 shrink-0 cursor-pointer rounded border border-zinc-600 bg-zinc-800"
										value={layer.color1}
										oninput={(e) => {
											layer.color1 = e.currentTarget.value
											markDirty()
										}}
									/>
									<span class="w-16 text-xs text-zinc-400">Detalhe</span>
									<input
										type="color"
										class="h-7 w-7 shrink-0 cursor-pointer rounded border border-zinc-600 bg-zinc-800"
										value={layer.color2}
										oninput={(e) => {
											layer.color2 = e.currentTarget.value
											markDirty()
										}}
									/>
								</label>
								<!-- Speed -->
								<label class="flex items-center gap-2">
									<span class="w-16 text-xs text-zinc-400">Velocidade</span>
									<input
										type="range"
										min="0.25"
										max="3"
										step="0.25"
										class="flex-1"
										value={layer.speed}
										oninput={(e) => {
											layer.speed = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
									<span class="w-10 text-right text-xs text-zinc-400 tabular-nums"
										>{layer.speed}x</span
									>
								</label>
								<!-- Seed -->
								<label class="flex items-center gap-2">
									<span class="w-16 text-xs text-zinc-400">Seed</span>
									<input
										type="number"
										min="0"
										step="1"
										class="w-24 rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
										value={layer.seed}
										oninput={(e) => {
											layer.seed = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
									<button
										class="cursor-pointer rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-300 transition-colors hover:bg-zinc-600"
										title="Gera uma nova variação aleatória do mesmo tema"
										onclick={() => {
											layer.seed = Math.floor(Math.random() * 1_000_000)
											markDirty()
										}}
									>
										Variação
									</button>
									<span class="text-xs text-zinc-500">mesma seed = mesma animação</span>
								</label>

								<!-- Template knobs: quantity, size, intensity, legibility -->
								<label class="flex items-center gap-2">
									<span
										class="w-16 text-xs text-zinc-400"
										title="Quantos elementos móveis o template desenha">Quantidade</span
									>
									<input
										type="range"
										min="3"
										max="40"
										step="1"
										class="flex-1"
										value={layer.count ?? 12}
										oninput={(e) => {
											layer.count = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
									<span class="w-10 text-right text-xs text-zinc-400 tabular-nums"
										>{layer.count ?? 12}</span
									>
								</label>
								<label class="flex items-center gap-2">
									<span class="w-16 text-xs text-zinc-400" title="Tamanho dos elementos"
										>Tamanho</span
									>
									<input
										type="range"
										min="0.5"
										max="2"
										step="0.1"
										class="flex-1"
										value={layer.scale ?? 1}
										oninput={(e) => {
											layer.scale = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
									<span class="w-10 text-right text-xs text-zinc-400 tabular-nums"
										>{(layer.scale ?? 1).toFixed(1)}x</span
									>
								</label>
								<label class="flex items-center gap-2">
									<span
										class="w-16 text-xs text-zinc-400"
										title="Amplitude do movimento e ganho da reatividade ao áudio/letra"
										>Intensidade</span
									>
									<input
										type="range"
										min="0"
										max="1"
										step="0.05"
										class="flex-1"
										value={layer.intensity ?? 0.5}
										oninput={(e) => {
											layer.intensity = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
									<span class="w-10 text-right text-xs text-zinc-400 tabular-nums"
										>{Math.round((layer.intensity ?? 0.5) * 100)}%</span
									>
								</label>
								<label class="flex items-center gap-2">
									<span
										class="w-16 text-xs text-zinc-400"
										title="Véu escuro sobre o fundo para manter a letra legível (contraste)"
										>Legibilidade</span
									>
									<input
										type="range"
										min="0"
										max="1"
										step="0.05"
										class="flex-1"
										value={layer.dim ?? 0.25}
										oninput={(e) => {
											layer.dim = Number(e.currentTarget.value)
											markDirty()
										}}
									/>
									<span class="w-10 text-right text-xs text-zinc-400 tabular-nums"
										>{Math.round((layer.dim ?? 0.25) * 100)}%</span
									>
								</label>

								<!-- Custom hero SVG -->
								<div class="flex items-center gap-2">
									<span
										class="w-16 text-xs text-zinc-400"
										title="Substitui o elemento principal do template (bicicleta, coração...) por um SVG seu"
										>SVG</span
									>
									{#if layer.svgRef}
										<span class="min-w-0 flex-1 truncate text-xs text-zinc-300">
											{editorState.mediaFiles.get(layer.svgRef)?.name ?? layer.svgRef}
										</span>
										<button
											class="cursor-pointer rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-300 transition-colors hover:bg-zinc-600"
											title="Remove o SVG personalizado e volta ao desenho padrão do template"
											onclick={() => removeAnimationSvg(i)}
										>
											Remover
										</button>
									{:else}
										<input
											type="file"
											accept=".svg,image/svg+xml"
											class="min-w-0 flex-1 text-xs text-zinc-400 file:mr-2 file:cursor-pointer file:rounded file:border-0 file:bg-zinc-700 file:px-2 file:py-1 file:text-xs file:text-zinc-200"
											title="SVG com largura/altura definidas no viewBox"
											onchange={(e) => {
												const file = (e.currentTarget as HTMLInputElement).files?.[0]
												if (file) setAnimationSvg(i, file)
											}}
										/>
									{/if}
								</div>
							{/if}

							<!-- Opacity (all layers) -->
							<label class="flex items-center gap-2">
								<span class="w-16 text-xs text-zinc-400">{t('Opacidade', 'Opacity')}</span>
								<input
									type="range"
									min="0"
									max="1"
									step="0.01"
									class="flex-1"
									value={layer.opacity}
									oninput={(e) => {
										layer.opacity = Number(e.currentTarget.value)
										markDirty()
									}}
								/>
								<input
									type="number"
									min="0"
									max="1"
									step="0.01"
									class="w-14 rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
									value={layer.opacity}
									oninput={(e) => {
										layer.opacity = Number(e.currentTarget.value)
										markDirty()
									}}
								/>
							</label>
						</div>
						{/if}
					</div>
				{/each}

				{#if editorState.project.layers.length === 0}
					<p class="text-sm text-zinc-500">
						{t(
							'Nenhuma camada ainda. Adicione um fundo para começar.',
							'No layers. Add a background to get started.',
						)}
					</p>
				{/if}

				<!-- Add layer buttons -->
				<div class="flex gap-2">
					<button
						class="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded bg-zinc-700 px-2 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-600"
						onclick={addColorLayer}
					>
						<PlusIcon class="size-3" weight="bold" />
						Color
					</button>
					<button
						class="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded bg-zinc-700 px-2 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-600"
						onclick={addGradientLayer}
					>
						<PlusIcon class="size-3" weight="bold" />
						Gradient
					</button>
					<button
						class="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded bg-zinc-700 px-2 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-600"
						onclick={addAnimationLayer}
						title="Fundo animado gerado no próprio navegador (aurora, ondas, partículas...) — determinístico, prévia e exportação iguais"
					>
						<PlusIcon class="size-3" weight="bold" />
						Animação
					</button>
				</div>
			</fieldset>

			<!-- ============================================================ -->
			<!-- Audio Tracks -->
			<!-- ============================================================ -->
			<fieldset class="space-y-2">
				<legend class="text-sm font-medium text-zinc-300">{t('Áudio', 'Audio')}</legend>

				{#each editorState.project.audio as entry, i (i)}
					{@const size = getFileSize(entry.path)}
					<div class="rounded bg-zinc-800 px-3 py-2 {!entry.enabled ? 'opacity-50' : ''}">
						<div class="flex items-center gap-2">
							<MusicNotesIcon class="size-5 shrink-0 text-zinc-400" weight="bold" />

							<div class="min-w-0 flex-1">
								<input
									type="text"
									class="w-full truncate rounded bg-transparent px-1 py-0.5 text-sm text-zinc-200 outline-none hover:bg-zinc-700/60 focus:bg-zinc-700 focus:ring-1 focus:ring-zinc-500"
									value={entry.name || ''}
									placeholder={entry.path}
									oninput={(e) => {
										entry.name = e.currentTarget.value
										markDirty(true)
									}}
								/>
								<p class="truncate px-1 text-xs text-zinc-500" title={entry.path}>
									{entry.path}{#if size != null}
										· {formatBytes(size)}{/if}
								</p>
							</div>

							<div class="flex shrink-0 items-center gap-1">
								<!-- Preview -->
								<button
									class="cursor-pointer rounded p-1 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-zinc-200"
									title={previewKey === `audio-${i}`
										? t('Parar prévia', 'Stop preview')
										: t('Prévia', 'Preview')}
									onclick={() => togglePreview(`audio-${i}`, entry.path, 'audio')}
								>
									{#if previewKey === `audio-${i}`}
										<StopIcon class="size-4" weight="bold" />
									{:else}
										<PlayIcon class="size-4" weight="bold" />
									{/if}
								</button>

								<!-- Enable/disable -->
								<button
									class="cursor-pointer rounded p-1 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-zinc-200"
									title={entry.enabled ? 'Disable' : 'Enable'}
									onclick={() => toggleAudioEnabled(i)}
								>
									{#if entry.enabled}
										<EyeIcon class="size-4" weight="bold" />
									{:else}
										<EyeSlashIcon class="size-4" weight="bold" />
									{/if}
								</button>

								<!-- Remove -->
								<button
									class="cursor-pointer rounded p-1 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-red-400"
									title={t('Remover', 'Remove')}
									onclick={() => {
										if (previewKey === `audio-${i}`) stopPreview()
										removeAudio(i)
									}}
								>
									<TrashIcon class="size-4" weight="bold" />
								</button>
							</div>
						</div>

						<!-- Volume slider -->
						<label class="mt-2 flex items-center gap-2">
							<span class="w-16 text-xs text-zinc-400">Volume</span>
							<input
								type="range"
								min="0"
								max="1"
								step="0.01"
								class="flex-1"
								value={entry.volume}
								oninput={(e) => {
									entry.volume = Number(e.currentTarget.value)
									const el = editorState.audioElements.get(entry.path)
									if (el) el.volume = entry.volume
									markDirty()
								}}
							/>
							<input
								type="number"
								min="0"
								max="1"
								step="0.01"
								class="w-14 rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
								value={entry.volume}
								oninput={(e) => {
									entry.volume = Number(e.currentTarget.value)
									const el = editorState.audioElements.get(entry.path)
									if (el) el.volume = entry.volume
									markDirty()
								}}
							/>
						</label>

						<!-- Inline preview player -->
						{#if previewKey === `audio-${i}` && previewUrl}
							<div class="mt-2 rounded border border-zinc-700 bg-zinc-900 p-2">
								<audio bind:this={audioPreview} src={previewUrl} controls class="w-full" autoplay
								></audio>
							</div>
						{/if}
					</div>
				{/each}

				{#if editorState.project.audio.length === 0}
					<p class="text-sm text-zinc-500">{t('Nenhuma faixa de áudio.', 'No audio tracks.')}</p>
				{/if}
			</fieldset>

			<!-- Inline video preview -->
			{#if previewType === 'video' && previewUrl}
				<div class="rounded border border-zinc-700 bg-zinc-900 p-2">
					<video bind:this={videoPreview} src={previewUrl} controls class="w-full rounded" autoplay>
						<track kind="captions" />
					</video>
				</div>
			{/if}

			<!-- Add media file -->
			<input
				type="file"
				accept="audio/*,video/*,image/*"
				multiple
				class="hidden"
				bind:this={fileInput}
				onchange={(e) => {
					const fl = e.currentTarget.files
					if (fl?.length) handleFiles(fl)
					e.currentTarget.value = ''
				}}
			/>

			<button
				class="flex w-full cursor-pointer items-center justify-center gap-2 rounded bg-zinc-700 px-3 py-2 text-sm font-medium text-zinc-200 transition-colors hover:bg-zinc-600 disabled:cursor-not-allowed disabled:opacity-50"
				disabled={uploading}
				onclick={() => fileInput?.click()}
			>
				<PlusIcon class="size-4" weight="bold" />
				{uploading ? 'Uploading...' : 'Add media file'}
			</button>
		</div>
	{:else}
		<p class="text-zinc-500">{t('Nenhum projeto carregado.', 'No project loaded.')}</p>
	{/if}
</div>
