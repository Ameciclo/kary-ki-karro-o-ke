<script lang="ts">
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
				<legend class="text-xs font-semibold text-zinc-400">Content</legend>
				<textarea
					class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
					rows="3"
					bind:value={element.text}
					oninput={markDirty}
				></textarea>
			</fieldset>

			<!-- Position -->
			<fieldset class="space-y-1">
				<legend class="text-xs font-semibold text-zinc-400">Position</legend>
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
				<legend class="text-xs font-semibold text-zinc-400">Timing</legend>
				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">Start (s)</span>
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
						<span class="text-xs text-zinc-400">Duration (s)</span>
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
						<span class="text-xs text-zinc-400">Fade In (s)</span>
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
						<span class="text-xs text-zinc-400">Fade Out (s)</span>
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
				<legend class="text-xs font-semibold text-zinc-400">Font</legend>
				<label class="block">
					<span class="text-xs text-zinc-400">Family</span>
					<input
						type="text"
						class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
						bind:value={element.fontFamily}
						oninput={markDirty}
					/>
				</label>
				<div class="grid grid-cols-3 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">Style</span>
						<select
							class="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-zinc-200 outline-none focus:ring-1 focus:ring-zinc-500"
							bind:value={element.fontStyle}
							onchange={markDirty}
						>
							<option value="normal">Normal</option>
							<option value="italic">Italic</option>
							<option value="oblique">Oblique</option>
						</select>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">Weight</span>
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
						<span class="text-xs text-zinc-400">Size (px)</span>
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
				<legend class="text-xs font-semibold text-zinc-400">Color</legend>
				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs text-zinc-400">Text color</span>
						<input
							type="color"
							class="mt-1 h-8 w-full cursor-pointer rounded border border-zinc-600 bg-zinc-800"
							bind:value={element.color}
							oninput={markDirty}
						/>
					</label>
					<label class="block">
						<span class="text-xs text-zinc-400">Outline color</span>
						<input
							type="color"
							class="mt-1 h-8 w-full cursor-pointer rounded border border-zinc-600 bg-zinc-800"
							bind:value={element.outlineColor}
							oninput={markDirty}
						/>
					</label>
				</div>
				<label class="block">
					<span class="text-xs text-zinc-400">Outline width</span>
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
				<legend class="text-xs font-semibold text-zinc-400">Opacity</legend>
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
				Delete Element
			</button>
		</div>
	</EditorPopover>
{/if}
