<script lang="ts">
	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	import EditorPopover from '$lib/components/EditorPopover.svelte'
	import { fitCountdownGrid } from '$lib/kary/countdown'
	import { primeMetronome } from '$lib/kary/metronome'
	import {
		appSettings,
		editorState,
		markDirty,
		saveAppSettings,
		tempoEditor,
	} from '../state.svelte'

	const tempo = $derived(editorState.project?.tempo)
	const visible = $derived(tempoEditor.open && tempo !== undefined)

	let taps = $state<number[]>([])

	function close() {
		tempoEditor.open = false
		taps = []
	}

	function tap() {
		taps.push(editorState.currentTime)
	}

	function applyTaps() {
		if (!tempo) return
		const grid = fitCountdownGrid(taps)
		if (!grid || grid.interval <= 0) return
		tempo.anchor = grid.anchor
		tempo.bpm = 60 / grid.interval
		taps = []
		markDirty()
	}

	function toggleGrid() {
		appSettings.showBeatGrid = !appSettings.showBeatGrid
		saveAppSettings()
	}

	function toggleMetronome() {
		appSettings.metronomeEnabled = !appSettings.metronomeEnabled
		if (appSettings.metronomeEnabled) primeMetronome()
		saveAppSettings()
	}

	function setVolume(e: Event) {
		appSettings.metronomeVolume = (e.currentTarget as HTMLInputElement).valueAsNumber
		saveAppSettings()
	}
</script>

{#if visible && tempo}
	<EditorPopover
		open={visible}
		anchorX={tempoEditor.anchorX}
		anchorY={tempoEditor.anchorY}
		onClose={close}
		width="18rem"
	>
		<div class="space-y-4">
			<!-- Tap tempo -->
			<fieldset class="space-y-1">
				<legend class="text-xs font-semibold text-zinc-400"
					>{t('Marcar tempo (tap)', 'Tap tempo')}</legend
				>
				<p class="text-[11px] leading-snug text-zinc-500">
					{t(
						'Toque o áudio e bata em cada batida, começando no tempo forte (o "1"). Os toques definem o andamento e a fase.',
						'Play the audio and tap steadily on each beat, starting on the downbeat (the "1"). Taps set the tempo and downbeat phase.',
					)}
				</p>
				<div class="grid grid-cols-3 gap-2">
					<button
						class="cursor-pointer rounded bg-sky-700 px-2 py-1.5 text-sm font-medium text-sky-100 transition-colors hover:bg-sky-600"
						onclick={tap}
					>
						{t('Tocar', 'Tap')} ({taps.length})
					</button>
					<button
						class="cursor-pointer rounded bg-zinc-700 px-2 py-1.5 text-sm font-medium text-zinc-200 transition-colors hover:bg-zinc-600 disabled:cursor-default disabled:opacity-40"
						disabled={taps.length < 2}
						onclick={applyTaps}
					>
						{t('Aplicar', 'Apply')}
					</button>
					<button
						class="cursor-pointer rounded bg-zinc-800 px-2 py-1.5 text-sm font-medium text-zinc-300 transition-colors hover:bg-zinc-700 disabled:cursor-default disabled:opacity-40"
						disabled={taps.length === 0}
						onclick={() => (taps = [])}
					>
						{t('Zerar', 'Reset')}
					</button>
				</div>
			</fieldset>

			<!-- Grid -->
			<fieldset class="space-y-1">
				<legend class="text-xs font-semibold text-zinc-400">{t('Grid', 'Grid')}</legend>
				<div class="grid grid-cols-3 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">BPM</span>
						<input
							type="number"
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={tempo.bpm}
							oninput={markDirty}
							min="0"
							step="0.1"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Batidas/compasso', 'Beats/meas')}</span>
						<input
							type="number"
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={tempo.beatsPerMeasure}
							oninput={markDirty}
							min="1"
							step="1"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Âncora (s)', 'Anchor (s)')}</span>
						<input
							type="number"
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={tempo.anchor}
							oninput={markDirty}
							min="0"
							step="0.01"
						/>
					</label>
				</div>
			</fieldset>

			<!-- Visibility -->
			<label class="flex cursor-pointer items-center gap-2 text-sm text-zinc-300">
				<input
					type="checkbox"
					class="cursor-pointer accent-sky-600"
					checked={appSettings.showBeatGrid}
					onchange={toggleGrid}
				/>
				Show grid on timeline
			</label>

			<!-- Metronome -->
			<fieldset class="space-y-2">
				<label class="flex cursor-pointer items-center gap-2 text-sm text-zinc-300">
					<input
						type="checkbox"
						class="cursor-pointer accent-sky-600"
						checked={appSettings.metronomeEnabled}
						onchange={toggleMetronome}
					/>
					Play metronome
				</label>
				<label class="flex items-center gap-2 text-xs text-zinc-400">
					<span class="w-12 shrink-0">{t('Volume', 'Volume')}</span>
					<input
						type="range"
						class="flex-1 cursor-pointer accent-sky-600"
						min="0"
						max="1"
						step="0.01"
						value={appSettings.metronomeVolume}
						oninput={setVolume}
					/>
					<span class="w-8 shrink-0 text-right tabular-nums">
						{Math.round(appSettings.metronomeVolume * 100)}
					</span>
				</label>
			</fieldset>
		</div>
	</EditorPopover>
{/if}
