<script lang="ts">
	import {
		appSettings,
		editorState,
		flushSave,
		setParodyMode,
		updateLyricsVersion,
	} from './state.svelte'
	import { saveWizard } from '$lib/kary/wizard'
	import { pluginsUi } from './plugins-panel-state.svelte'
	import PluginsPanel from './PluginsPanel.svelte'
	import MediaPanel from './MediaPanel.svelte'

	let { initialStep = 0, onclose }: { initialStep?: number; onclose: () => void } = $props()
	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)
	let step = $state(0)
	let tool = $state('')
	let saving = $state(false)
	let error = $state('')
	let initialized = false
	const blocked = $derived(saving || pluginsUi.busy || !!pluginsUi.pending)
	const names = $derived([
		t('Música', 'Music'),
		t('Letra original', 'Original lyrics'),
		t('Separar voz', 'Separate vocals'),
		t('Sincronizar', 'Sync'),
		t('Paródia', 'Parody'),
		t('Revisão', 'Review'),
	])

	$effect(() => {
		if (!initialized) {
			step = initialStep
			initialized = true
		}
	})
	$effect(() => {
		if (pluginsUi.pending && !tool) tool = pluginsUi.pending.plugin.id
	})

	async function move(next: number, close = false) {
		if (blocked || !editorState.projectId) return
		saving = true
		error = ''
		try {
			await flushSave()
			saveWizard(editorState.projectId, { step: next, open: !close })
			if (close) onclose()
			else {
				step = next
				tool = ''
			}
		} catch (cause) {
			error =
				t(
					'Não foi possível salvar o projeto ou o progresso: ',
					'Could not save project or progress: ',
				) + String(cause)
		} finally {
			saving = false
		}
	}

	function editParody(value: string) {
		setParodyMode(true)
		updateLyricsVersion('parody', value)
	}
</script>

<div
	class="fixed inset-0 z-200 flex flex-col bg-zinc-950 text-zinc-100"
	role="region"
	aria-label={t('Assistente de criação', 'Creation wizard')}
