<script lang="ts">
	import { appSettings, editorState, markDirty, saveAppSettings } from './state.svelte'
	import OffsetCalibrationDialog from './OffsetCalibrationDialog.svelte'

	let calibrationDialog = $state<ReturnType<typeof OffsetCalibrationDialog>>()
</script>

<div class="p-4">
	{#if editorState.project}
		{@const style = editorState.project.style}
		{@const overlay = editorState.project.overlay}
		<div class="space-y-8">
			<fieldset class="space-y-2">
				<legend class="font-semibold text-zinc-300">Project</legend>
				<label class="block">
					<span class="text-xs text-zinc-400"
						>{appSettings.parodyMode ? 'Original title' : 'Title'}</span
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
						<span class="text-xs text-pink-300">Parody title</span>
						<input
							type="text"
							class="mt-1 block w-full rounded border border-pink-900/60 bg-zinc-800 px-3 py-1.5 text-sm text-pink-100 outline-none placeholder:text-zinc-600 focus:ring-1 focus:ring-pink-500"
							bind:value={editorState.project.metadata.parodyTitle}
							oninput={markDirty}
							placeholder="Nome da paródia"
						/>
					</label>
				{/if}
				<label class="block">
					<span class="text-xs text-zinc-400">Artist</span>
					<input
						type="text"
						class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
						bind:value={editorState.project.metadata.artist}
						oninput={markDirty}
					/>
				</label>
				<label class="block">
					<span class="text-xs text-zinc-400">Creator</span>
					<input
						type="text"
						class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
						bind:value={editorState.project.metadata.creator}
						oninput={markDirty}
					/>
				</label>
			</fieldset>

			<fieldset class="space-y-2">
				<legend class="font-semibold text-zinc-300">Overlay</legend>
				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">Max lines</span>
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
						<span class="text-xs text-zinc-400">Batch size</span>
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
						<span class="text-xs text-zinc-400">Predraw (s)</span>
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
						<span class="text-xs text-zinc-400">Postdraw (s)</span>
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
						<span class="text-xs text-zinc-400">Fade (s)</span>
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
				<legend class="font-semibold text-zinc-300">Layout</legend>
				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">Text alignment</span>
						<select
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.textAlign}
							onchange={markDirty}
						>
							<option value="left">Left</option>
							<option value="center">Center</option>
							<option value="right">Right</option>
						</select>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">Vertical position</span>
						<select
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.verticalPosition}
							onchange={markDirty}
						>
							<option value="top">Top</option>
							<option value="middle">Middle</option>
							<option value="bottom">Bottom</option>
						</select>
					</label>
				</div>
				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">Line spacing (px)</span>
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
						<span class="text-xs text-zinc-400">Padding (px)</span>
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
				<legend class="font-semibold text-zinc-300">Font</legend>
				<label class="block">
					<span class="text-xs text-zinc-400">Family</span>
					<input
						type="text"
						class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
						bind:value={style.fontFamily}
						oninput={markDirty}
					/>
				</label>
				<div class="grid grid-cols-4 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">Style</span>
						<select
							class="mt-1 block w-full rounded bg-zinc-800 px-2 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.fontStyle}
							onchange={markDirty}
						>
							<option value="normal">Normal</option>
							<option value="italic">Italic</option>
							<option value="oblique">Oblique</option>
						</select>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">Size (px)</span>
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
						<span class="text-xs text-zinc-400">Weight</span>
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
						<span class="text-xs text-zinc-400">Letter spacing</span>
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
				<legend class="font-semibold text-zinc-300">Colors</legend>
				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">Active text color</span>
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
						<span class="text-xs text-zinc-400">Inactive text color</span>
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
						<span class="text-xs text-zinc-400">Outline color</span>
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
						<span class="text-xs text-zinc-400">Outline width</span>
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
				<legend class="font-semibold text-zinc-300">Ruby subline</legend>
				<p class="text-xs text-zinc-500">
					Word-aligned annotation drawn above primary lyrics (e.g. pinyin, furigana). Inherits
					per-word karaoke wipe.
				</p>
				<label class="block">
					<span class="text-xs text-zinc-400">Font family (blank = inherit)</span>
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
						<span class="text-xs text-zinc-400">Style</span>
						<select
							class="mt-1 block w-full rounded bg-zinc-800 px-2 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.rubyFontStyle}
							onchange={markDirty}
						>
							<option value="normal">Normal</option>
							<option value="italic">Italic</option>
							<option value="oblique">Oblique</option>
						</select>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">Size (× text size)</span>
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
						<span class="text-xs text-zinc-400">Weight</span>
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
						<span class="text-xs text-zinc-400">Gap above (px)</span>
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
						<span class="text-xs text-zinc-400">Active color</span>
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
						<span class="text-xs text-zinc-400">Inactive color</span>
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
						<span class="text-xs text-zinc-400">Outline color</span>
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
						<span class="text-xs text-zinc-400">Outline width</span>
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
				<legend class="font-semibold text-zinc-300">Translation subline</legend>
				<p class="text-xs text-zinc-500">
					Untimed caption drawn below primary lyrics. Always fully visible while the primary line is
					on screen; fades with line.
				</p>
				<label class="block">
					<span class="text-xs text-zinc-400">Font family (blank = inherit)</span>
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
						<span class="text-xs text-zinc-400">Style</span>
						<select
							class="mt-1 block w-full rounded bg-zinc-800 px-2 py-1.5 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={style.trFontStyle}
							onchange={markDirty}
						>
							<option value="normal">Normal</option>
							<option value="italic">Italic</option>
							<option value="oblique">Oblique</option>
						</select>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">Size (× text size)</span>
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
						<span class="text-xs text-zinc-400">Weight</span>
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
						<span class="text-xs text-zinc-400">Gap below (px)</span>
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
					<span class="text-xs text-zinc-400">Text color</span>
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
						<span class="text-xs text-zinc-400">Outline color</span>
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
						<span class="text-xs text-zinc-400">Outline width</span>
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
				<legend class="font-semibold text-zinc-300">App Settings</legend>

				<div class="flex items-center justify-between">
					<div>
						<span class="text-sm text-zinc-300">Audio offset</span>
						<p class="text-xs text-zinc-500">{appSettings.audioOffsetMs} ms</p>
					</div>
					<button
						class="cursor-pointer rounded bg-zinc-700 px-3 py-1.5 text-sm font-medium text-zinc-200 transition-colors hover:bg-zinc-600"
						onclick={() => calibrationDialog?.open()}
					>
						Calibrate…
					</button>
				</div>

				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">Left panel width (px)</span>
						<input
							type="number"
							class="mt-1 block w-full rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-200 tabular-nums outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={appSettings.leftPanelWidth}
							onchange={saveAppSettings}
							min="240"
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">Timeline height (px)</span>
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
		<p class="text-zinc-500">No project loaded.</p>
	{/if}
</div>

<OffsetCalibrationDialog bind:this={calibrationDialog} />
