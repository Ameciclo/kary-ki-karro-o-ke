<script lang="ts">
	import { appSettings, editorState, markDirty, saveAppSettings } from './state.svelte'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	import OffsetCalibrationDialog from './OffsetCalibrationDialog.svelte'
	import ThemeSelector from '$lib/components/ThemeSelector.svelte'

	let calibrationDialog = $state<ReturnType<typeof OffsetCalibrationDialog>>()

	function changeTheme(theme: typeof appSettings.theme) {
		appSettings.theme = theme
		saveAppSettings()
	}
</script>

<div class="p-4">
	{#if editorState.project}
		{@const style = editorState.project.style}
		{@const overlay = editorState.project.overlay}
		<div class="space-y-8">
			<fieldset class="space-y-2">
				<legend class="font-semibold text-zinc-300">{t('Aparência', 'Appearance')}</legend>
				<span class="block text-xs text-zinc-400">{t('Tema do site', 'Site theme')}</span>
				<ThemeSelector
					value={appSettings.theme}
					language={appSettings.language}
					onChange={changeTheme}
				/>
			</fieldset>

			<fieldset class="space-y-2">
				<legend class="font-semibold text-zinc-300">{t('Projeto', 'Project')}</legend>
				<label class="block">
					<span class="text-xs text-zinc-400"
						>{appSettings.parodyMode
							? t('Título original', 'Original title')
							: t('Título', 'Title')}</span
					>
					<input
						type="text"
						class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
						bind:value={editorState.project.metadata.title}
						oninput={markDirty}
					/>
				</label>
				{#if appSettings.parodyMode}
					<label class="block">
						<span class="text-xs text-pink-300">{t('Nome da paródia', 'Parody title')}</span>
						<input
							type="text"
							class="mt-1 block w-full rounded border border-pink-900/60 bg-zinc-800 px-3 py-1.5 text-sm text-pink-100 outline-none placeholder:text-zinc-600 focus:ring-1 focus:ring-pink-500"
							bind:value={editorState.project.metadata.parodyTitle}
							oninput={markDirty}
							placeholder="Nome da paródia"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-pink-300">{t('Parodeador(a)', 'Parody author')}</span>
						<input
							type="text"
							class="mt-1 block w-full rounded border border-pink-900/60 bg-zinc-800 px-3 py-1.5 text-sm text-pink-100 outline-none focus:ring-1 focus:ring-pink-500"
							bind:value={editorState.project.metadata.parodyArtist}
							oninput={markDirty}
						/>
					</label>
				{/if}
				<label class="block">
					<span class="text-xs text-zinc-400">{t('Artista', 'Artist')}</span>
					<input
						type="text"
						class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
						bind:value={editorState.project.metadata.artist}
						oninput={markDirty}
					/>
				</label>
				<label class="block">
					<span class="text-xs text-zinc-400">{t('Criador(a)', 'Creator')}</span>
					<input
						type="text"
						class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
						bind:value={editorState.project.metadata.creator}
						oninput={markDirty}
					/>
				</label>
			</fieldset>

			<fieldset class="space-y-2">
				<legend class="font-semibold text-zinc-300">{t('Sobreposição', 'Overlay')}</legend>
				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Máx. de linhas', 'Max lines')}</span>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={overlay.lines}
							onchange={markDirty}
							min="1"
							max="20"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Tamanho do lote', 'Batch size')}</span>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={overlay.batch}
							onchange={markDirty}
							min="1"
							max="20"
						/>
					</label>
				</div>
				<div class="grid grid-cols-3 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Pré-desenho (s)', 'Predraw (s)')}</span>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={overlay.predraw}
							onchange={markDirty}
							min="0"
							step="0.5"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Pós-desenho (s)', 'Postdraw (s)')}</span>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={overlay.postdraw}
							onchange={markDirty}
							min="0"
							step="0.5"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Fade (s)', 'Fade (s)')}</span>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.fadeDuration}
							onchange={markDirty}
							min="0"
							step="0.1"
						/>
					</label>
				</div>
			</fieldset>

			<fieldset class="space-y-2">
				<legend class="font-semibold text-zinc-300">{t('Layout', 'Layout')}</legend>
				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Alinhamento do texto', 'Text alignment')}</span>
						<select
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.textAlign}
							onchange={markDirty}
						>
							<option value="left">{t('Esquerda', 'Left')}</option>
							<option value="center">{t('Centro', 'Center')}</option>
							<option value="right">{t('Direita', 'Right')}</option>
						</select>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Posição vertical', 'Vertical position')}</span>
						<select
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.verticalPosition}
							onchange={markDirty}
						>
							<option value="top">{t('Topo', 'Top')}</option>
							<option value="middle">{t('Meio', 'Middle')}</option>
							<option value="bottom">{t('Base', 'Bottom')}</option>
						</select>
					</label>
				</div>
				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400"
							>{t('Espaçamento de linhas (px)', 'Line spacing (px)')}</span
						>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.lineSpacing}
							onchange={markDirty}
							min="0"
							max="100"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Margem interna (px)', 'Padding (px)')}</span>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.padding}
							onchange={markDirty}
							min="0"
							max="200"
						/>
					</label>
				</div>
			</fieldset>

			<fieldset class="space-y-2">
				<legend class="font-semibold text-zinc-300">{t('Fonte', 'Font')}</legend>
				<label class="block">
					<span class="text-xs text-zinc-400">{t('Família', 'Family')}</span>
					<input
						type="text"
						class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
						bind:value={style.fontFamily}
						oninput={markDirty}
					/>
				</label>
				<div class="grid grid-cols-4 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Estilo', 'Style')}</span>
						<select
							class="mt-1 block w-full rounded bg-zinc-800 px-2 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.fontStyle}
							onchange={markDirty}
						>
							<option value="normal">{t('Normal', 'Normal')}</option>
							<option value="italic">{t('Itálico', 'Italic')}</option>
							<option value="oblique">{t('Oblíquo', 'Oblique')}</option>
						</select>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Tamanho (px)', 'Size (px)')}</span>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.textSize}
							onchange={markDirty}
							min="8"
							max="200"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Peso', 'Weight')}</span>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.fontWeight}
							onchange={markDirty}
							min="100"
							max="900"
							step="50"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400"
							>{t('Espaçamento entre letras', 'Letter spacing')}</span
						>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.letterSpacing}
							onchange={markDirty}
							min="-5"
							max="50"
						/>
					</label>
				</div>
			</fieldset>

			<fieldset class="space-y-2">
				<legend class="font-semibold text-zinc-300">{t('Cores', 'Colors')}</legend>
				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Cor do texto ativo', 'Active text color')}</span
						>
						<div class="mt-1 flex items-center gap-2">
							<input
								type="color"
								class="h-8 w-8 shrink-0 cursor-pointer rounded border border-zinc-600 bg-zinc-800"
								bind:value={style.textColor}
								onchange={markDirty}
							/>
							<input
								type="text"
								class="block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
								bind:value={style.textColor}
								oninput={markDirty}
							/>
						</div>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400"
							>{t('Cor do texto inativo', 'Inactive text color')}</span
						>
						<div class="mt-1 flex items-center gap-2">
							<input
								type="color"
								class="h-8 w-8 shrink-0 cursor-pointer rounded border border-zinc-600 bg-zinc-800"
								bind:value={style.darkTextColor}
								onchange={markDirty}
							/>
							<input
								type="text"
								class="block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
								bind:value={style.darkTextColor}
								oninput={markDirty}
							/>
						</div>
					</label>
				</div>
				<div class="grid grid-cols-[1fr_auto] gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Cor do contorno', 'Outline color')}</span>
						<div class="mt-1 flex items-center gap-2">
							<input
								type="color"
								class="h-8 w-8 shrink-0 cursor-pointer rounded border border-zinc-600 bg-zinc-800"
								bind:value={style.outlineColor}
								onchange={markDirty}
							/>
							<input
								type="text"
								class="block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
								bind:value={style.outlineColor}
								oninput={markDirty}
							/>
						</div>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Largura do contorno', 'Outline width')}</span>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.outlineWidth}
							onchange={markDirty}
							min="0"
							max="20"
						/>
					</label>
				</div>
			</fieldset>

			<fieldset class="space-y-2">
				<legend class="font-semibold text-zinc-300">{t('Sublinha ruby', 'Ruby subline')}</legend>
				<p class="text-xs text-zinc-500">
					{t(
						'Anotação alinhada por palavra desenhada acima da letra principal (ex.: pinyin, furigana). Herda o preenchimento por palavra.',
						'Word-aligned annotation drawn above primary lyrics (e.g. pinyin, furigana). Inherits per-word karaoke wipe.',
					)}
				</p>
				<label class="block">
					<span class="text-xs text-zinc-400"
						>{t('Família da fonte (vazio = herdar)', 'Font family (blank = inherit)')}</span
					>
					<input
						type="text"
						class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
						bind:value={style.rubyFontFamily}
						oninput={markDirty}
						placeholder={style.fontFamily}
					/>
				</label>
				<div class="grid grid-cols-4 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Estilo', 'Style')}</span>
						<select
							class="mt-1 block w-full rounded bg-zinc-800 px-2 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.rubyFontStyle}
							onchange={markDirty}
						>
							<option value="normal">{t('Normal', 'Normal')}</option>
							<option value="italic">{t('Itálico', 'Italic')}</option>
							<option value="oblique">{t('Oblíquo', 'Oblique')}</option>
						</select>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400"
							>{t('Tamanho (× do texto)', 'Size (× text size)')}</span
						>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.rubySize}
							onchange={markDirty}
							min="0.1"
							max="2"
							step="0.05"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Peso', 'Weight')}</span>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.rubyFontWeight}
							onchange={markDirty}
							min="100"
							max="900"
							step="50"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Espaço acima (px)', 'Gap above (px)')}</span>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.rubyGap}
							onchange={markDirty}
							min="0"
							max="200"
						/>
					</label>
				</div>
				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Cor ativa', 'Active color')}</span>
						<div class="mt-1 flex items-center gap-2">
							<input
								type="color"
								class="h-8 w-8 shrink-0 cursor-pointer rounded border border-zinc-600 bg-zinc-800"
								bind:value={style.rubyColor}
								onchange={markDirty}
							/>
							<input
								type="text"
								class="block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
								bind:value={style.rubyColor}
								oninput={markDirty}
							/>
						</div>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Cor inativa', 'Inactive color')}</span>
						<div class="mt-1 flex items-center gap-2">
							<input
								type="color"
								class="h-8 w-8 shrink-0 cursor-pointer rounded border border-zinc-600 bg-zinc-800"
								bind:value={style.rubyDarkColor}
								onchange={markDirty}
							/>
							<input
								type="text"
								class="block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
								bind:value={style.rubyDarkColor}
								oninput={markDirty}
							/>
						</div>
					</label>
				</div>
				<div class="grid grid-cols-[1fr_auto] gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Cor do contorno', 'Outline color')}</span>
						<div class="mt-1 flex items-center gap-2">
							<input
								type="color"
								class="h-8 w-8 shrink-0 cursor-pointer rounded border border-zinc-600 bg-zinc-800"
								bind:value={style.rubyOutlineColor}
								onchange={markDirty}
							/>
							<input
								type="text"
								class="block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
								bind:value={style.rubyOutlineColor}
								oninput={markDirty}
							/>
						</div>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Largura do contorno', 'Outline width')}</span>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.rubyOutlineWidth}
							onchange={markDirty}
							min="0"
							max="20"
						/>
					</label>
				</div>
			</fieldset>

			<fieldset class="space-y-2">
				<legend class="font-semibold text-zinc-300"
					>{t('Sublinha de tradução', 'Translation subline')}</legend
				>
				<p class="text-xs text-zinc-500">
					{t(
						'Legenda sem tempo desenhada abaixo da letra principal. Sempre totalmente visível enquanto a linha está na tela; some junto com a linha.',
						'Untimed caption drawn below primary lyrics. Always fully visible while the primary line is on screen; fades with line.',
					)}
				</p>
				<label class="block">
					<span class="text-xs text-zinc-400"
						>{t('Família da fonte (vazio = herdar)', 'Font family (blank = inherit)')}</span
					>
					<input
						type="text"
						class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
						bind:value={style.trFontFamily}
						oninput={markDirty}
						placeholder={style.fontFamily}
					/>
				</label>
				<div class="grid grid-cols-4 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Estilo', 'Style')}</span>
						<select
							class="mt-1 block w-full rounded bg-zinc-800 px-2 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.trFontStyle}
							onchange={markDirty}
						>
							<option value="normal">{t('Normal', 'Normal')}</option>
							<option value="italic">{t('Itálico', 'Italic')}</option>
							<option value="oblique">{t('Oblíquo', 'Oblique')}</option>
						</select>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400"
							>{t('Tamanho (× do texto)', 'Size (× text size)')}</span
						>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.trSize}
							onchange={markDirty}
							min="0.1"
							max="2"
							step="0.05"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Peso', 'Weight')}</span>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.trFontWeight}
							onchange={markDirty}
							min="100"
							max="900"
							step="50"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Espaço abaixo (px)', 'Gap below (px)')}</span>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.trGap}
							onchange={markDirty}
							min="0"
							max="200"
						/>
					</label>
				</div>
				<label class="block">
					<span class="text-xs text-zinc-400">{t('Cor do texto', 'Text color')}</span>
					<div class="mt-1 flex items-center gap-2">
						<input
							type="color"
							class="h-8 w-8 shrink-0 cursor-pointer rounded border border-zinc-600 bg-zinc-800"
							bind:value={style.trColor}
							onchange={markDirty}
						/>
						<input
							type="text"
							class="block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.trColor}
							oninput={markDirty}
						/>
					</div>
				</label>
				<div class="grid grid-cols-[1fr_auto] gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Cor do contorno', 'Outline color')}</span>
						<div class="mt-1 flex items-center gap-2">
							<input
								type="color"
								class="h-8 w-8 shrink-0 cursor-pointer rounded border border-zinc-600 bg-zinc-800"
								bind:value={style.trOutlineColor}
								onchange={markDirty}
							/>
							<input
								type="text"
								class="block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
								bind:value={style.trOutlineColor}
								oninput={markDirty}
							/>
						</div>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">{t('Largura do contorno', 'Outline width')}</span>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.trOutlineWidth}
							onchange={markDirty}
							min="0"
							max="20"
						/>
					</label>
				</div>
			</fieldset>

			<hr class="mb-6 border-zinc-700" />

			<fieldset class="space-y-2">
				<legend class="font-semibold text-zinc-300"
					>{t('Configurações do app', 'App Settings')}</legend
				>

				<div class="flex items-center justify-between">
					<div>
						<span class="text-sm text-zinc-300">{t('Deslocamento de áudio', 'Audio offset')}</span>
						<p class="text-xs text-zinc-500">{appSettings.audioOffsetMs} ms</p>
					</div>
					<button
						class="cursor-pointer rounded bg-zinc-700 px-3 py-1.5 text-sm font-medium text-zinc-200 transition-colors hover:bg-zinc-600"
						onclick={() => calibrationDialog?.open()}
					>
						{t('Calibrar…', 'Calibrate…')}
					</button>
				</div>

				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400"
							>{t('Largura do painel esquerdo (px)', 'Left panel width (px)')}</span
						>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={appSettings.leftPanelWidth}
							onchange={saveAppSettings}
							min="240"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400"
							>{t('Altura da timeline (px)', 'Timeline height (px)')}</span
						>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={appSettings.timelineHeight}
							onchange={saveAppSettings}
							min="80"
						/>
					</label>
				</div>
			</fieldset>
		</div>
	{:else}
		<p class="text-zinc-500">{t('Nenhum projeto carregado.', 'No project loaded.')}</p>
	{/if}
</div>

<OffsetCalibrationDialog bind:this={calibrationDialog} />
