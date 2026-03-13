<script lang="ts">
	import WarningIcon from 'phosphor-svelte/lib/WarningIcon'
	import WarningCircleIcon from 'phosphor-svelte/lib/WarningCircleIcon'
	import CheckCircleIcon from 'phosphor-svelte/lib/CheckCircleIcon'
	import CaretUpIcon from 'phosphor-svelte/lib/CaretUpIcon'
	import CaretDownIcon from 'phosphor-svelte/lib/CaretDownIcon'
	import { layoutIssues } from './state.svelte'

	let {
		height,
		minimized,
		ontoggle,
	}: { height: number; minimized: boolean; ontoggle: () => void } = $props()

	const errors = $derived(layoutIssues.list.filter((i) => i.severity === 'error'))
	const warnings = $derived(layoutIssues.list.filter((i) => i.severity === 'warning'))
</script>

<div
	class="flex flex-col overflow-hidden border-t border-zinc-700 bg-zinc-900"
	style={minimized ? '' : `height: ${height}px`}
>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="flex cursor-pointer items-center gap-3 border-b border-zinc-700 px-3 py-1.5 select-none"
		ondblclick={ontoggle}
	>
		<span class="text-xs font-semibold tracking-wide text-zinc-400 uppercase">Problems</span>
		{#if errors.length > 0}
			<span class="flex items-center gap-1 text-xs text-red-400">
				<WarningCircleIcon class="size-3.5" weight="fill" />
				{errors.length}
			</span>
		{/if}
		{#if warnings.length > 0}
			<span class="flex items-center gap-1 text-xs text-yellow-400">
				<WarningIcon class="size-3.5" weight="fill" />
				{warnings.length}
			</span>
		{/if}
		{#if layoutIssues.list.length === 0}
			<span class="flex items-center gap-1 text-xs text-green-400">
				<CheckCircleIcon class="size-3.5" weight="fill" />
				No problems
			</span>
		{/if}
		<button
			class="ml-auto cursor-pointer text-zinc-500 hover:text-zinc-300"
			onclick={(e) => {
				e.stopPropagation()
				ontoggle()
			}}
			aria-label={minimized ? 'Expand problems panel' : 'Minimize problems panel'}
		>
			{#if minimized}
				<CaretUpIcon class="size-3.5" />
			{:else}
				<CaretDownIcon class="size-3.5" />
			{/if}
		</button>
	</div>

	{#if !minimized}
		<div class="min-h-0 flex-1 overflow-y-auto">
			{#if layoutIssues.list.length === 0}
				<div class="flex items-center justify-center p-4 text-sm text-zinc-500">
					No layout issues detected.
				</div>
			{:else}
				<ul class="divide-y divide-zinc-800">
					{#each layoutIssues.list as issue (issue.id)}
						<li class="flex gap-2.5 px-3 py-2">
							{#if issue.severity === 'error'}
								<WarningCircleIcon class="mt-0.5 size-4 shrink-0 text-red-400" weight="fill" />
							{:else}
								<WarningIcon class="mt-0.5 size-4 shrink-0 text-yellow-400" weight="fill" />
							{/if}
							<div class="min-w-0">
								<p
									class="text-sm leading-snug {issue.severity === 'error'
										? 'text-red-300'
										: 'text-yellow-300'}"
								>
									{issue.message}
								</p>
								<p class="mt-0.5 text-xs leading-snug text-zinc-500">
									{issue.suggestion}
								</p>
							</div>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	{/if}
</div>
