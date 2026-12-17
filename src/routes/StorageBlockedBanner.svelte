<script lang="ts">
	import { onMount } from 'svelte'
	import { appSettings } from './editor/state.svelte'
	import { opfsAvailable } from '$lib/kary/storage'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	/**
	 * Warns when the browser blocks OPFS (e.g. private/incognito windows):
	 * projects and media cannot be saved at all in this mode.
	 */
	let blocked = $state(false)

	onMount(async () => {
		blocked = !(await opfsAvailable())
	})
</script>

{#if blocked}
	<div
		class="rounded border border-amber-800/70 bg-amber-950/40 px-4 py-3 text-sm text-amber-200"
		role="alert"
	>
		{t(
			'Este modo do navegador (ex.: janela anônima/privativa) bloqueia o armazenamento local — projetos e mídias não podem ser salvos. Abra o Ki-Karro-Okê em uma janela normal.',
			'This browser mode (e.g. private/incognito window) blocks local storage — projects and media cannot be saved. Open Ki-Karro-Okê in a normal window.',
		)}
	</div>
{/if}
