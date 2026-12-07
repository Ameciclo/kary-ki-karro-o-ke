<script lang="ts">
	import { appSettings } from '../state.svelte'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	import type { Countdown } from '$lib/kary/kary'
	import EditorPopover from '$lib/components/EditorPopover.svelte'
	import { fitCountdownGrid, resolveCountdown } from '$lib/kary/countdown'
	import { countdownEditor, editorState, markDirty, removeCountdown } from '../state.svelte'

	const countdown: Countdown | undefined = $derived(
		editorState.project?.countdowns.find((c) => c.id === countdownEditor.countdownId),
	)

	const visible = $derived(countdownEditor.countdownId !== null && countdown !== undefined)
	const beatCount = $derived(countdown ? resolveCountdown(countdown).length : 0)

	let taps = $state<number[]>([])

	function close() {
		countdownEditor.countdownId = null
		taps = []
	}

	function handleDelete() {
		if (countdown) {
			removeCountdown(countdown.id)
			close()
		}
	}

	function tap() {
		taps.push(editorState.currentTime)
	}

	function applyTaps() {
		if (!countdown) return
		const grid = fitCountdownGrid(taps)
		if (!grid || grid.interval <= 0) return
		// Taps set only the grid (tempo + phase). The window — which beats are
		// included — is controlled by dragging/resizing the box on the timeline.
		countdown.anchor = grid.anchor
		countdown.bpm = 60 / grid.interval
		taps = []
		markDirty()
	}
</script>

{#if visible && countdown}
	<EditorPopover
		open={visible}
		anchorX={countdownEditor.anchorX}
		anchorY={countdownEditor.anchorY}
		onClose={close}
	>
		<div class="space-y-4">
			<!-- Tap tempo -->
			<fieldset class="space-y-1">
				<legend class="text-xs font-semibold text-zinc-400"
					>{t('Marcar tempo (tap)', 'Tap tempo')}</legend
				>
				<p class="text-[11px] leading-snug text-zinc-500">
					{t(
						'Toque o áudio e bata junto para definir andamento e fase. Arraste/redimensione a caixa na timeline para escolher quais batidas fazem parte da contagem.',
						'Play the audio and tap along to set the tempo and phase. Drag/resize the box on the timeline to choose which beats are part of the countdown.',
					)}
				</p>
				<div class="grid grid-cols-3 gap-2">
					<button
						class="cursor-pointer rounded bg-amber-700 px-2 py-1.5 text-sm font-medium text-amber-100 transition-colors hover:bg-amber-600"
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

			<!-- Grid (tempo + phase) -->
			<fieldset class="space-y-1">
				<legend class="text-xs font-semibold text-zinc-400">{t('Grid', 'Grid')}</legend>
				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">BPM</span>
						<input
							type="number"
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={countdown.bpm}
							oninput={markDirty}
							min="0"
							step="0.1"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Âncora (s)', 'Anchor (s)')}</span>
						<input
							type="number"
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={countdown.anchor}
							oninput={markDirty}
							step="0.01"
						/>
					</label>
				</div>
			</fieldset>

			<!-- Window -->
			<fieldset class="space-y-1">
				<legend class="text-xs font-semibold text-zinc-400"
					>{t(`Janela (${beatCount} batidas)`, `Window (${beatCount} beats)`)}</legend
				>
				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Início (s)', 'Start (s)')}</span>
						<input
							type="number"
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={countdown.start}
							oninput={markDirty}
							min="0"
							step="0.01"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Fim (s)', 'End (s)')}</span>
						<input
							type="number"
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={countdown.end}
							oninput={markDirty}
							min="0"
							step="0.01"
						/>
					</label>
				</div>
			</fieldset>

			<!-- Position -->
			<fieldset class="space-y-1">
				<legend class="text-xs font-semibold text-zinc-400">{t('Posição', 'Position')}</legend>
				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">X</span>
						<input
							type="number"
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={countdown.x}
							oninput={markDirty}
							min="0"
							max="1"
							step="0.01"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">Y</span>
						<input
							type="number"
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={countdown.y}
							oninput={markDirty}
							min="0"
							max="1"
							step="0.01"
						/>
					</label>
				</div>
			</fieldset>

			<!-- Fade -->
			<fieldset class="space-y-1">
				<legend class="text-xs font-semibold text-zinc-400"
					>{t('Fade (por número)', 'Fade (per numeral)')}</legend
				>
				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Fade de entrada (s)', 'Fade In (s)')}</span>
						<input
							type="number"
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={countdown.fadeIn}
							oninput={markDirty}
							min="0"
							step="0.05"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Fade de saída (s)', 'Fade Out (s)')}</span>
						<input
							type="number"
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={countdown.fadeOut}
							oninput={markDirty}
							min="0"
							step="0.05"
						/>
					</label>
				</div>
			</fieldset>

			<!-- Font -->
			<fieldset class="space-y-1">
				<legend class="text-xs font-semibold text-zinc-400">{t('Fonte', 'Font')}</legend>
				<label class="block">
					<span class="text-xs text-zinc-400">{t('Família', 'Family')}</span>
					<input
						type="text"
						class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
						bind:value={countdown.fontFamily}
						oninput={markDirty}
					/>
				</label>
				<div class="grid grid-cols-3 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Estilo', 'Style')}</span>
						<select
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={countdown.fontStyle}
							onchange={markDirty}
						>
							<option value="normal">{t('Normal', 'Normal')}</option>
							<option value="italic">{t('Itálico', 'Italic')}</option>
							<option value="oblique">{t('Oblíquo', 'Oblique')}</option>
						</select>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Peso', 'Weight')}</span>
						<input
							type="number"
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={countdown.fontWeight}
							oninput={markDirty}
							min="100"
							max="900"
							step="50"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Tamanho (px)', 'Size (px)')}</span>
						<input
							type="number"
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={countdown.fontSize}
							oninput={markDirty}
							min="1"
							step="1"
						/>
					</label>
				</div>
			</fieldset>

			<!-- Color -->
			<fieldset class="space-y-1">
				<legend class="text-xs font-semibold text-zinc-400">{t('Cor', 'Color')}</legend>
				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Cor do texto', 'Text color')}</span>
						<input
							type="color"
							class="mt-1 h-8 w-full cursor-pointer rounded border border-zinc-600 bg-zinc-800"
							bind:value={countdown.color}
							oninput={markDirty}
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Cor do contorno', 'Outline color')}</span>
						<input
							type="color"
							class="mt-1 h-8 w-full cursor-pointer rounded border border-zinc-600 bg-zinc-800"
							bind:value={countdown.outlineColor}
							oninput={markDirty}
						/>
					</label>
				</div>
				<label class="block">
					<span class="text-xs text-zinc-400">{t('Largura do contorno', 'Outline width')}</span>
					<input
						type="number"
						class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
						bind:value={countdown.outlineWidth}
						oninput={markDirty}
						min="0"
						step="0.5"
					/>
				</label>
			</fieldset>

			<!-- Opacity -->
			<fieldset class="space-y-1">
				<legend class="text-xs font-semibold text-zinc-400">{t('Opacidade', 'Opacity')}</legend>
				<input
					type="number"
					class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
					bind:value={countdown.opacity}
					oninput={markDirty}
					min="0"
					max="1"
					step="0.05"
				/>
			</fieldset>

			<!-- Delete -->
			<button
				class="w-full cursor-pointer rounded bg-red-900 px-3 py-1.5 text-sm font-medium text-red-200 transition-colors hover:bg-red-800"
				onclick={handleDelete}
			>
				Delete Countdown
			</button>
		</div>
	</EditorPopover>
{/if}
