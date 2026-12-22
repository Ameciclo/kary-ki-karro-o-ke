<script lang="ts">
	import type { AppLanguage, AppTheme } from '$lib/kary/settings'

	let {
		value,
		language = 'pt',
		onChange,
	}: {
		value: AppTheme
		language?: AppLanguage
		onChange: (theme: AppTheme) => void
	} = $props()

	const options: { id: AppTheme; pt: string; en: string }[] = [
		{ id: 'dark', pt: 'Escuro', en: 'Dark' },
		{ id: 'light', pt: 'Claro', en: 'Light' },
		{ id: 'ameciclo', pt: 'Ameciclo', en: 'Ameciclo' },
	]
</script>

<div
	class="flex gap-1 rounded border border-zinc-700 bg-zinc-800 p-1"
	role="group"
	aria-label={language === 'pt' ? 'Tema' : 'Theme'}
>
	{#each options as option (option.id)}
		<button
			type="button"
			class="flex-1 cursor-pointer rounded px-2 py-1 text-xs transition-colors {value === option.id
				? 'bg-zinc-600 font-medium text-white'
				: 'text-zinc-400 hover:text-zinc-200'}"
			aria-pressed={value === option.id}
			onclick={() => onChange(option.id)}
		>
			{language === 'pt' ? option.pt : option.en}
		</button>
	{/each}
</div>
