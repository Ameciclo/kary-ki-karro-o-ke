<script lang="ts">
	import MonacoEditor from '$lib/components/MonacoEditor.svelte'
	import { breakLongLines } from '$lib/kary/lyrics/break-lines'
	import { countLineSyllables } from '$lib/kary/lyrics/syllables'
	import { expandRepeats } from '$lib/kary/lyrics/repeats'
	import { parseLyrics } from '$lib/kary/lyrics/parser'
	import {
		appSettings,
		editorState,
		layoutIssues,
		setParodyMode,
		updateLyricsVersion,
	} from './state.svelte'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	let showOriginal = $state(true)
	let showParody = $state(true)
	let showDelta = $state(true)
	let syncScroll = $state(true)
	let topLine = $state(1)

	const parodyMode = $derived(appSettings.parodyMode)
	const showOrig = $derived(!parodyMode || showOriginal)
	const showPar = $derived(parodyMode && showParody)
	const active = $derived(editorState.project?.activeLyrics ?? 'original')

	const originalLines = $derived(
		editorState.project
			? parseLyrics(editorState.project.lyrics)
					.nodes.filter((n) => n.type === 'lyric')
					.map((n) => (n.type === 'lyric' ? n.text : ''))
			: [],
	)
	const parodyLines = $derived(
		editorState.project
			? parseLyrics(editorState.project.parodyLyrics)
					.nodes.filter((n) => n.type === 'lyric')
					.map((n) => (n.type === 'lyric' ? n.text : ''))
			: [],
	)

	const totalOrig = $derived(
		originalLines.reduce((a, line) => a + (line ? countLineSyllables(line) : 0), 0),
	)
	const totalParody = $derived(
		parodyLines.reduce((a, line) => a + (line ? countLineSyllables(line) : 0), 0),
	)
	const deltaTotal = $derived(totalParody - totalOrig)
	const sameLineCount = $derived(originalLines.length === parodyLines.length)

	/**
	 * Per-line syllable delta, drawn in the parody editor's gutter next to the
	 * line number — replaces the old bottom diagnostics table.
	 */
	const parodyDeltaAnnotations = $derived.by(() => {
		if (!showPar || !showDelta) return undefined
		const annotations = new Map<number, string>()

		const doc = editorState.project ? parseLyrics(editorState.project.parodyLyrics) : null
		if (!doc) return annotations

		let lyricIndex = 0
		for (const node of doc.nodes) {
			if (node.type !== 'lyric') continue
			lyricIndex++

			const original = originalLines[lyricIndex - 1] ?? ''
			const parody = node.text
			if (!parody && !original) continue

			if (!original) {
				if (parody) annotations.set(node.range.start.line, `+${countLineSyllables(parody)}`)
				continue
			}
			if (!parody) {
				annotations.set(node.range.start.line, `-${countLineSyllables(original)}`)
				continue
			}

			const delta = countLineSyllables(parody) - countLineSyllables(original)
			if (delta !== 0) {
				annotations.set(node.range.start.line, `${delta > 0 ? '+' : '-'}${Math.abs(delta)}`)
			}
		}
		return annotations
	})

	function copyOriginalToParody() {
		if (!editorState.project) return
		if (
			editorState.project.parodyLyrics.trim() &&
			!confirm('Substituir a paródia pelo texto da letra original?')
		)
			return
		updateLyricsVersion('parody', editorState.project.lyrics)
	}

	function handleOriginalChange(value: string) {
		updateLyricsVersion('original', value)
	}
	function handleParodyChange(value: string) {
		updateLyricsVersion('parody', value)
	}

	// -----------------------------------------------------------------------
	// Expand [Refrão Nx] / (Nx) shorthand into one line per occurrence
	// -----------------------------------------------------------------------

	let expandNotice = $state('')
	let expandNoticeTimeout: ReturnType<typeof setTimeout> | null = null

	function handleExpandRepeats(which: 'original' | 'parody'): void {
		const project = editorState.project
		if (!project) return

		const current = which === 'parody' ? project.parodyLyrics : project.lyrics
		const result = expandRepeats(current)
		const versionName = which === 'parody' ? t('paródia', 'parody') : t('original', 'original')
		if (result.headers === 0 && result.lines === 0) {
			expandNotice = t('Nenhuma marcação Nx encontrada (use [Refrão 2x] ou linha (2x))', 'No Nx marker found (use [Chorus 2x] or line (2x))')
		} else {
			updateLyricsVersion(which, result.text)
			expandNotice = t(
				`Expandido na ${versionName}: ${result.headers} cabeçalho(s) e ${result.lines} linha(s) — as novas ocorrências ficam sem tempo; copie/cole a sincronia do trecho original`,
				`Expanded in ${versionName}: ${result.headers} header(s) and ${result.lines} line(s) — new occurrences have no timing; copy/paste timing from the original section`,
			)
		}
		publishExpandNotice()
	}

	/** Break too-long lines at commas/periods; the split-aware reconcile
	 *  redistributes the timings (and word anchors) across the new lines. */
	function handleBreakLines(which: 'original' | 'parody'): void {
		const project = editorState.project
		if (!project) return

		const current = which === 'parody' ? project.parodyLyrics : project.lyrics
		const result = breakLongLines(current)
		if (result.broken === 0) {
			expandNotice = t('Nenhuma linha longa com pontuação para quebrar', 'No long line with punctuation to break')
		} else {
			updateLyricsVersion(which, result.text)
			expandNotice = t(
				`${result.broken} linha(s) quebrada(s) nas pontuações — a sincronia foi redistribuída pelas palavras (confira na aba Sincronia)`,
				`${result.broken} line(s) broken at punctuation — timing was redistributed across words (check the Timing tab)`,
			)
		}
		publishExpandNotice()
	}

	function publishExpandNotice(): void {
		if (expandNoticeTimeout != null) clearTimeout(expandNoticeTimeout)
		expandNoticeTimeout = setTimeout(() => {
			expandNotice = ''
			expandNoticeTimeout = null
		}, 8000)
	}
