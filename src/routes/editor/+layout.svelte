<script lang="ts">
	import { goto } from '$app/navigation'
	import { getLastOpenedProject } from '$lib/kary/storage'
	import { onMount } from 'svelte'
	import { appSettings, editorState, openProject } from './state.svelte'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	import { resolve } from '$app/paths'

	let { children } = $props()
	let loaded = $state(false)

	onMount(async () => {
		if (!editorState.projectId) {
			const projectId = getLastOpenedProject()
			if (projectId) {
				const ok = await openProject(projectId)
				if (!ok) {
					await goto(resolve('/?home' as '/'))
					return
				}
			} else {
				await goto(resolve('/?home' as '/'))
				return
			}
		}
		loaded = true
	})
</script>

{#if loaded}
	<div class="flex h-screen flex-col overflow-hidden">
		{@render children()}
	</div>
{:else}
	<div class="flex h-screen items-center justify-center">
		<p class="text-zinc-500">{t('Carregando projeto...', 'Loading project...')}</p>
	</div>
{/if}
