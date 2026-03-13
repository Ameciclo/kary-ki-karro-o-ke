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
	} from './state.svelte'
	import PlayIcon from 'phosphor-svelte/lib/PlayIcon'
	import PauseIcon from 'phosphor-svelte/lib/PauseIcon'
	import RewindIcon from 'phosphor-svelte/lib/RewindIcon'
	import FastForwardIcon from 'phosphor-svelte/lib/FastForwardIcon'
	import AudioTrack from './timeline/AudioTrack.svelte'
	import TimingTrack from './timeline/TimingTrack.svelte'
	import TextElementTrack from './timeline/TextElementTrack.svelte'
	import TextElementPopup from './timeline/TextElementPopup.svelte'
	import TextTIcon from 'phosphor-svelte/lib/TextTIcon'
	import { defaultTextElement } from '$lib/kary/defaults'
	import { addTextElement } from './state.svelte'

	let { height = 192 }: { height?: number } = $props()

	const MIN_ZOOM = 10
	const MAX_ZOOM = 500
	const LABEL_WIDTH = 200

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

	// Track area click to seek
	function handleTrackClick(e: MouseEvent) {
		if (!tracksContainerEl || editorState.duration <= 0) return
		// Only handle clicks on the track area itself, not on child interactive elements
		const target = e.target as HTMLElement
		if (target.closest('[data-interactive]')) return
		const scrollLeft = tracksContainerEl.scrollLeft
		const rect = tracksContainerEl.getBoundingClientRect()
		const x = e.clientX - rect.left + scrollLeft - LABEL_WIDTH
		if (x < 0) return
		const time = x / pixelsPerSecond
		seekTo(time)
		centerViewportOnTime(time)
	}

	// Center the viewport on a given time
	function centerViewportOnTime(time: number) {
		if (!tracksContainerEl) return
		const viewportWidth = tracksContainerEl.clientWidth - LABEL_WIDTH
		tracksContainerEl.scrollLeft = time * pixelsPerSecond - viewportWidth * 0.4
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

	let hasContent = $derived(
		(audioTracks.length > 0 ||
			editorState.project?.timing.length ||
			editorState.project?.textElements?.length) &&
			timelineWidth > 0,
	)
</script>

<!-- Capture pointer while dragging -->
{#if anyDragging}
	<div class="fixed inset-0 z-9999 cursor-pointer"></div>
{/if}

<div class="flex shrink-0 flex-col border-t border-zinc-700 bg-zinc-900" style="height: {height}px">
	<!-- Transport controls + seek bar -->
	<div class="flex items-center gap-3 border-b border-zinc-800 px-4 py-2">
		<!-- Rewind -->
		<button
			class="cursor-pointer rounded p-1 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-50"
			onclick={() => skipBackward(5)}
			title="Rewind 5s"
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

		<!-- Fast forward -->
		<button
			class="cursor-pointer rounded p-1 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-50"
			onclick={() => skipForward(5)}
			title="Forward 5s"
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
					title="{rate}x playback speed"
				>
					{rate}x
				</button>
			{/each}
		</div>

		<!-- Add text element -->
		<button
			class="mr-1 cursor-pointer rounded p-1 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-50"
			onclick={() =>
				addTextElement({
					...defaultTextElement,
					id: crypto.randomUUID(),
					start: editorState.currentTime,
				})}
			title="Add text element"
		>
			<TextTIcon class="size-5" />
		</button>

		<!-- Seek bar -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="relative flex h-2 flex-1 cursor-pointer items-center rounded-full bg-zinc-700"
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
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<div
		class="min-h-0 flex-1 overflow-auto"
		bind:this={tracksContainerEl}
		onwheel={handleWheel}
		onscroll={handleScroll}
		onclick={handleTrackClick}
	>
		{#if hasContent}
			<div
				class="relative grid"
				style="grid-template-columns: {LABEL_WIDTH}px 1fr; min-width: {LABEL_WIDTH +
					timelineWidth}px;"
			>
				<!-- Corner cell: sticky top+left -->
				<div
					class="sticky top-0 left-0 z-30 flex h-6 items-center border-r border-b border-zinc-700 bg-zinc-800/95 px-2 text-xs font-semibold text-zinc-300"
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
				{#each audioTracks as track (track.entry.path)}
					<!-- Label: sticky left -->
					<div
						class="sticky left-0 z-10 flex h-10 items-center border-r border-b border-zinc-700 bg-zinc-900 px-2 text-sm text-zinc-300"
					>
						<div
							class="mr-2 h-2 w-2 shrink-0 rounded-full"
							style="background: {track.color};"
						></div>
						<span class="truncate">{track.label}</span>
					</div>
					<!-- Track content -->
					<AudioTrack
						{pixelsPerSecond}
						{timelineWidth}
						waveformData={track.waveform}
						color={track.color}
						label={track.label}
					/>
				{/each}

				<!-- Timing track -->
				{#if editorState.project?.timing.length}
					<!-- Label: sticky left -->
					<div
						class="sticky left-0 z-10 flex h-16 items-center border-r border-b border-zinc-700 bg-zinc-900 px-2 text-sm text-zinc-300"
					>
						<div class="mr-2 h-2 w-2 shrink-0 rounded-full bg-sky-500"></div>
						<span class="truncate">Timing</span>
					</div>
					<!-- Timing track content -->
					<TimingTrack {pixelsPerSecond} {timelineWidth} />
				{/if}

				<!-- Text element tracks -->
				{#each editorState.project?.textElements ?? [] as element, id (element.id)}
					<!-- Label: sticky left -->
					<div
						class="sticky left-0 z-10 flex h-10 items-center border-r border-b border-zinc-700 bg-zinc-900 px-2 text-sm text-zinc-300"
					>
						<div class="mr-2 h-2 w-2 shrink-0 rounded-full bg-violet-500"></div>
						<span class="truncate">{element.text || 'Text'}</span>
					</div>
					<!-- Text element track content -->
					<TextElementTrack
						{pixelsPerSecond}
						{timelineWidth}
						bind:element={editorState.project!.textElements[id]}
					/>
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
