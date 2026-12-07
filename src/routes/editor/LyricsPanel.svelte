<script lang="ts">
	import MonacoEditor from '$lib/components/MonacoEditor.svelte'
	import { countLineSyllables } from '$lib/kary/lyrics/syllables'
	import { parseLyrics } from '$lib/kary/lyrics/parser'
	import {
		editorState,
		layoutIssues,
		setActiveLyrics,
		updateLyricsVersion,
	} from './state.svelte'

	function lyricLines(text: string): string[] {
		return parseLyrics(text)
			.nodes.filter((n) => n.type === 'lyric')
			.map((n) => (n.type === 'lyric' ? n.text : ''))
	}

	const originalLines = $derived(editorState.project ? lyricLines(editorState.project.lyrics) : [])
	const parodyLines = $derived(editorState.project ? lyricLines(editorState.project.parodyLyrics) : [])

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
		if (editorState.project.parodyLyrics.trim() && !confirm('Substituir a paródia pelo texto da letra original?')) return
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
		<div class="flex items-center justify-between gap-3 border-b border-zinc-800 px-3 py-2">
			<div class="flex items-center gap-3 text-sm">
				<span class="text-zinc-400">Usar na prévia/exportação:</span>
				<label class="flex items-center gap-1.5 text-zinc-200">
					<input
						type="radio"
						name="activeLyrics"
						checked={editorState.project.activeLyrics === 'original'}
						onchange={() => setActiveLyrics('original')}
					/>
					Original
				</label>
				<label class="flex items-center gap-1.5 text-zinc-200">
					<input
						type="radio"
						name="activeLyrics"
						checked={editorState.project.activeLyrics === 'parody'}
						onchange={() => setActiveLyrics('parody')}
					/>
					Paródia
				</label>
				<span class="ml-2 text-xs text-zinc-500">(sincronia compartilhada por linha/frase)</span>
			</div>
			<button
				class="rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-200 hover:bg-zinc-700"
				onclick={copyOriginalToParody}
				title="Copia a letra original para o campo de paródia"
			>
				Copiar original → paródia
			</button>
		</div>

		<div class="grid min-h-0 flex-1 grid-cols-2 gap-0 border-b border-zinc-800">
			<div class="flex min-h-0 min-w-0 flex-col border-r border-zinc-800">
				<div class="flex items-center justify-between px-3 py-1.5 text-xs">
					<span class="font-medium text-zinc-300">Letra original</span>
					<span class="text-zinc-500">{originalLines.length} linhas · {totalOrig} sílabas (estim.)</span>
				</div>
				<div class="min-h-0 flex-1">
					<MonacoEditor
						value={editorState.project.lyrics}
						onchange={handleOriginalChange}
						lyricsLineNumbers
						overlay={editorState.project.overlay}
						layoutIssues={editorState.project.activeLyrics === 'original' ? layoutIssues.list : []}
					/>
				</div>
			</div>
			<div class="flex min-h-0 min-w-0 flex-col">
				<div class="flex items-center justify-between px-3 py-1.5 text-xs">
					<span class="font-medium text-pink-300">Paródia</span>
					<span class="text-zinc-500">{parodyLines.length} linhas · {totalParody} sílabas (estim.)</span>
				</div>
				<div class="min-h-0 flex-1">
					<MonacoEditor
						value={editorState.project.parodyLyrics}
						onchange={handleParodyChange}
						lyricsLineNumbers
						overlay={editorState.project.overlay}
						layoutIssues={editorState.project.activeLyrics === 'parody' ? layoutIssues.list : []}
					/>
				</div>
			</div>
		</div>

		<div class="max-h-44 overflow-auto">
			<div class="sticky top-0 flex items-center justify-between bg-zinc-950 px-3 py-1.5 text-xs text-zinc-400">
				<span>Diagnóstico por linha (estimativa textual de sílabas — não é tempo/sincronia)</span>
				<span class:!text-amber-300={originalLines.length !== parodyLines.length}>
					{originalLines.length === parodyLines.length ? 'Mesma quantidade de linhas' : `Linhas: original ${originalLines.length} / paródia ${parodyLines.length}`}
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
							<td class="px-2 py-1 text-right {row.o && row.p && row.delta !== 0 ? 'text-amber-300' : 'text-zinc-500'}">
								{row.o && row.p ? (row.delta > 0 ? `+${row.delta}` : `${row.delta}`) : ''}
							</td>
						</tr>
					{/each}
					{#if diagnostics.length === 0}
						<tr><td class="px-3 py-3 text-zinc-500" colspan="6">Nenhuma linha de letra ainda. Escreva a letra original e/ou a paródia acima.</td></tr>
					{/if}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="p-4 text-zinc-500">Nenhum projeto carregado.</p>
	{/if}
</div>
