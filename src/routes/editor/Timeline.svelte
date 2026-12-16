<script lang="ts">
	import {
		editorState,
		togglePlayback,
		skipBackward,
		skipForward,
		seekTo,
		setPlaybackRate,
		appSettings,
		saveAppSettings,
		tempoEditor,
		toggleAudioEnabled,
		markDirty,
		timingClipboard,
		pasteTimingClipboardAtTime,
	} from './state.svelte'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	import PlayIcon from 'phosphor-svelte/lib/PlayIcon'
	import PauseIcon from 'phosphor-svelte/lib/PauseIcon'
	import RewindIcon from 'phosphor-svelte/lib/RewindIcon'
	import FastForwardIcon from 'phosphor-svelte/lib/FastForwardIcon'
	import AudioTrack from './timeline/AudioTrack.svelte'
	import TimingTrack from './timeline/TimingTrack.svelte'
	import TextElementTrack from './timeline/TextElementTrack.svelte'
	import TextElementPopup from './timeline/TextElementPopup.svelte'
	import CountdownTrack from './timeline/CountdownTrack.svelte'
	import CountdownPopup from './timeline/CountdownPopup.svelte'
	import TempoPopup from './timeline/TempoPopup.svelte'
	import VoiceRecorder from './VoiceRecorder.svelte'
	import TextTIcon from 'phosphor-svelte/lib/TextTIcon'
	import ArrowsHorizontalIcon from 'phosphor-svelte/lib/ArrowsHorizontalIcon'
	import TimerIcon from 'phosphor-svelte/lib/TimerIcon'
	import MetronomeIcon from 'phosphor-svelte/lib/MetronomeIcon'
	import { defaultTextElement } from '$lib/kary/defaults'
	import { addTextElement, createCountdownAtPlayhead } from './state.svelte'

	function openTempo(e: MouseEvent) {
		const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
		tempoEditor.anchorX = rect.left
		tempoEditor.anchorY = rect.top
		tempoEditor.open = true
	}

	let { height = 192 }: { height?: number } = $props()

	const MIN_ZOOM = 10
	const MAX_ZOOM = 500
	const LABEL_WIDTH = 150

	// Zoom state (persisted in appSettings)
	let pixelsPerSecond = $derived(appSettings.timelineZoom)

	// Seek bar state
	let seekBarEl = $state<HTMLDivElement>()
	let seekDragging = $state(false)

	// Drag overlay (any drag operation in the timeline)
	let anyDragging = $state(false)

	// Scrollable tracks container
	let tracksContainerEl = $state<HTMLDivElement>()

	// Manual scroll override during playback
	let manualScrollOverride = $state(false)
	let manualScrollTimer: ReturnType<typeof setTimeout> | null = null
	let lastAutoScrollLeft: number | null = null

	// Format time as MM:SS.mmm
	function formatTime(seconds: number): string {
		if (!isFinite(seconds) || seconds < 0) seconds = 0
		const mins = Math.floor(seconds / 60)
		const secs = seconds % 60
		return `${mins}:${secs.toFixed(3).padStart(6, '0')}`
	}

	// Format time as MM:SS
	function formatTimeShort(seconds: number): string {
		if (!isFinite(seconds) || seconds < 0) seconds = 0
		const mins = Math.floor(seconds / 60)
		const secs = Math.floor(seconds % 60)
		return `${mins}:${secs.toString().padStart(2, '0')}`
	}

	// Seek bar interaction
	function handleSeekBarClick(e: MouseEvent) {
		if (!seekBarEl || editorState.duration <= 0) return
		const rect = seekBarEl.getBoundingClientRect()
		const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
		seekTo(ratio * editorState.duration)
	}

	function handleSeekBarMouseDown(e: MouseEvent) {
		if (editorState.duration <= 0) return
		e.preventDefault()
		seekDragging = true
		anyDragging = true
		handleSeekBarClick(e)
		document.addEventListener('mousemove', handleSeekBarDrag)
		document.addEventListener('mouseup', handleSeekBarMouseUp)
	}

	function handleSeekBarDrag(e: MouseEvent) {
		if (!seekBarEl || !seekDragging) return
		const rect = seekBarEl.getBoundingClientRect()
		const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
		seekTo(ratio * editorState.duration)
	}

	function handleSeekBarMouseUp() {
		seekDragging = false
		anyDragging = false
		document.removeEventListener('mousemove', handleSeekBarDrag)
		document.removeEventListener('mouseup', handleSeekBarMouseUp)
	}

	// Track area click/drag to seek
	let trackDragging = $state(false)
	let trackDragStartX = $state(0)
	let trackDragStartY = $state(0)
	let trackDragHasMoved = $state(false)

	// Middle-mouse panning
	let panDragging = $state(false)
	let panStartX = $state(0)
	let panStartY = $state(0)
	let panStartScrollLeft = $state(0)
	let panStartScrollTop = $state(0)

	function handleTrackMouseDown(e: MouseEvent) {
		if (!tracksContainerEl || editorState.duration <= 0) return

		// Only handle clicks on the track area itself, not on child interactive elements
		const target = e.target as HTMLElement
		if (target.closest('[data-interactive]')) return

		const rect = tracksContainerEl.getBoundingClientRect()
		const clientXInContainer = e.clientX - rect.left
		const clientYInContainer = e.clientY - rect.top

		// Ignore clicks on scrollbars
		if (
			clientXInContainer >= tracksContainerEl.clientWidth ||
			clientYInContainer >= tracksContainerEl.clientHeight
		) {
			return
		}

		// Middle-mouse panning
		if (e.button === 1) {
			e.preventDefault() // Prevent default auto-scroll icon on Windows
			panDragging = true
			anyDragging = true
			panStartX = e.clientX
			panStartY = e.clientY
			panStartScrollLeft = tracksContainerEl.scrollLeft
			panStartScrollTop = tracksContainerEl.scrollTop

			document.addEventListener('mousemove', handlePanDrag)
			document.addEventListener('mouseup', handlePanMouseUp)
			return
		}

		// Only left click for seeking
		if (e.button !== 0) return

		// Ignore clicks on the sticky label column
		if (clientXInContainer < LABEL_WIDTH) return

		trackDragging = true
		anyDragging = true
		trackDragStartX = e.clientX
		trackDragStartY = e.clientY
		trackDragHasMoved = false

		handleTrackSeekMove(e)
		document.addEventListener('mousemove', handleTrackDrag)
		document.addEventListener('mouseup', handleTrackMouseUp)
	}

	function handleTrackSeekMove(e: MouseEvent) {
		if (!tracksContainerEl) return
		const rect = tracksContainerEl.getBoundingClientRect()
		const clientXInContainer = e.clientX - rect.left
		const scrollLeft = tracksContainerEl.scrollLeft

		const timeAreaX = clientXInContainer + scrollLeft - LABEL_WIDTH
		const time = Math.max(
			0,
			Math.min(editorState.duration, Math.max(0, timeAreaX) / pixelsPerSecond),
		)
		seekTo(time)
	}

	function handleTrackDrag(e: MouseEvent) {
		if (!trackDragging) return
		if (!trackDragHasMoved) {
			const dx = e.clientX - trackDragStartX
			const dy = e.clientY - trackDragStartY
			if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
				trackDragHasMoved = true
			}
		}
		handleTrackSeekMove(e)
	}

	function handleTrackMouseUp() {
		if (!trackDragging) return
		trackDragging = false
		anyDragging = false
		document.removeEventListener('mousemove', handleTrackDrag)
		document.removeEventListener('mouseup', handleTrackMouseUp)
	}

	function handlePanDrag(e: MouseEvent) {
		if (!panDragging || !tracksContainerEl) return
		const dx = e.clientX - panStartX
		const dy = e.clientY - panStartY
		tracksContainerEl.scrollLeft = panStartScrollLeft - dx
		tracksContainerEl.scrollTop = panStartScrollTop - dy
	}

	function handlePanMouseUp(e: MouseEvent) {
		if (!panDragging) return
		// We only stop on middle click release or if dragging was somehow interrupted
		if (e.type === 'mouseup' && e.button !== 1) return

		panDragging = false
		anyDragging = false
		document.removeEventListener('mousemove', handlePanDrag)
		document.removeEventListener('mouseup', handlePanMouseUp)
	}

	// Smooth playhead following during playback
	$effect(() => {
		if (!editorState.playing || !tracksContainerEl || manualScrollOverride) return
		const container = tracksContainerEl
		const viewportWidth = container.clientWidth - LABEL_WIDTH
		const targetScrollLeft = editorState.currentTime * pixelsPerSecond - viewportWidth * 0.4

		const currentScroll = container.scrollLeft
		const delta = targetScrollLeft - currentScroll
		if (Math.abs(delta) > 1) {
			const newScroll = currentScroll + delta * 0.15
			lastAutoScrollLeft = newScroll
			container.scrollLeft = newScroll
		}
	})

	// Detect manual scroll during playback
	function handleScroll() {
		if (!editorState.playing || !tracksContainerEl) return
		if (lastAutoScrollLeft !== null) {
			const actual = tracksContainerEl.scrollLeft
			if (Math.abs(actual - lastAutoScrollLeft) < 2) {
				// This was an auto-scroll, ignore
				lastAutoScrollLeft = null
				return
			}
		}
		manualScrollOverride = true
		if (manualScrollTimer) clearTimeout(manualScrollTimer)
		manualScrollTimer = setTimeout(() => {
			manualScrollOverride = false
			manualScrollTimer = null
		}, 2000)
	}

	// Ctrl+wheel zoom
	function handleWheel(e: WheelEvent) {
		if (!e.ctrlKey || !tracksContainerEl) return
		e.preventDefault()

		const container = tracksContainerEl
		const rect = container.getBoundingClientRect()
		const mouseX = e.clientX - rect.left - LABEL_WIDTH + container.scrollLeft
		const timeAtMouse = mouseX / pixelsPerSecond

		const zoomFactor = e.deltaY > 0 ? 0.9 : 1.1
		const newZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, pixelsPerSecond * zoomFactor))
		appSettings.timelineZoom = newZoom
		saveAppSettings()

		// Adjust scroll to keep cursor-time stable
		container.scrollLeft = timeAtMouse * newZoom - (e.clientX - rect.left - LABEL_WIDTH)
	}

	// Derive audio tracks from project
	let audioTracks = $derived.by(() => {
		if (!editorState.project) return []
		return editorState.project.audio
			.filter((entry) => entry.enabled)
			.map((entry) => ({
				entry,
				label: entry.name || 'Audio',
				color: '#22c55e',
				waveform: editorState.waveformData.get(entry.path),
			}))
	})

	let timelineWidth = $derived(
		editorState.duration > 0 ? editorState.duration * pixelsPerSecond : 0,
	)
	let seekProgress = $derived(
		editorState.duration > 0 ? (editorState.currentTime / editorState.duration) * 100 : 0,
	)
	let playheadX = $derived(editorState.currentTime * pixelsPerSecond)

	// Format ruler tick label — shows sub-second precision when interval < 1s
	function formatRulerLabel(seconds: number, interval: number): string {
		if (interval < 1) {
			const mins = Math.floor(seconds / 60)
			const secs = seconds % 60
			const decimals = interval < 0.5 ? 1 : 1
			return `${mins}:${secs.toFixed(decimals).padStart(decimals + 3, '0')}`
		}
		return formatTimeShort(seconds)
	}

	// Time ruler tick generation — adaptive to zoom level
	let rulerTicks = $derived.by(() => {
		if (editorState.duration <= 0) return []

		// Choose tick interval based on zoom: ensure ticks are ≥40px apart
		const minPixelGap = 40
		const candidates = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60]
		let interval = candidates.find((c) => c * pixelsPerSecond >= minPixelGap) ?? 60

		const ticks: { time: number; x: number; label: string }[] = []
		for (let t = 0; t <= editorState.duration; t += interval) {
			ticks.push({
				time: t,
				x: t * pixelsPerSecond,
				label: formatRulerLabel(t, interval),
			})
		}
		return ticks
	})

	// Beat / measure grid lines — uniform grid from the song tempo
	let beatLines = $derived.by(() => {
		const tempo = editorState.project?.tempo
		if (!tempo || tempo.bpm <= 0 || !appSettings.showBeatGrid || editorState.duration <= 0) {
			return []
		}
		const period = 60 / tempo.bpm
		if (period <= 0) return []
		const perMeasure = tempo.beatsPerMeasure > 0 ? tempo.beatsPerMeasure : 4
		// Drop beat lines when they'd be too dense to read; keep measure lines.
		const measuresOnly = period * pixelsPerSecond < 6
		const lines: { x: number; isMeasure: boolean }[] = []
		const kStart = Math.ceil((0 - tempo.anchor) / period - 1e-9)
		for (let k = kStart; ; k++) {
			const t = tempo.anchor + k * period
			if (t > editorState.duration) break
			const isMeasure = ((k % perMeasure) + perMeasure) % perMeasure === 0
			if (measuresOnly && !isMeasure) continue
			lines.push({ x: t * pixelsPerSecond, isMeasure })
		}
		return lines
	})

	let hasContent = $derived(
		(audioTracks.length > 0 ||
			editorState.project?.timing.length ||
			editorState.project?.textElements?.length) &&
			timelineWidth > 0,
	)

	// Alternating 0/1 per beat — flips the metronome icon so it "ticks" during playback.
	let metronomeBeat = $derived.by(() => {
		const tempo = editorState.project?.tempo
		if (!tempo || tempo.bpm <= 0) return 0
		const period = 60 / tempo.bpm
		const k = Math.floor((editorState.currentTime - tempo.anchor) / period)
		return (((k % 2) + 2) % 2) as 0 | 1
	})
