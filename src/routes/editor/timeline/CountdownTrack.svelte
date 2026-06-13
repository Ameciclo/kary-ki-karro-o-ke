<script lang="ts">
	import { editorState } from '../state.svelte'
	import CountdownBox from './CountdownBox.svelte'
	import { LANE_HEIGHT, packLanes } from './lanes'

	let {
		pixelsPerSecond,
		timelineWidth,
	}: {
		pixelsPerSecond: number
		timelineWidth: number
	} = $props()

	let countdowns = $derived(editorState.project?.countdowns ?? [])

	let live = $derived(
		packLanes(
			countdowns,
			(c) => c.start,
			(c) => c.end,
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
	{#each countdowns as countdown, id (countdown.id)}
		<CountdownBox
			{pixelsPerSecond}
			lane={laneOf.get(countdown.id) ?? 0}
			bind:countdown={editorState.project!.countdowns[id]}
			{onDragStart}
			{onDragEnd}
		/>
	{/each}
</div>
