<script lang="ts">
	import { appSettings, saveAppSettings } from './state.svelte'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	interface OffsetReading {
		expected: number
		actual: number
	}

	const PERIOD = 0.5 // seconds per beat (120 BPM)
	const LOOKAHEAD = 0.1 // schedule beats this far ahead
	const TICK_MS = 25 // scheduler interval
	const LEAD_IN = 0.1 // gap before the first beat so it isn't clipped

	let { onclose }: { onclose?: () => void } = $props()

	let dialogEl = $state<HTMLDialogElement>()
	let readings = $state<OffsetReading[]>([])
	let running = $state(false)
	let countdown = $state(3)
	let manualMs = $state(String(appSettings.audioOffsetMs))

	let audioCtx: AudioContext | null = null
	let startTime = 0 // audioCtx time of beat k=0
	let schedulerId: ReturnType<typeof setInterval> | null = null
	let nextBeatK = 0 // next beat index to schedule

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
		if (e.code !== 'Space' || !audioCtx || !running) return
		e.preventDefault()

		const actual = audioCtx.currentTime
		// Tap-beats are the high (4th) beats: k = 4m + 3 → time = startTime + (4m+3)·PERIOD.
		const m = Math.round((actual - startTime - 3 * PERIOD) / (4 * PERIOD))
		const expected = startTime + (4 * m + 3) * PERIOD

		readings = [...readings, { expected, actual }]
	}

	function playBeep(when: number, high: boolean) {
		if (!audioCtx) return
		const osc = audioCtx.createOscillator()
		const gain = audioCtx.createGain()
		osc.frequency.value = high ? 1500 : 800
		const peak = high ? 0.9 : 0.7
		gain.gain.setValueAtTime(0.0001, when)
		gain.gain.exponentialRampToValueAtTime(peak, when + 0.001)
		gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.05)
		osc.connect(gain).connect(audioCtx.destination)
		osc.start(when)
		osc.stop(when + 0.06)
	}

	function scheduleTick() {
		if (!audioCtx) return
		const now = audioCtx.currentTime
		while (startTime + nextBeatK * PERIOD < now + LOOKAHEAD) {
			const when = startTime + nextBeatK * PERIOD
			playBeep(when, nextBeatK % 4 === 3)
			nextBeatK++
		}
		// Beats remaining until the next tap-beat (k % 4 === 3): 3 → 2 → 1 → 0.
		const elapsed = (now - startTime) / PERIOD
		const phase = ((Math.floor(elapsed) % 4) + 4) % 4
		const next = (3 - phase + 4) % 4
		if (next !== countdown) countdown = next
	}

	function start() {
		audioCtx = new AudioContext()
		void audioCtx.resume()
		startTime = audioCtx.currentTime + LEAD_IN
		nextBeatK = 0
		running = true
		schedulerId = setInterval(scheduleTick, TICK_MS)
	}

	function stop() {
		running = false
		if (schedulerId !== null) {
			clearInterval(schedulerId)
			schedulerId = null
		}
		void audioCtx?.close()
		audioCtx = null
		nextBeatK = 0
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
		<h2 class="text-lg font-semibold text-zinc-50">
			{t('Calibração de deslocamento de áudio', 'Audio Offset Calibration')}
		</h2>

		<p class="text-sm text-zinc-400">
			{t('Pressione', 'Press')}
			<kbd class="rounded bg-zinc-700 px-1.5 py-0.5 font-mono text-xs text-zinc-200">Space</kbd>
			{t(
				'a cada 4ª batida (caixa). O deslocamento mede o quanto o áudio está à frente ou atrás do tempo reportado.',
				'on every 4th beat (snare hit). The offset measures how far audio playback is ahead of or behind the reported time.',
			)}
		</p>

		<!-- Countdown / status -->
		<div class="flex items-center gap-4">
			{#if running}
				<div class="flex items-baseline gap-2">
					<span class="text-3xl font-bold text-zinc-50 tabular-nums">{countdown}</span>
					<span class="text-sm text-zinc-400">{t('próxima batida', 'next beat')}</span>
				</div>
			{:else}
				<span class="text-sm text-zinc-500">{t('Parado', 'Not running')}</span>
			{/if}
		</div>

		<!-- Readings summary -->
		<div class="rounded bg-zinc-800 px-4 py-3 text-sm">
			<div class="flex items-center justify-between">
				<span class="text-zinc-400">{t('Leituras', 'Readings')}</span>
				<span class="text-zinc-200 tabular-nums">{readings.length}</span>
			</div>
			<div class="mt-1 flex items-center justify-between">
				<span class="text-zinc-400">{t('Deslocamento medido', 'Measured offset')}</span>
				<span class="text-zinc-200 tabular-nums"
					>{readings.length > 0 ? `${offsetMs} ms` : '—'}</span
				>
			</div>
		</div>

		<!-- Manual offset input -->
		<label class="block">
			<span class="text-xs text-zinc-400"
				>{t('Deslocamento manual (ms)', 'Manual offset (ms)')}</span
			>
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
					{t('Iniciar', 'Start')}
				</button>
			{:else}
				<button
					class="cursor-pointer rounded bg-zinc-600 px-4 py-1.5 text-sm font-medium text-white transition-colors hover:bg-zinc-500"
					onclick={stop}
				>
					{t('Parar', 'Stop')}
				</button>
			{/if}
			<button
				class="cursor-pointer rounded bg-zinc-700 px-4 py-1.5 text-sm font-medium text-zinc-200 transition-colors hover:bg-zinc-600"
				onclick={reset}
			>
				{t('Zerar', 'Reset')}
			</button>
			<div class="flex-1"></div>
			<button
				class="cursor-pointer rounded px-4 py-1.5 text-sm font-medium text-zinc-400 transition-colors hover:text-zinc-200"
				onclick={cancel}
			>
				{t('Cancelar', 'Cancel')}
			</button>
			<button
				class="cursor-pointer rounded bg-blue-600 px-4 py-1.5 text-sm font-medium text-white transition-colors hover:bg-blue-500"
				onclick={save}
			>
				{t('Salvar', 'Save')}
			</button>
		</div>
	</div>
</dialog>