</script>

<!-- Capture pointer while dragging -->
{#if anyDragging}
	<div class="fixed inset-0 z-9999 cursor-grabbing"></div>
{/if}

<div class="flex shrink-0 flex-col border-t border-zinc-700 bg-zinc-900" style="height: {height}px">
	<!-- Transport controls + seek bar -->
	<div class="flex items-center gap-3 border-b border-zinc-800 px-4 py-2">
		<!-- Rewind -->
		<button
			class="cursor-pointer rounded p-1 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-50"
			onclick={() => skipBackward(5)}
			title={t('Voltar 5s', 'Rewind 5s')}
		>
			<RewindIcon class="size-5" weight="fill" />
		</button>

		<!-- Play / Pause -->
		<button
			class="cursor-pointer rounded p-1 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-50"
			onclick={togglePlayback}
		>
			{#if editorState.playing}
				<PauseIcon class="size-5" weight="fill" />
			{:else}
				<PlayIcon class="size-5" weight="fill" />
			{/if}
		</button>
		<VoiceRecorder />

		<!-- Fast forward -->
		<button
			class="cursor-pointer rounded p-1 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-50"
			onclick={() => skipForward(5)}
			title={t('Avançar 5s', 'Forward 5s')}
		>
			<FastForwardIcon class="size-5" weight="fill" />
		</button>

		<!-- Time display -->
		<span class="min-w-36 text-center font-mono text-xs text-zinc-400">
			{formatTime(editorState.currentTime)} / {formatTime(editorState.duration)}
		</span>

		<!-- Playback rate -->
		<div class="-ml-2 flex items-center gap-0.5">
			{#each [0.25, 0.5, 0.75, 1] as rate (rate)}
				<button
					class="cursor-pointer rounded px-1.5 py-0.5 font-mono text-xs transition-colors
						{editorState.playbackRate === rate
						? 'bg-zinc-600 text-zinc-50'
						: 'text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300'}"
					onclick={() => setPlaybackRate(rate)}
					title={t(`${rate}x velocidade`, `${rate}x playback speed`)}
				>
					{rate}x
				</button>
			{/each}
		</div>

		<!-- Add text element -->
		<button
			class="cursor-pointer rounded p-1 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-50"
			onclick={() =>
				addTextElement({
					...defaultTextElement,
					id: crypto.randomUUID(),
					start: editorState.currentTime,
				})}
			title={t('Adicionar elemento de texto', 'Add text element')}
		>
			<TextTIcon class="size-5" />
		</button>

		<!-- Space/ripple tool -->
		<button
			class="-ml-1 cursor-pointer rounded p-1 transition-colors hover:bg-zinc-800
				{appSettings.rippleMode ? 'bg-amber-900/60 text-amber-200' : 'text-zinc-300 hover:text-zinc-50'}"
			onclick={() => {
				appSettings.rippleMode = !appSettings.rippleMode
				saveAppSettings()
			}}
			title={t(
				'Modo espaço (ripple): com ele ligado, arrastar uma frase na timeline desliza todas as seguintes junto — para a direita abre espaço, para a esquerda fecha',
				'Space mode (ripple): when on, dragging a phrase slides every later phrase with it — right opens a gap, left closes it',
			)}
		>
			<ArrowsHorizontalIcon class="size-5" />
		</button>

		<!-- Add countdown -->
		<button
			class="-ml-1 cursor-pointer rounded p-1 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-50"
			onclick={createCountdownAtPlayhead}
			title={t('Adicionar contagem regressiva', 'Add countdown')}
		>
			<TimerIcon class="size-5" />
		</button>

		<!-- Tempo / beat grid -->
		<button
			class="-ml-1 cursor-pointer rounded p-1 transition-colors hover:bg-zinc-800 hover:text-zinc-50
				{editorState.project && editorState.project.tempo.bpm > 0 ? 'text-sky-400' : 'text-zinc-300'}"
			onclick={openTempo}
			title={t('Tempo / grid de batidas', 'Tempo / beat grid')}
		>
			<MetronomeIcon class="size-5" style="transform: scaleX({metronomeBeat === 0 ? 1 : -1})" />
		</button>

		<!-- Seek bar -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="relative ml-1 flex h-2 flex-1 cursor-pointer items-center rounded-full bg-zinc-700"
			bind:this={seekBarEl}
			onmousedown={handleSeekBarMouseDown}
		>
			<div
				class="pointer-events-none h-full rounded-l-full bg-zinc-400 transition-none"
				style="width: {seekProgress}%"
			></div>
			<div
				class="pointer-events-none absolute top-1/2 h-3 w-3 -translate-1/2 rounded-full bg-zinc-200 shadow"
				style="left: {seekProgress}%"
			></div>
		</div>
	</div>

	<!-- Scrollable timeline tracks -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="min-h-0 flex-1 overflow-auto"
		bind:this={tracksContainerEl}
		onwheel={handleWheel}
		onscroll={handleScroll}
		onmousedown={handleTrackMouseDown}
	>
		{#if hasContent}
			<div
				class="relative grid"
				style="grid-template-columns: {LABEL_WIDTH}px 1fr; min-width: {LABEL_WIDTH +
					timelineWidth}px;"
			>
				<!-- Corner cell: sticky top+left -->
				<div
					class="sticky top-0 left-0 z-100 flex h-6 items-center border-r border-b border-zinc-700 bg-zinc-800/50 px-2 text-xs font-semibold text-zinc-300 backdrop-blur-sm"
				>
					Tracks
				</div>

				<!-- Time ruler: sticky top -->
				<div
					class="sticky top-0 z-20 h-6 border-b border-zinc-700 bg-zinc-900/95"
					style="width: {timelineWidth}px;"
				>
					{#each rulerTicks as tick (tick.time)}
						<div class="absolute top-0 h-full border-l border-zinc-700" style="left: {tick.x}px">
							<span class="ml-1 text-[10px] text-zinc-500">{tick.label}</span>
						</div>
					{/each}
				</div>

				<!-- Audio tracks -->
				{#each editorState.project?.audio ?? [] as entry, i (entry.path)}
					{@const waveform = editorState.waveformData.get(entry.path)}
					<!-- Label: sticky left -->
					<div
						class="sticky left-0 z-100 flex h-10 items-center gap-2 border-r border-b border-zinc-700 bg-zinc-900/75 px-2 text-sm text-zinc-300 backdrop-blur-sm {!entry.enabled
							? 'opacity-50'
							: ''}"
						data-interactive
					>
						<button
							class="h-2.5 w-2.5 shrink-0 rounded-full {entry.enabled
								? 'bg-green-500'
								: 'bg-zinc-600'}"
							title={entry.enabled
								? appSettings.language === 'pt'
									? 'Mutar faixa'
									: 'Mute track'
								: appSettings.language === 'pt'
									? 'Ativar faixa'
									: 'Unmute track'}
							onclick={() => toggleAudioEnabled(i)}
						></button>
						<input
							class="min-w-0 flex-1 truncate rounded bg-transparent px-1 py-0.5 text-xs text-zinc-200 outline-none hover:bg-zinc-700/60 focus:bg-zinc-700"
							value={entry.name || ''}
							placeholder={entry.path}
							oninput={(e) => {
								entry.name = e.currentTarget.value
								markDirty(true)
							}}
						/>
						<input
							type="range"
							min="0"
							max="1"
							step="0.01"
							class="w-14"
							value={entry.volume}
							title={(appSettings.language === 'pt' ? 'Volume ' : 'Volume ') +
								Math.round(entry.volume * 100) +
								'%'}
							oninput={(e) => {
								entry.volume = Number(e.currentTarget.value)
								const el = editorState.audioElements.get(entry.path)
								if (el) el.volume = entry.volume
								markDirty(true)
							}}
						/>
					</div>
					<!-- Track content -->
					<AudioTrack
						{pixelsPerSecond}
						{timelineWidth}
						waveformData={waveform}
						color={entry.enabled ? '#22c55e' : '#52525b'}
						label={entry.name || 'Audio'}
					/>
				{/each}

				<!-- Timing track -->
				{#if editorState.project?.timing.length}
					<!-- Label: sticky left -->
					<div
						class="sticky left-0 z-100 flex h-16 items-center gap-1 border-r border-b border-zinc-700 bg-zinc-900/75 px-2 text-sm text-zinc-300 backdrop-blur-sm"
						data-interactive
					>
						<div
							class="mr-2 h-2 w-2 shrink-0 rounded-full {appSettings.parodyMode &&
							editorState.project?.activeLyrics === 'parody'
								? 'bg-pink-500'
								: 'bg-sky-500'}"
						></div>
						<span class="truncate"
							>{appSettings.language === 'pt' ? 'Sincronia' : 'Timing'}{appSettings.parodyMode &&
							editorState.project?.activeLyrics === 'parody'
								? ' · paródia'
								: ''}</span
						>
						{#if timingClipboard.value}
							<button
								class="ml-auto rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-700"
								title={(appSettings.language === 'pt'
									? 'Colar sincronia copiada no tempo atual ('
									: 'Paste copied timing at playhead (') +
									(timingClipboard.value?.sourceLabel ?? '') +
									')'}
								onclick={() => pasteTimingClipboardAtTime(editorState.currentTime)}
								>{appSettings.language === 'pt' ? 'Colar no playhead' : 'Paste at playhead'}</button
							>
						{/if}
					</div>
					<!-- Timing track content -->
					<TimingTrack {pixelsPerSecond} {timelineWidth} />
				{/if}

				<!-- Text track (all text elements, auto-laned) -->
				{#if editorState.project?.textElements.length}
					<!-- Label: sticky left -->
					<div
						class="sticky left-0 z-100 flex h-full items-center border-r border-b border-zinc-700 bg-zinc-900/75 px-2 text-sm text-zinc-300 backdrop-blur-sm"
					>
						<div class="mr-2 h-2 w-2 shrink-0 rounded-full bg-violet-500"></div>
						<span class="truncate">{t('Texto', 'Text')}</span>
					</div>
					<!-- Text track content -->
					<TextElementTrack {pixelsPerSecond} {timelineWidth} />
				{/if}

				<!-- Countdown track (all countdowns, auto-laned) -->
				{#if editorState.project?.countdowns.length}
					<!-- Label: sticky left -->
					<div
						class="sticky left-0 z-100 flex h-full items-center border-r border-b border-zinc-700 bg-zinc-900/75 px-2 text-sm text-zinc-300 backdrop-blur-sm"
					>
						<div class="mr-2 h-2 w-2 shrink-0 rounded-full bg-amber-500"></div>
						<span class="truncate">Countdowns</span>
					</div>
					<!-- Countdown track content -->
					<CountdownTrack {pixelsPerSecond} {timelineWidth} />
				{/if}

				<!-- Beat / measure grid overlay -->
				{#each beatLines as line (line.x)}
					<div
						class="pointer-events-none absolute z-10 w-px border-l {line.isMeasure
							? 'border-zinc-500/50'
							: 'border-zinc-700/40'}"
						style="left: {LABEL_WIDTH + line.x}px; top: 24px; bottom: 0;"
					></div>
				{/each}

				<!-- Playhead overlay -->
				<div
					class="pointer-events-none absolute top-0 z-40 w-0.5 bg-white"
					style="left: {LABEL_WIDTH + playheadX}px; top: 24px; bottom: 0;"
				>
					<div class="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rotate-45 bg-white"></div>
				</div>
			</div>
		{:else}
			<div class="flex h-full items-center justify-center">
				<p class="text-sm text-zinc-500">
					{#if !editorState.project}
						No project loaded.
					{:else if audioTracks.length === 0 && !editorState.project.timing.length && !editorState.project.textElements?.length}
						No media tracks. Add audio from the media panel.
					{:else}
						Loading media...
					{/if}
				</p>
			</div>
		{/if}
	</div>
</div>

<TextElementPopup />
<CountdownPopup />
<TempoPopup />
