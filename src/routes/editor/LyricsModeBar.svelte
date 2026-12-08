<script lang="ts">
	import { appSettings, editorState, setActiveLyrics, setParodyMode } from './state.svelte'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)
	const parodyMode = $derived(appSettings.parodyMode)
	const active = $derived(editorState.project?.activeLyrics ?? 'original')
</script>

{#if editorState.project}
	<div
		class="flex flex-wrap items-center gap-2 border-b px-3 py-1.5 text-xs transition-colors
			{parodyMode ? 'border-pink-900/60 bg-pink-950/20' : 'border-zinc-700 bg-zinc-900/60'}"
	>
		<button
			role="switch"
			aria-checked={parodyMode}
			class="flex cursor-pointer items-center gap-1.5 rounded px-2 py-1 font-medium transition-colors
				{parodyMode
				? active === 'parody'
					? 'bg-pink-900/50 text-pink-100 ring-1 ring-pink-700/70 ring-inset'
					: 'bg-sky-900/50 text-sky-100 ring-1 ring-sky-700/70 ring-inset'
				: 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'}"
			onclick={() => setParodyMode(!parodyMode)}
			title={t(
				'Ativa a segunda letra, o diagnóstico e a escolha da versão usada na prévia/exportação',
				'Enables the second lyrics version, diagnostics and the active-version switch',
			)}
		>
			<span
				class="h-1.5 w-1.5 rounded-full
					{parodyMode ? (active === 'parody' ? 'bg-pink-400' : 'bg-sky-400') : 'bg-zinc-600'}"
			></span>
			{parodyMode ? t('Modo paródia ativo', 'Parody mode on') : t('Modo paródia', 'Parody mode')}
		</button>

		{#if parodyMode}
			<div class="flex items-center gap-1.5">
				<span class="text-[11px] text-zinc-500">{t('Versão ativa', 'Active version')}:</span>
				<div class="inline-flex overflow-hidden rounded border border-zinc-700">
					<button
						class="cursor-pointer px-2 py-1 transition-colors
							{active === 'original'
							? 'bg-sky-700 text-white'
							: 'bg-zinc-900/40 text-zinc-400 hover:text-sky-200'}"
						onclick={() => setActiveLyrics('original')}
					>
						Original
					</button>
					<button
						class="cursor-pointer border-l border-zinc-700 px-2 py-1 transition-colors
							{active === 'parody'
							? 'bg-pink-800/70 text-pink-50'
							: 'bg-zinc-900/40 text-zinc-400 hover:text-pink-200'}"
						onclick={() => setActiveLyrics('parody')}
					>
						Paródia
					</button>
				</div>
			</div>
			<span class="ml-auto hidden text-[10px] text-pink-300/70 sm:inline">
				{t('sincronia compartilhada por linha/frase', 'line/phrase timing shared by both')}
			</span>
		{/if}
	</div>
{/if}
