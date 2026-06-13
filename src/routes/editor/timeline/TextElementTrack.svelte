<script lang="ts">
	import { editorState } from '../state.svelte'
	import { LANE_HEIGHT, packLanes } from './lanes'
	import TextElementBox from './TextElementBox.svelte'

	let {
		pixelsPerSecond,
		timelineWidth,
	}: {
		pixelsPerSecond: number
		timelineWidth: number
	} = $props()

	let elements = $derived(editorState.project?.textElements ?? [])

	let live = $derived(
		packLanes(
			elements,
			(e) => e.start,
			(e) => e.start + e.duration,
		),
	)

	// Frozen lane map captured at drag start; cleared on drag end so lanes only
	// re-pack once the drag settles (no mid-drag row jumping).
	let frozen = $state<Map<string, number> | null>(null)

	let laneOf = $derived.by(() => {
		if (frozen) return frozen
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const map = new Map<string, number>()
		for (const { item, lane } of live.assignments) map.set(item.id, lane)
		return map
	})

	let laneCount = $derived(frozen ? Math.max(1, ...frozen.values(), 0) + 1 : live.laneCount)

	let dragging = $state(false)

	function onDragStart() {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const snapshot = new Map<string, number>()
		for (const { item, lane } of live.assignments) snapshot.set(item.id, lane)
		frozen = snapshot
		dragging = true
	}

	function onDragEnd() {
		frozen = null
		dragging = false
	}
</script>

{#if dragging}
	<div class="fixed inset-0 z-9999 cursor-grabbing"></div>
{/if}

<div
	class="relative border-b border-zinc-800"
	style="width: {timelineWidth}px; height: {laneCount * LANE_HEIGHT}px;"
>
	{#each elements as element, id (element.id)}
		<TextElementBox
			{pixelsPerSecond}
			lane={laneOf.get(element.id) ?? 0}
			bind:element={editorState.project!.textElements[id]}
			{onDragStart}
			{onDragEnd}
		/>
	{/each}
</div>
