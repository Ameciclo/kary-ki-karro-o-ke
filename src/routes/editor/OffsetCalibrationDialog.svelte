<script lang="ts">
	import syncMp3 from '$assets/audio/sync.mp3?url'
	import { appSettings, saveAppSettings } from './state.svelte'

	interface OffsetReading {
		expected: number
		actual: number
	}

	let { onclose }: { onclose?: () => void } = $props()

	let dialogEl = $state<HTMLDialogElement>()
	let audioEl = $state<HTMLAudioElement>()
	let readings = $state<OffsetReading[]>([])
	let running = $state(false)
	let countdown = $state(3)
	let manualMs = $state(String(appSettings.audioOffsetMs))

	let offset = $derived(
		readings.length > 0
			? readings.reduce((acc, r) => acc + (r.actual - r.expected), 0) / readings.length
			: 0,
	)
	let offsetMs = $derived(Math.round(offset * 1000))

	export function open() {
		manualMs = String(appSettings.audioOffsetMs)
		readings = []
		running = false
		countdown = 3
		dialogEl?.showModal()
	}

	function onKeyDown(e: KeyboardEvent) {
		if (e.code !== 'Space' || !audioEl || !running) return
		e.preventDefault()

		const currentTime = audioEl.currentTime
		// First beat at 1.5s, then every 2s (1.5, 3.5, 5.5, ...)
		const progress = (currentTime - 1.5) % 2
		const lastBeat = currentTime - progress
		const closestBeat = progress <= 1 ? lastBeat : lastBeat + 2

		readings = [...readings, { expected: closestBeat, actual: currentTime }]
	}

	function onTimeUpdate() {
		if (!audioEl) return
		const currentTime = audioEl.currentTime - offset
		const progress = currentTime % 2
		let next: number
		if (progress >= 1.5) next = 0
		else if (progress >= 1) next = 1
		else if (progress >= 0.5) next = 2
		else next = 3
		if (next !== countdown) countdown = next
	}

	function onEnded() {
		stop()
	}

	function start() {
		if (!audioEl) return
		running = true
		audioEl.currentTime = 0
		audioEl.play()
		audioEl.addEventListener('ended', onEnded)
		audioEl.addEventListener('timeupdate', onTimeUpdate)
	}

	function stop() {
		if (!audioEl) return
		running = false
		audioEl.pause()
		audioEl.currentTime = 0
		audioEl.removeEventListener('ended', onEnded)
		audioEl.removeEventListener('timeupdate', onTimeUpdate)
	}

	function reset() {
		stop()
		readings = []
		countdown = 3
	}

	function cancel() {
		stop()
		readings = []
		dialogEl?.close()
		onclose?.()
	}

	function save() {
		stop()
		// If user has typed a manual value and made no readings, use the manual value
		if (readings.length > 0) {
			appSettings.audioOffsetMs = offsetMs
		} else {
			const parsed = Number(manualMs)
			if (!Number.isNaN(parsed)) {
				appSettings.audioOffsetMs = parsed
			}
		}
		saveAppSettings()
		dialogEl?.close()
		onclose?.()
	}

	function handleManualInput(e: Event) {
		manualMs = (e.target as HTMLInputElement).value
	}
</script>

<dialog
	bind:this={dialogEl}
	class="top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-lg border border-zinc-700 bg-zinc-900 p-0 text-zinc-200 shadow-xl backdrop:bg-black/60"
	closedby="any"
	onkeydown={onKeyDown}
	onclose={() => {
		stop()
		onclose?.()
	}}
>
	<div class="flex max-w-lg flex-col gap-4 p-6">
		<h2 class="text-lg font-semibold text-zinc-50">Audio Offset Calibration</h2>

		<audio src={syncMp3} bind:this={audioEl}></audio>

		<p class="text-sm text-zinc-400">
			Press <kbd class="rounded bg-zinc-700 px-1.5 py-0.5 font-mono text-xs text-zinc-200"
				>Space</kbd
			>
			on every 4th beat (snare hit). The offset measures how far audio playback is ahead of or behind
			the reported time.
		</p>

		<!-- Countdown / status -->
		<div class="flex items-center gap-4">
			{#if running}
				<div class="flex items-baseline gap-2">
					<span class="text-3xl font-bold text-zinc-50 tabular-nums">{countdown}</span>
					<span class="text-sm text-zinc-400">next beat</span>
				</div>
			{:else}
				<span class="text-sm text-zinc-500">Not running</span>
			{/if}
		</div>

		<!-- Readings summary -->
		<div class="rounded bg-zinc-800 px-4 py-3 text-sm">
			<div class="flex items-center justify-between">
				<span class="text-zinc-400">Readings</span>
				<span class="text-zinc-200 tabular-nums">{readings.length}</span>
			</div>
			<div class="mt-1 flex items-center justify-between">
				<span class="text-zinc-400">Measured offset</span>
				<span class="text-zinc-200 tabular-nums"
					>{readings.length > 0 ? `${offsetMs} ms` : '—'}</span
				>
			</div>
		</div>

		<!-- Manual offset input -->
		<label class="block">
			<span class="text-xs text-zinc-400">Manual offset (ms)</span>
			<input
				type="number"
				class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
				value={readings.length > 0 ? offsetMs : manualMs}
				oninput={handleManualInput}
				disabled={readings.length > 0}
			/>
		</label>

		<!-- Actions -->
		<div class="flex items-center gap-2">
			{#if !running}
				<button
					class="cursor-pointer rounded bg-blue-600 px-4 py-1.5 text-sm font-medium text-white transition-colors hover:bg-blue-500"
					onclick={start}
				>
					Start
				</button>
			{:else}
				<button
					class="cursor-pointer rounded bg-zinc-600 px-4 py-1.5 text-sm font-medium text-white transition-colors hover:bg-zinc-500"
					onclick={stop}
				>
					Stop
				</button>
			{/if}
			<button
				class="cursor-pointer rounded bg-zinc-700 px-4 py-1.5 text-sm font-medium text-zinc-200 transition-colors hover:bg-zinc-600"
				onclick={reset}
			>
				Reset
			</button>
			<div class="flex-1"></div>
			<button
				class="cursor-pointer rounded px-4 py-1.5 text-sm font-medium text-zinc-400 transition-colors hover:text-zinc-200"
				onclick={cancel}
			>
				Cancel
			</button>
			<button
				class="cursor-pointer rounded bg-blue-600 px-4 py-1.5 text-sm font-medium text-white transition-colors hover:bg-blue-500"
				onclick={save}
			>
				Save
			</button>
		</div>
	</div>
</dialog>
