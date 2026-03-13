<script lang="ts">
	import MonacoEditor from '$lib/components/MonacoEditor.svelte'
	import { editorState, markDirty, layoutIssues } from './state.svelte'

	function handleChange(value: string) {
		if (editorState.project) {
			editorState.project.lyrics = value
			markDirty()
		}
	}
</script>

<div class="flex h-full flex-col">
	{#if editorState.project}
		<MonacoEditor
			value={editorState.project.lyrics}
			onchange={handleChange}
			lyricsLineNumbers
			overlay={editorState.project.overlay}
			layoutIssues={layoutIssues.list}
		/>
	{:else}
		<p class="text-zinc-500">No project loaded.</p>
	{/if}
</div>
