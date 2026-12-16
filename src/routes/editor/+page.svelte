<script lang="ts">
	import { goto } from '$app/navigation'
	import { clearLastOpenedProject } from '$lib/kary/storage'
	import ListIcon from 'phosphor-svelte/lib/ListIcon'
	import ExportIcon from 'phosphor-svelte/lib/ExportIcon'
	import DownloadSimpleIcon from 'phosphor-svelte/lib/DownloadSimpleIcon'
	import HouseIcon from 'phosphor-svelte/lib/HouseIcon'
	import XIcon from 'phosphor-svelte/lib/XIcon'
	import toast from 'svelte-french-toast'
	import { onMount } from 'svelte'
	import {
		appSettings,
		closeProject,
		downloadKaryArchive,
		editorState,
		flushSave,
		getUndoHistory,
		jumpToHistory,
		redo,
		saveAppSettings,
		togglePlayback,
		undo,
	} from './state.svelte'
	import LyricsPanel from './LyricsPanel.svelte'
	import MediaPanel from './MediaPanel.svelte'
	import TimingPanel from './TimingPanel.svelte'
	import LyricsModeBar from './LyricsModeBar.svelte'
	import PluginsPanel from './PluginsPanel.svelte'
	import SettingsPanel from './SettingsPanel.svelte'
	import Preview from './Preview.svelte'
	import ProblemsPanel from './ProblemsPanel.svelte'
	import Timeline from './Timeline.svelte'
	import ExportDialog from './ExportDialog.svelte'
	import { resolve } from '$app/paths'
	import { loadWizard } from '$lib/kary/wizard'
	import ProjectWizard from './ProjectWizard.svelte'

	let menuOpen = $state(false)
	let manualSaveInFlight = $state(false)
	let exportDialog = $state<ReturnType<typeof ExportDialog>>()
	let wizardOpen = $state(false)
	let wizardStep = $state(0)

	function isSaveShortcut(event: KeyboardEvent): boolean {
		return (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 's'
	}

	async function handleManualSave() {
		if (manualSaveInFlight || !editorState.projectId || !editorState.project) return

		manualSaveInFlight = true

		try {
			await flushSave()
			toast.success('Project saved.')
		} catch (error) {
			console.error('Failed to save project:', error)
			toast.error('Failed to save project.')
		} finally {
			manualSaveInFlight = false
		}
	}

	/** Whether the focused element accepts text input (inputs, textareas, contenteditable, Monaco). */
	function isTextInputFocused(): boolean {
		const el = document.activeElement
		if (!el) return false
		const tag = el.tagName
		if (tag === 'INPUT' || tag === 'TEXTAREA') return true
		if ((el as HTMLElement).isContentEditable) return true
		// Monaco editor uses a textarea inside .monaco-editor
		if (el.closest('.monaco-editor')) return true
		return false
	}

	onMount(() => {
		const progress = editorState.projectId ? loadWizard(editorState.projectId) : null
		if (progress) {
			wizardStep = progress.step
			wizardOpen = progress.open
		}
		function handleEditorKeydown(event: KeyboardEvent) {
			if (isSaveShortcut(event) && !event.repeat) {
				event.preventDefault()
				void handleManualSave()
				return
			}

			// Undo/Redo (let Monaco handle its own text undo when focused)
			if ((event.ctrlKey || event.metaKey) && !event.altKey && !isTextInputFocused()) {
				const k = event.key.toLowerCase()
				if (k === 'z' && !event.shiftKey) {
					event.preventDefault()
					undo()
					return
				}
				if (k === 'y' || (k === 'z' && event.shiftKey)) {
					event.preventDefault()
					redo()
					return
				}
			}

			// Spacebar to toggle playback (only when not typing and no modal dialog open)
			if (event.key === ' ' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
				if (
					!isTextInputFocused() &&
					!document.querySelector('dialog[open]') &&
					editorState.project
				) {
					event.preventDefault()
					togglePlayback()
				}
			}
		}

		window.addEventListener('keydown', handleEditorKeydown, { capture: true })

		return () => {
			window.removeEventListener('keydown', handleEditorKeydown, { capture: true })
		}
	})

	// --- Horizontal resize (left panel width) ---
	let draggingH = $state(false)

	function startHDrag(e: MouseEvent) {
		e.preventDefault()
		draggingH = true
		document.addEventListener('mousemove', onHDrag)
		document.addEventListener('mouseup', stopHDrag)
	}

	function onHDrag(e: MouseEvent) {
		const clamped = Math.max(240, Math.min(e.clientX, window.innerWidth - 200))
		appSettings.leftPanelWidth = clamped
	}

	function stopHDrag() {
		draggingH = false
		document.removeEventListener('mousemove', onHDrag)
		document.removeEventListener('mouseup', stopHDrag)
		saveAppSettings()
	}

	// --- Vertical resize (timeline height) ---
	let draggingV = $state(false)

	function startVDrag(e: MouseEvent) {
		e.preventDefault()
		draggingV = true
		document.addEventListener('mousemove', onVDrag)
		document.addEventListener('mouseup', stopVDrag)
	}

	function onVDrag(e: MouseEvent) {
		const fromBottom = window.innerHeight - e.clientY
		const clamped = Math.max(80, Math.min(fromBottom, window.innerHeight - 200))
		appSettings.timelineHeight = clamped
	}

	function stopVDrag() {
		draggingV = false
		document.removeEventListener('mousemove', onVDrag)
		document.removeEventListener('mouseup', stopVDrag)
		saveAppSettings()
	}

	// --- Vertical resize (problems panel height) ---
	let draggingP = $state(false)

	function startPDrag(e: MouseEvent) {
		e.preventDefault()
		draggingP = true
		document.addEventListener('mousemove', onPDrag)
		document.addEventListener('mouseup', stopPDrag)
	}

	function onPDrag(e: MouseEvent) {
		const rightPanel = document.getElementById('right-panel')
		if (rightPanel) {
			const rect = rightPanel.getBoundingClientRect()
			const fromBottom = rect.bottom - e.clientY
			// Allow up to 80% of the right panel; leave at least 60px for the preview
			appSettings.problemsPanelHeight = Math.max(60, Math.min(fromBottom, rect.height - 60))
		} else {
			const fromBottom = window.innerHeight - appSettings.timelineHeight - 4 - e.clientY
			appSettings.problemsPanelHeight = Math.max(60, Math.min(fromBottom, window.innerHeight - 260))
		}
	}

	function stopPDrag() {
		draggingP = false
		document.removeEventListener('mousemove', onPDrag)
		document.removeEventListener('mouseup', stopPDrag)
		saveAppSettings()
	}

	async function handleCloseProject() {
		await flushSave()
		closeProject()
		clearLastOpenedProject()
		await goto(resolve('/?home' as '/'))
	}

	const projectTitle = $derived.by(() => {
		const metadata = editorState.project?.metadata
		if (!metadata) return 'Editor'
		if (appSettings.parodyMode && metadata.parodyTitle) {
			return metadata.title ? `${metadata.parodyTitle} (${metadata.title})` : metadata.parodyTitle
		}
		return metadata.title || 'Editor'
	})
</script>

<svelte:head>
	<title>
		{import.meta.env.DEV && '[dev] '}{projectTitle} - kary
	</title>
</svelte:head>

<!-- Block text selection while dragging -->
{#if draggingH || draggingV || draggingP}
	<div class="fixed inset-0 z-9999" style="cursor: {draggingH ? 'col-resize' : 'row-resize'}"></div>
{/if}

<div class="flex min-h-0 flex-1">
	{#if wizardOpen}
		<ProjectWizard
			initialStep={wizardStep}
			onclose={() => {
				wizardOpen = false
				wizardStep = editorState.projectId ? (loadWizard(editorState.projectId)?.step ?? 0) : 0
			}}
		/>
	{/if}
	<!-- Left panel: tabs -->
	<div
		class="flex shrink-0 flex-col border-r border-zinc-700"
		style="width: {appSettings.leftPanelWidth}px"
	>
		<nav class="flex border-b border-zinc-700">
			<!-- Menu dropdown -->
			<div class="relative flex items-center border-l border-zinc-700">
				<button
					class="flex cursor-pointer items-center gap-1 px-3 py-2 text-sm text-zinc-400 transition-colors hover:text-zinc-200"
					onclick={() => (menuOpen = !menuOpen)}
				>
					<ListIcon class="size-4" weight="bold" />
				</button>

				{#if menuOpen}
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div
						class="fixed inset-0 z-40"
						onclick={() => (menuOpen = false)}
						onkeydown={(e) => e.key === 'Escape' && (menuOpen = false)}
					></div>
					<div
						class="absolute top-full left-0 z-50 mt-1 min-w-48 rounded border border-zinc-700 bg-zinc-800 py-1 shadow-lg"
					>
						<button
							class="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-sm text-zinc-300 hover:bg-zinc-700"
							onclick={() => {
								menuOpen = false
								wizardOpen = true
							}}
						>
							{appSettings.language === 'pt' ? 'Assistente de criação' : 'Creation wizard'}
						</button>
						<button
							class="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-sm text-zinc-300 transition-colors hover:bg-zinc-700"
							onclick={() => {
								menuOpen = false
								exportDialog?.open()
							}}
						>
							<ExportIcon class="size-4" />
							{appSettings.language === 'pt' ? 'Exportar vídeo...' : 'Export video...'}
						</button>
						<button
							class="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-sm text-zinc-300 transition-colors hover:bg-zinc-700"
							onclick={() => {
								menuOpen = false
								downloadKaryArchive()
							}}
						>
							<DownloadSimpleIcon class="size-4" />
							{appSettings.language === 'pt' ? 'Salvar como .kary...' : 'Save as .kary...'}
						</button>
						<div class="my-1 border-t border-zinc-700"></div>
						<div class="px-3 py-2 text-xs text-zinc-500">
							{appSettings.language === 'pt' ? 'Idioma' : 'Language'}
						</div>
						<div class="flex gap-2 px-3 pb-2">
							<button
								class="rounded px-2 py-1 text-xs {appSettings.language === 'pt'
									? 'bg-zinc-600 text-white'
									: 'bg-zinc-900 text-zinc-400'}"
								onclick={() => {
									appSettings.language = 'pt'
									saveAppSettings()
								}}>PT-BR</button
							>
							<button
								class="rounded px-2 py-1 text-xs {appSettings.language === 'en'
									? 'bg-zinc-600 text-white'
									: 'bg-zinc-900 text-zinc-400'}"
								onclick={() => {
									appSettings.language = 'en'
									saveAppSettings()
								}}>EN</button
							>
						</div>
						<div class="my-1 border-t border-zinc-700"></div>
						<div class="px-3 py-2 text-xs text-zinc-500">
							{appSettings.language === 'pt' ? 'Histórico (voltar para)' : 'History (go back to)'}
						</div>
						<div class="max-h-48 overflow-auto pb-1">
							{#each getUndoHistory().slice(-12).reverse() as entry, i (entry.ts + '-' + i)}
								{@const realIndex = getUndoHistory().length - 1 - i}
								<button
									class="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-zinc-700"
									onclick={() => {
										jumpToHistory(realIndex)
										menuOpen = false
									}}
								>
									<span class="truncate">{entry.label}</span>
									<span class="shrink-0 text-zinc-500"
										>{new Date(entry.ts).toLocaleTimeString()}</span
									>
								</button>
							{/each}
							{#if getUndoHistory().length === 0}
								<div class="px-3 py-1.5 text-xs text-zinc-500">
									{appSettings.language === 'pt' ? 'Nenhuma alteração ainda' : 'No changes yet'}
								</div>
							{/if}
						</div>
						<div class="my-1 border-t border-zinc-700"></div>
						<button
							class="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-sm text-zinc-300 transition-colors hover:bg-zinc-700"
							onclick={() => {
								menuOpen = false
								handleCloseProject()
							}}
						>
							<HouseIcon class="size-4" />
							{appSettings.language === 'pt' ? 'Início' : 'Home'}
						</button>
					</div>
				{/if}
			</div>

			{#each [{ id: 'lyrics', pt: 'Letra', en: 'Lyrics' }, { id: 'media', pt: 'Mídia', en: 'Media' }, { id: 'timing', pt: 'Sincronia', en: 'Timing' }, { id: 'plugins', pt: 'Plugins', en: 'Plugins' }, { id: 'settings', pt: 'Config.', en: 'Settings' }] as tab (tab.id)}
				<button
					class="flex-1 cursor-pointer px-3 py-2 text-sm font-medium transition-colors {editorState.activeTab ===
					tab.id
						? 'bg-zinc-800 text-zinc-50'
						: 'text-zinc-400 hover:text-zinc-200'}"
					onclick={() => {
						editorState.activeTab = tab.id as typeof editorState.activeTab
					}}
				>
					{appSettings.language === 'pt' ? tab.pt : tab.en}
				</button>
			{/each}
		</nav>

		<LyricsModeBar />

		<div class="min-h-0 flex-1 overflow-y-auto">
			{#if editorState.activeTab === 'lyrics'}
				<LyricsPanel />
			{:else if editorState.activeTab === 'media'}
				<MediaPanel />
			{:else if editorState.activeTab === 'timing'}
				<TimingPanel />
			{:else if editorState.activeTab === 'plugins'}
				<PluginsPanel />
			{:else}
				<SettingsPanel />
			{/if}
		</div>
	</div>

	<!-- Horizontal resize handle -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<div
		class="w-1 shrink-0 cursor-col-resize transition-colors hover:bg-zinc-500 {draggingH
			? 'bg-zinc-500'
			: 'bg-zinc-700'}"
		onmousedown={startHDrag}
		role="separator"
		aria-orientation="vertical"
	></div>

	<!-- Right panel: preview + problems -->
	<div id="right-panel" class="flex min-w-0 flex-1 flex-col">
		<Preview />

		{#if !appSettings.problemsPanelMinimized}
			<!-- Problems panel resize handle -->
			<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
			<div
				class="h-1 shrink-0 cursor-row-resize transition-colors hover:bg-zinc-500 {draggingP
					? 'bg-zinc-500'
					: 'bg-zinc-700'}"
				onmousedown={startPDrag}
				role="separator"
				aria-orientation="horizontal"
			></div>
		{/if}

		<ProblemsPanel
			height={appSettings.problemsPanelHeight}
			minimized={appSettings.problemsPanelMinimized}
			ontoggle={() => {
				appSettings.problemsPanelMinimized = !appSettings.problemsPanelMinimized
				saveAppSettings()
			}}
		/>
	</div>
</div>

<!-- Vertical resize handle -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
	class="h-1 shrink-0 cursor-row-resize transition-colors hover:bg-zinc-500 {draggingV
		? 'bg-zinc-500'
		: 'bg-zinc-700'}"
	onmousedown={startVDrag}
	role="separator"
	aria-orientation="horizontal"
></div>

<!-- Bottom: timeline -->
<Timeline height={appSettings.timelineHeight} />

<ExportDialog bind:this={exportDialog} />