</script>

<div class="flex h-full min-h-0 flex-col">
	{#if editorState.project}
		{#if parodyMode}
			<div
				class="flex flex-wrap items-center gap-2 border-b border-pink-900/60 bg-pink-950/10 px-3 py-2 text-xs"
			>
				<label class="flex items-center gap-1 text-zinc-300"
					><input type="checkbox" bind:checked={showOriginal} /> {t('Mostrar original', 'Show original')}</label
				>
				<label class="flex items-center gap-1 text-zinc-300"
					><input type="checkbox" bind:checked={showParody} /> {t('Mostrar paródia', 'Show parody')}</label
				>
				<label
					class="flex items-center gap-1 text-zinc-300"
					title="Rola os dois editores juntos para ver as mesmas linhas lado a lado"
					><input type="checkbox" bind:checked={syncScroll} /> {t('Rolagem sincronizada', 'Sync scroll')}</label
				>
				<label
					class="flex items-center gap-1 text-zinc-300"
					title="Mostra, à esquerda do número de cada linha da paródia, o delta de sílabas em relação à original (ex.: +2|12). Estimativa textual, não é tempo/sincronia."
					><input type="checkbox" bind:checked={showDelta} /> Diferença silábica</label
				>
				<button
					class="ml-auto cursor-pointer rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-200 hover:bg-zinc-700"
					onclick={copyOriginalToParody}
					title="Copia a letra original para o campo de paródia"
				>
					Copiar original → paródia
				</button>
			</div>

			<!-- Unified summary (replaces the old per-line table) -->
			<div
				class="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-zinc-800 px-3 py-1.5 text-[11px]
					{sameLineCount && deltaTotal === 0 ? 'text-zinc-500' : 'text-amber-300'}"
				title="Heurística local (pt-BR): conta grupos de vogais por palavra. É só estimativa textual para ajudar no encaixe — não mede áudio nem define timing. Na coluna da paródia, o número depois da linha mostra o delta de sílabas daquela linha (+ mais, - menos)."
			>
				<span class="font-medium"
					>{sameLineCount
						? `${originalLines.length} linhas`
						: `linhas: ${originalLines.length} → ${parodyLines.length}`}</span
				>
				<span class="text-zinc-600">·</span>
				<span>{totalOrig} → {totalParody} sílabas (est.)</span>
				<span class="text-zinc-600">·</span>
				<span class="font-medium">Δ {deltaTotal >= 0 ? '+' : '-'}{Math.abs(deltaTotal)}</span>
				{#if !sameLineCount}
					<span class="text-red-300">linhas divergentes</span>
				{:else if deltaTotal !== 0}
					<span>— ajuste as linhas com delta maior</span>
				{:else}
					<span>encaixe equilibrado</span>
				{/if}
			</div>
		{:else if editorState.project.parodyLyrics.trim()}
			<div
				class="flex flex-wrap items-center gap-2 border-b border-zinc-800 px-3 py-1.5 text-xs text-zinc-500"
			>
				<span>Este projeto tem uma paródia escrita.</span>
				<button
					class="cursor-pointer rounded px-2 py-0.5 text-pink-300 hover:bg-pink-950/40 hover:text-pink-200"
					onclick={() => setParodyMode(true)}
				>
					Ativar modo paródia
				</button>
			</div>
		{/if}

		{#if expandNotice}
			<div class="border-b border-zinc-800 bg-amber-950/20 px-3 py-1.5 text-[11px] text-amber-300">
				{expandNotice}
			</div>
		{/if}

		<div
			class="grid min-h-0 flex-1 gap-0 border-b border-zinc-800 {showOrig && showPar
				? 'grid-cols-2'
				: 'grid-cols-1'}"
		>
			{#if showOrig}
				<div
					class="flex min-h-0 min-w-0 flex-col {showOrig && showPar
						? 'border-r border-zinc-800'
						: ''}"
				>
					<div class="flex items-center px-3 py-1.5 text-xs">
						<span class="font-medium {parodyMode ? 'text-zinc-300' : 'text-zinc-200'}">
							{parodyMode ? 'Letra original' : 'Letra'}
						</span>
						<button
							class="ml-auto cursor-pointer rounded px-1.5 py-0.5 text-[10px] text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
							onclick={() => handleBreakLines('original')}
							title={t('Quebra automaticamente as linhas longas nas pontuações (vírgulas, pontos…) — a sincronia é redistribuída pelas palavras. Resolve o aviso do painel de Problemas de frase que não cabe no canvas.', 'Automatically breaks long lines at punctuation (commas, periods…) — timing is redistributed across words. Fixes the Problems panel warning for lines that overflow the canvas.')}
							>{t('Quebrar linhas', 'Break lines')}</button>
						>
						<button
							class="cursor-pointer rounded px-1.5 py-0.5 text-[10px] text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
							onclick={() => handleExpandRepeats('original')}
							title={t('Expande marcações de repetição ([Refrão 2x] ou linha (2x)) em linhas separadas — uma ocorrência por vez, para sincronizar cada repetição', 'Expands repeat markers ([Chorus 2x] or line (2x)) into separate lines — one occurrence at a time, so each repetition can be timed')}
							>{t('Expandir Nx', 'Expand Nx')}</button>
						>
					</div>
					<div class="min-h-0 flex-1">
						<MonacoEditor
							value={editorState.project.lyrics}
							onchange={handleOriginalChange}
							lyricsLineNumbers
							overlay={editorState.project.overlay}
							layoutIssues={active === 'original' ? layoutIssues.list : []}
							onTopLineChange={(l) => {
								if (syncScroll) topLine = l
							}}
							revealTopLine={syncScroll ? topLine : undefined}
						/>
					</div>
				</div>
			{/if}
			{#if showPar}
				<div class="flex min-h-0 min-w-0 flex-col">
					<div class="flex items-center px-3 py-1.5 text-xs">
						<span class="font-medium text-pink-300">Paródia</span>
						<button
							class="cursor-pointer rounded px-1.5 py-0.5 text-[10px] text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
							onclick={() => handleBreakLines('parody')}
							title={t('Quebra automaticamente as linhas longas nas pontuações (vírgulas, pontos…) — a sincronia é redistribuída pelas palavras.', 'Automatically breaks long lines at punctuation (commas, periods…) — timing is redistributed across words.')}
							>{t('Quebrar linhas', 'Break lines')}</button>
						>
						<button
							class="cursor-pointer rounded px-1.5 py-0.5 text-[10px] text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 {showDelta
								? ''
								: 'ml-auto'}"
							onclick={() => handleExpandRepeats('parody')}
							title={t('Expande marcações de repetição ([Refrão 2x] ou linha (2x)) em linhas separadas — uma ocorrência por vez, para sincronizar cada repetição', 'Expands repeat markers ([Chorus 2x] or line (2x)) into separate lines — one occurrence at a time, so each repetition can be timed')}
							>{t('Expandir Nx', 'Expand Nx')}</button>
						>
						{#if showDelta}
							<span
								class="ml-auto text-[10px] text-amber-300/80"
								title="Delta de sílabas por linha em relação à original (estimativa textual)"
								>Δ por linha em âmbar</span
							>
						{/if}
					</div>
					<div class="min-h-0 flex-1" class:parody-gutter={showDelta}>
						<MonacoEditor
							value={editorState.project.parodyLyrics}
							onchange={handleParodyChange}
							lyricsLineNumbers
							overlay={editorState.project.overlay}
							layoutIssues={active === 'parody' ? layoutIssues.list : []}
							lineAnnotations={parodyDeltaAnnotations}
							onTopLineChange={(l) => {
								if (syncScroll) topLine = l
							}}
							revealTopLine={syncScroll ? topLine : undefined}
						/>
					</div>
				</div>
			{/if}
			{#if !showOrig && !showPar}
				<div class="flex items-center justify-center p-8 text-sm text-zinc-500">
					{t('Marque "Mostrar original" ou "Mostrar paródia" para editar.', 'Check "Show original" or "Show parody" to edit.')}
				</div>
			{/if}
		</div>
	{:else}
		<p class="p-4 text-zinc-500">Nenhum projeto carregado.</p>
	{/if}
</div>

<style>
	/* Amber gutter for the parody column while the syllable delta is visible. */
	:global(.parody-gutter .line-numbers),
	:global(.parody-gutter .line-numbers.active-line-number) {
		color: #fcd34d !important;
	}
</style>
