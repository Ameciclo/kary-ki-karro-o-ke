<script lang="ts">
	import { getPageTransitionType, setupPageTransitions } from '$lib/transition'
	import { Toaster } from 'svelte-french-toast'

	let { children } = $props()

	setupPageTransitions(getPageTransitionType)
</script>

<svelte:head>
	<title>{import.meta.env.DEV && '[dev] '}kary</title>
</svelte:head>

<div class="app scheme-dark">
	<Toaster />
	<main>{@render children()}</main>
</div>

<style>
	@import './layout.css';
	@import './transition.css';
</style>
