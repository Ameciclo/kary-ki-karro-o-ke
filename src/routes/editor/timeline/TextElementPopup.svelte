<script lang="ts">
	import { appSettings } from '../state.svelte'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	import type { TextElement } from '$lib/kary/kary'
	import EditorPopover from '$lib/components/EditorPopover.svelte'
	import { editorState, textElementEditor, markDirty, removeTextElement } from '../state.svelte'

	const element: TextElement | undefined = $derived(
		editorState.project?.textElements.find((e) => e.id === textElementEditor.elementId),
	)

	const visible = $derived(textElementEditor.elementId !== null && element !== undefined)

	function close() {
		textElementEditor.elementId = null
	}

	function handleDelete() {
		if (element) {
			removeTextElement(element.id)
			close()
		}
	}
</script>

{#if visible && element}
	<EditorPopover
		open={visible}
		anchorX={textElementEditor.anchorX}
		anchorY={textElementEditor.anchorY}
		onClose={close}
	>
		<div class="space-y-4">
			<!-- Content -->
			<fieldset class="space-y-1">
				<legend class="text-xs font-semibold text-zinc-400">{t('Conteúdo', 'Content')}</legend>
				<textarea
					class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
					rows="3"
					bind:value={element.text}
					oninput={markDirty}
				></textarea>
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
							bind:value={element.x}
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
							bind:value={element.y}
							oninput={markDirty}
							min="0"
							max="1"
							step="0.01"
						/>
					</label>
				</div>
			</fieldset>

			<!-- Timing -->
			<fieldset class="space-y-1">
				<legend class="text-xs font-semibold text-zinc-400">{t('Tempo', 'Timing')}</legend>
				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Início (s)', 'Start (s)')}</span>
						<input
							type="number"
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={element.start}
							oninput={markDirty}
							min="0"
							step="0.1"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Duração (s)', 'Duration (s)')}</span>
						<input
							type="number"
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={element.duration}
							oninput={markDirty}
							min="0"
							step="0.1"
						/>
					</label>
				</div>
				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Fade de entrada (s)', 'Fade In (s)')}</span>
						<input
							type="number"
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={element.fadeIn}
							oninput={markDirty}
							min="0"
							step="0.1"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Fade de saída (s)', 'Fade Out (s)')}</span>
						<input
							type="number"
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={element.fadeOut}
							oninput={markDirty}
							min="0"
							step="0.1"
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
						bind:value={element.fontFamily}
						oninput={markDirty}
					/>
				</label>
				<div class="grid grid-cols-3 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Estilo', 'Style')}</span>
						<select
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={element.fontStyle}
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
							bind:value={element.fontWeight}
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
							bind:value={element.fontSize}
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
							bind:value={element.color}
							oninput={markDirty}
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Cor do contorno', 'Outline color')}</span>
						<input
							type="color"
							class="mt-1 h-8 w-full cursor-pointer rounded border border-zinc-600 bg-zinc-800"
							bind:value={element.outlineColor}
							oninput={markDirty}
						/>
					</label>
				</div>
				<label class="block">
					<span class="text-xs text-zinc-400">{t('Largura do contorno', 'Outline width')}</span>
					<input
						type="number"
						class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
						bind:value={element.outlineWidth}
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
					bind:value={element.opacity}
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
				{t('Excluir elemento', 'Delete Element')}
			</button>
		</div>
	</EditorPopover>
{/if}
