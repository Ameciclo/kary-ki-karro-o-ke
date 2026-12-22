<script lang="ts">
	import { getPageTransitionType, setupPageTransitions } from '$lib/transition'
	import { Toaster } from 'svelte-french-toast'
	import { appSettings } from './editor/state.svelte'

	let { children } = $props()

	setupPageTransitions(getPageTransitionType)

	$effect(() => {
		const theme = appSettings.theme
		document.documentElement.dataset.theme = theme
		document.documentElement.style.colorScheme = theme === 'light' ? 'light' : 'dark'
	})
</script>

<svelte:head>
	<title>{import.meta.env.DEV && '[dev] '}kary</title>
</svelte:head>

<div class="app {appSettings.theme === 'light' ? 'scheme-light' : 'scheme-dark'}">
	<Toaster />
	<main>{@render children()}</main>
</div>

<style>
	@import './layout.css';
	@import './transition.css';
</style>