>
	<header
		class="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-700 px-5 py-3"
	>
		<div>
			<h1 class="font-semibold">{t('Assistente de criação', 'Creation wizard')}</h1>
			<p class="text-xs text-zinc-400">{step + 1} / {names.length} · {names[step]}</p>
		</div>
		<button
			class="rounded bg-zinc-800 px-3 py-2 text-sm disabled:opacity-40"
			disabled={blocked}
			onclick={() => move(step, true)}
		>
			{t('Abrir editor agora', 'Open editor now')}
		</button>
	</header>
	<nav
		class="shrink-0 overflow-x-auto border-b border-zinc-800 px-4 py-3"
		aria-label={t('Etapas do assistente', 'Wizard steps')}
	>
		<ol class="mx-auto flex w-max max-w-5xl min-w-full items-center justify-between gap-2">
			{#each names as name, index (index)}
				<li
					class="flex items-center gap-2 text-xs {index === step
						? 'font-semibold text-sky-200'
						: 'text-zinc-500'}"
					aria-current={index === step ? 'step' : undefined}
				>
					<span
						class="flex size-7 shrink-0 items-center justify-center rounded-full border {index ===
						step
							? 'border-sky-400 bg-sky-900/60 text-sky-100'
							: index < step
								? 'border-zinc-500 text-zinc-300'
								: 'border-zinc-700'}">{index + 1}</span
					>
					<span class="whitespace-nowrap">{name}</span>
					{#if index < names.length - 1}<span aria-hidden="true" class="ml-2 text-zinc-600">›</span
						>{/if}
				</li>
			{/each}
		</ol>
	</nav>
	<div class="min-h-0 flex-1 overflow-auto p-4">
		<div class="mx-auto max-w-5xl space-y-4">
			{#if step === 0}
				<h2 class="text-lg font-semibold">{t('Música e informações', 'Music and information')}</h2>
				<p class="text-sm text-zinc-400">
					{t(
						'O projeto já foi criado. Adicione uma faixa aqui ou pule e adicione depois no editor.',
						'The project is already created. Add a track here, or skip and add it later in the editor.',
					)}
				</p>
				<button
					class="rounded bg-zinc-800 px-3 py-2 text-sm"
					disabled={blocked}
					onclick={() => (tool = 'audio.download-music')}
					>{t('Buscar ou baixar música', 'Search or download music')}</button
				>
				<MediaPanel />
			{:else if step === 1}
				<h2 class="text-lg font-semibold">{t('Letra original', 'Original lyrics')}</h2>
				<p class="text-sm text-zinc-400">
					{t(
						'Escreva ou cole a letra, ou escolha uma ferramenta. Confira o resultado antes de aplicá-lo.',
						'Type or paste lyrics, or choose a tool. Review the result before applying it.',
					)}
				</p>
				<textarea
					class="min-h-40 w-full rounded border border-zinc-700 bg-zinc-900 p-3 text-sm"
					aria-label={t('Letra original', 'Original lyrics')}
					value={editorState.project?.lyrics ?? ''}
					oninput={(e) => updateLyricsVersion('original', e.currentTarget.value)}
				></textarea>
				<div class="flex flex-wrap gap-2">
					<button
						class="rounded bg-zinc-800 px-3 py-2 text-sm"
						disabled={blocked}
						onclick={() => (tool = 'lyrics.lrclib')}>{t('Buscar letra', 'Find lyrics')}</button
					>
					<button
						class="rounded bg-zinc-800 px-3 py-2 text-sm"
						disabled={blocked}
						onclick={() => (tool = 'lyrics.import-file')}
						>{t('Importar arquivo', 'Import file')}</button
					>
					<button
						class="rounded bg-zinc-800 px-3 py-2 text-sm"
						disabled={blocked}
						onclick={() => (tool = 'audio.transcribe')}
						>{t('Transcrever áudio', 'Transcribe audio')}</button
					>
				</div>
			{:else if step === 2}
				<h2 class="text-lg font-semibold">
					{t('Separar voz e instrumental', 'Separate voice and instrumental')}
				</h2>
				<p class="text-sm text-zinc-400">
					{t(
						'Opcional. Exige áudio e servidor. Escolha a faixa e confirme a importação dos resultados.',
						'Optional. Requires audio and a server. Choose a track and confirm which results to import.',
					)}
				</p>
				<button
					class="rounded bg-zinc-800 px-3 py-2 text-sm"
					disabled={blocked}
					onclick={() => (tool = 'audio.separate-voice')}
					>{t('Abrir separador', 'Open separator')}</button
				>
			{:else if step === 3}
				<h2 class="text-lg font-semibold">{t('Sincronizar', 'Sync')}</h2>
				<p class="text-sm text-zinc-400">
					{t(
						'Se a letra já veio sincronizada, você pode manter os tempos. O alinhamento usa a versão ativa e pede confirmação antes de substituir a sincronia.',
						'If the lyrics already have timing, you can keep it. Alignment uses the active version and asks before replacing timing.',
					)}
				</p>
				<p class="text-xs text-zinc-400">
					{t('Versão ativa:', 'Active version:')}
					{editorState.project?.activeLyrics === 'parody'
						? t('Paródia', 'Parody')
						: t('Original', 'Original')}
				</p>
				<button
					class="rounded bg-zinc-800 px-3 py-2 text-sm"
					disabled={blocked}
					onclick={() => (tool = 'audio.align-lyrics')}
					>{t('Abrir alinhamento', 'Open alignment')}</button
				>
				<p class="text-sm text-zinc-400">
					{t(
						'Para marcação manual e quebra de linhas, abra o editor completo ao finalizar.',
						'For manual timing and line breaking, open the full editor when finished.',
					)}
				</p>
			{:else if step === 4}
				<h2 class="text-lg font-semibold">{t('Paródia (opcional)', 'Parody (optional)')}</h2>
				<p class="text-sm text-zinc-400">
					{t(
						'Escreva agora ou continue depois no editor. A letra original não será substituída.',
						'Write now or continue later in the editor. The original lyrics will not be replaced.',
					)}
				</p>
				<label class="block text-sm"
					>{t('Letra original', 'Original lyrics')}
					<textarea
						class="mt-1 min-h-32 w-full rounded border border-zinc-700 bg-zinc-900 p-3"
						readonly
						value={editorState.project?.lyrics ?? ''}
					></textarea>
				</label>
				<label class="block text-sm"
					>{t('Paródia', 'Parody')}
					<textarea
						class="mt-1 min-h-40 w-full rounded border border-zinc-700 bg-zinc-900 p-3"
						value={editorState.project?.parodyLyrics ?? ''}
						oninput={(e) => editParody(e.currentTarget.value)}
					></textarea>
				</label>
				<button
					class="rounded bg-zinc-800 px-3 py-2 text-sm"
					onclick={() => {
						if (
							editorState.project?.lyrics &&
							(!editorState.project.parodyLyrics ||
								window.confirm(
									t(
										'Substituir a paródia atual pela letra original?',
										'Replace the current parody with the original lyrics?',
									),
								))
						)
							editParody(editorState.project.lyrics)
					}}>{t('Copiar original para paródia', 'Copy original to parody')}</button
				>
			{:else}
				<h2 class="text-lg font-semibold">{t('Revisão', 'Review')}</h2>
				<ul class="space-y-2 text-sm text-zinc-300">
					<li>
						{t('Projeto:', 'Project:')}
						{editorState.project?.metadata.title} — {editorState.project?.metadata.artist}
					</li>
					<li>{t('Faixas de áudio:', 'Audio tracks:')} {editorState.project?.audio.length ?? 0}</li>
					<li>
						{t('Letra original:', 'Original lyrics:')}
						{editorState.project?.lyrics.trim()
							? t('preenchida', 'present')
							: t('não preenchida', 'empty')}
					</li>
					<li>
						{t('Linhas sincronizadas:', 'Timed lines:')}
						{editorState.project?.timing.length ?? 0}
					</li>
					<li>
						{t('Paródia:', 'Parody:')}
						{editorState.project?.parodyLyrics.trim()
							? t('preenchida', 'present')
							: t('não preenchida', 'empty')}
					</li>
				</ul>
				<p class="text-sm text-zinc-400">
					{t(
						'Confira tempos, faixas e visual no editor antes de exportar.',
						'Review timing, tracks and visuals in the editor before exporting.',
					)}
				</p>
			{/if}
			{#if tool}
				<div class="h-[32rem] overflow-hidden rounded border border-zinc-700">
					{#key tool}<PluginsPanel initialPluginId={tool} />{/key}
				</div>
			{/if}
		</div>
	</div>
	<footer class="shrink-0 border-t border-zinc-700 bg-zinc-950 px-4 py-3">
		<div class="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-3">
			<button
				class="rounded bg-zinc-800 px-3 py-2 disabled:opacity-40"
				disabled={blocked || step === 0}
				onclick={() => move(step - 1)}>{t('Voltar', 'Back')}</button
			>
			{#if step < names.length - 1}
				<button
					class="rounded bg-sky-700 px-3 py-2 disabled:opacity-40"
					disabled={blocked}
					onclick={() => move(step + 1)}>{t('Continuar / Pular', 'Continue / Skip')}</button
				>
			{:else}
				<button
					class="rounded bg-sky-700 px-3 py-2 disabled:opacity-40"
					disabled={blocked}
					onclick={() => move(step, true)}>{t('Finalizar no editor', 'Finish in editor')}</button
				>
			{/if}
			{#if pluginsUi.busy || pluginsUi.pending}<span class="text-xs text-amber-300"
					>{t(
						'Aguarde a tarefa e escolha ou cancele o resultado antes de sair desta etapa.',
						'Wait for the task and choose or cancel its result before leaving this step.',
					)}</span
				>{/if}
			{#if error}<span role="alert" class="text-xs text-red-300">{error}</span>{/if}
		</div>
	</footer>
</div>
