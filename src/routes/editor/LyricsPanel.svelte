<script lang="ts">
	import MonacoEditor from '$lib/components/MonacoEditor.svelte'
	import { countLineSyllables } from '$lib/kary/lyrics/syllables'
	import { parseLyrics } from '$lib/kary/lyrics/parser'
	import {
		appSettings,
		editorState,
		layoutIssues,
		setParodyMode,
		updateLyricsVersion,
	} from './state.svelte'

	let showOriginal = $state(true)
	let showParody = $state(true)
	let syncScroll = $state(true)
	let topLine = $state(1)

	const parodyMode = $derived(appSettings.parodyMode)
	const showOrig = $derived(!parodyMode || showOriginal)
	const showPar = $derived(parodyMode && showParody)
	const active = $derived(editorState.project?.activeLyrics ?? 'original')

	function lyricLines(text: string): string[] {
		return parseLyrics(text)
			.nodes.filter((n) => n.type === 'lyric')
			.map((n) => (n.type === 'lyric' ? n.text : ''))
	}

	const originalLines = $derived(editorState.project ? lyricLines(editorState.project.lyrics) : [])
	const parodyLines = $derived(
		editorState.project ? lyricLines(editorState.project.parodyLyrics) : [],
	)

	const diagnostics = $derived.by(() => {
		const n = Math.max(originalLines.length, parodyLines.length)
		const rows: { i: number; o: string; p: string; so: number; sp: number; delta: number }[] = []
		for (let i = 0; i < n; i++) {
			const o = originalLines[i] ?? ''
			const p = parodyLines[i] ?? ''
			const so = o ? countLineSyllables(o) : 0
			const sp = p ? countLineSyllables(p) : 0
			rows.push({ i: i + 1, o, p, so, sp, delta: sp - so })
		}
		return rows
	})

	const totalOrig = $derived(diagnostics.reduce((a, r) => a + r.so, 0))
	const totalParody = $derived(diagnostics.reduce((a, r) => a + r.sp, 0))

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
</script>

<div class="flex h-full min-h-0 flex-col">
	{#if editorState.project}
		{#if parodyMode}
			<div
				class="flex flex-wrap items-center gap-2 border-b border-pink-900/60 bg-pink-950/10 px-3 py-2 text-xs"
			>
				<label class="flex items-center gap-1 text-zinc-300"
					><input type="checkbox" bind:checked={showOriginal} /> Mostrar original</label
				>
				<label class="flex items-center gap-1 text-zinc-300"
					><input type="checkbox" bind:checked={showParody} /> Mostrar paródia</label
				>
				<label
					class="flex items-center gap-1 text-zinc-300"
					title="Rola os dois editores juntos para ver as mesmas linhas lado a lado"
					><input type="checkbox" bind:checked={syncScroll} /> Rolagem sincronizada</label
				>
				<button
					class="ml-auto cursor-pointer rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-200 hover:bg-zinc-700"
					onclick={copyOriginalToParody}
					title="Copia a letra original para o campo de paródia"
				>
					Copiar original → paródia
				</button>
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
					<div class="flex items-center justify-between px-3 py-1.5 text-xs">
						<span class="font-medium {parodyMode ? 'text-zinc-300' : 'text-zinc-200'}">
							{parodyMode ? 'Letra original' : 'Letra'}
						</span>
						<span class="text-zinc-500"
							>{originalLines.length} linhas · {totalOrig} sílabas (estim.)</span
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
					<div class="flex items-center justify-between px-3 py-1.5 text-xs">
						<span class="font-medium text-pink-300">Paródia</span>
						<span class="text-zinc-500"
							>{parodyLines.length} linhas · {totalParody} sílabas (estim.)</span
						>
					</div>
					<div class="min-h-0 flex-1">
						<MonacoEditor
							value={editorState.project.parodyLyrics}
							onchange={handleParodyChange}
							lyricsLineNumbers
							overlay={editorState.project.overlay}
							layoutIssues={active === 'parody' ? layoutIssues.list : []}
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
					Marque "Mostrar original" ou "Mostrar paródia" para editar.
				</div>
			{/if}
		</div>

		{#if parodyMode}
			<div class="max-h-44 overflow-auto">
				<div
					class="sticky top-0 flex items-center justify-between gap-3 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-400"
				>
					<span
						title="Heurística local (pt-BR): conta grupos de vogais por palavra, com ajuste simples de ditongo/hiato (ex.: vogais fortes separadas, í/ú acentuado forma hiato). É só estimativa textual para ajudar no encaixe — não mede áudio nem define timing."
						>Diagnóstico por linha (estimativa textual de sílabas, pt-BR) — não é tempo/sincronia</span
					>
					<span class:!text-amber-300={originalLines.length !== parodyLines.length}>
						{originalLines.length === parodyLines.length
							? 'Mesma quantidade de linhas'
							: `Linhas: original ${originalLines.length} / paródia ${parodyLines.length}`}
					</span>
				</div>
				<table class="w-full text-xs">
					<thead class="text-zinc-500">
						<tr class="border-b border-zinc-800">
							<th class="px-2 py-1 text-left font-normal">#</th>
							<th class="px-2 py-1 text-left font-normal">Original</th>
							<th class="px-2 py-1 text-right font-normal">Síl.</th>
							<th class="px-2 py-1 text-left font-normal">Paródia</th>
							<th class="px-2 py-1 text-right font-normal">Síl.</th>
							<th class="px-2 py-1 text-right font-normal">Δ</th>
						</tr>
					</thead>
					<tbody>
						{#each diagnostics as row (row.i)}
							<tr class="border-b border-zinc-900 text-zinc-300">
								<td class="px-2 py-1 text-zinc-500">{row.i}</td>
								<td class="max-w-[18rem] truncate px-2 py-1" title={row.o}>{row.o || '—'}</td>
								<td class="px-2 py-1 text-right text-zinc-400">{row.o ? row.so : ''}</td>
								<td class="max-w-[18rem] truncate px-2 py-1" title={row.p}>{row.p || '—'}</td>
								<td class="px-2 py-1 text-right text-zinc-400">{row.p ? row.sp : ''}</td>
								<td
									class="px-2 py-1 text-right {row.o && row.p && row.delta !== 0
										? 'text-amber-300'
										: 'text-zinc-500'}"
								>
									{row.o && row.p ? (row.delta > 0 ? `+${row.delta}` : `${row.delta}`) : ''}
								</td>
							</tr>
						{/each}
						{#if diagnostics.length === 0}
							<tr
								><td class="px-3 py-3 text-zinc-500" colspan="6"
									>Nenhuma linha de letra ainda. Escreva a letra original e/ou a paródia acima.</td
								></tr
							>
						{/if}
					</tbody>
				</table>
			</div>
		{/if}
	{:else}
		<p class="p-4 text-zinc-500">Nenhum projeto carregado.</p>
	{/if}
</div>
