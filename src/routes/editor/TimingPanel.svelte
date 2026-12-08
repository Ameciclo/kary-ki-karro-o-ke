<script lang="ts">
	import { onDestroy } from 'svelte'
	import type { LineTiming } from '$lib/kary/kary'
	import type { LyricLineNode, SectionNode } from '$lib/kary/lyrics/ast'
	import { distributeBetweenAnchors } from '$lib/kary/lyrics/distribute'
	import { recutLinesFromWords } from '$lib/kary/lyrics/recut'
	import {
		appSettings,
		editorState,
		fillLineEnds,
		insertTimingGap,
		markDirty,
		parsedLyrics,
		pushUndo,
		seekTo,
		setTimingClipboard,
		timingClipboard,
		timingUi,
	} from './state.svelte'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	const parodyActive = $derived(
		appSettings.parodyMode && editorState.project?.activeLyrics === 'parody',
	)
	const accent = $derived(
		parodyActive
			? {
					active: 'bg-pink-700 text-white',
					range: 'bg-pink-950/40 text-zinc-200 ring-1 ring-pink-700/60 ring-inset',
					selected: 'bg-zinc-800/50 text-zinc-200 ring-2 ring-pink-400 ring-inset',
					lineNum: 'text-pink-200',
					startInput: 'text-pink-100',
					endInput: 'text-pink-200',
					wordActive: 'text-pink-100',
					clock: 'text-pink-300',
					panel: 'bg-pink-950/10',
					border: 'border-pink-900/50',
				}
			: {
					active: 'bg-sky-600 text-white',
					range: 'bg-sky-950/40 text-zinc-200 ring-1 ring-sky-700/60 ring-inset',
					selected: 'bg-zinc-800/50 text-zinc-200 ring-2 ring-sky-400 ring-inset',
					lineNum: 'text-sky-200',
					startInput: 'text-sky-100',
					endInput: 'text-sky-200',
					wordActive: 'text-sky-100',
					clock: 'text-sky-400',
					panel: '',
					border: 'border-zinc-700',
				},
	)

	// -----------------------------------------------------------------------
	// Derived: extract lyric lines + section headers from AST
	// -----------------------------------------------------------------------

	type TimingRow =
		| { kind: 'lyric'; node: LyricLineNode; lyricIndex: number; words: string[] }
		| { kind: 'section'; node: SectionNode }

	const rows: TimingRow[] = $derived.by(() => {
		const doc = parsedLyrics()
		if (!doc) return []

		const result: TimingRow[] = []
		let lyricIndex = 0
		for (const node of doc.nodes) {
			if (node.type === 'lyric') {
				lyricIndex++
				result.push({
					kind: 'lyric',
					node,
					lyricIndex,
					words: node.text.split(/\s+/).filter(Boolean),
				})
			} else if (node.type === 'section') {
				result.push({ kind: 'section', node })
			}
		}
		return result
	})

	/** Only the lyric rows (for arrow-key navigation). */
	const lyricRows = $derived(
		rows.filter((r): r is TimingRow & { kind: 'lyric' } => r.kind === 'lyric'),
	)

	// -----------------------------------------------------------------------
	// Selection / active state
	// -----------------------------------------------------------------------

	let selectedLineIdx = $state<number | null>(null) // 1-based lyricIndex
	let activeLineIdx = $state<number | null>(null) // 1-based lyricIndex
	let selectedWordIdx = $state<number | null>(null) // 0-based
	let activeWordIdx = $state<number | null>(null) // 0-based
	// Range selection for copy/paste (1-based lyricIndex)
	let rangeAnchorIdx = $state<number | null>(null)
	let rangeEndIdx = $state<number | null>(null)

	// -----------------------------------------------------------------------
	// Timing helpers
	// -----------------------------------------------------------------------

	function getLineTiming(lineIndex: number): LineTiming | undefined {
		return editorState.project?.timing.find((t) => t.lineIndex === lineIndex)
	}

	function getOrCreateLineTiming(lineIndex: number): LineTiming {
		const existing = getLineTiming(lineIndex)
		if (existing) return existing
		const lt: LineTiming = { lineIndex, start: 0, wordTimings: [] }
		editorState.project!.timing.push(lt)
		return lt
	}

	function removeLineTiming(lineIndex: number): void {
		const project = editorState.project
		if (!project) return
		const idx = project.timing.findIndex((t) => t.lineIndex === lineIndex)
		if (idx >= 0) {
			project.timing.splice(idx, 1)
			markDirty()
		}
	}

	function removeWordTiming(lineIndex: number, wordIdx: number): void {
		const lt = getLineTiming(lineIndex)
		if (!lt || wordIdx < 0 || wordIdx >= lt.wordTimings.length) return
		pushUndo()
		lt.wordTimings.splice(wordIdx, 1)
		markDirty()
	}

	function setLineStart(lineIndex: number, value: number): void {
		const lt = getOrCreateLineTiming(lineIndex)
		pushUndo()
		lt.start = Math.max(0, value)
		markDirty()
	}

	function setLineEnd(lineIndex: number, value: number): void {
		const lt = getOrCreateLineTiming(lineIndex)
		pushUndo()
		lt.duration = Math.max(0, value - lt.start)
		markDirty()
	}

	function jumpToLine(lineIndex: number): void {
		const lt = getLineTiming(lineIndex)
		if (lt) seekTo(lt.start)
	}

	function selectedRange(): { start: number; end: number } | null {
		const a =
			rangeAnchorIdx != null
				? lyricRows.findIndex((r) => r.lyricIndex === rangeAnchorIdx)
				: selectedLyricPosition()
		const b =
			rangeEndIdx != null
				? lyricRows.findIndex((r) => r.lyricIndex === rangeEndIdx)
				: selectedLyricPosition()
		if (a < 0 || b < 0) return null
		return { start: Math.min(a, b), end: Math.max(a, b) }
	}

	function copySegmentFromSelection(): void {
		const r = selectedRange()
		if (!r) return
		const items = []
		const anchor = getLineTiming(lyricRows[r.start].lyricIndex)?.start ?? editorState.currentTime
		for (let i = r.start; i <= r.end; i++) {
			const li = lyricRows[i].lyricIndex
			const lt = getLineTiming(li)
			items.push({
				offset: (lt?.start ?? anchor) - anchor,
				duration: lt?.duration,
				wordTimings: (lt?.wordTimings ?? []).map((w) => ({
					offset: w.offset,
					duration: w.duration,
				})),
			})
		}
		setTimingClipboard({ anchor, items, sourceLabel: `${r.end - r.start + 1} linha(s)` })
	}

	function pasteSegmentAtSelection(atPlayhead = false): void {
		const clip = timingClipboard.value
		if (!clip) return
		const pos = selectedLyricPosition()
		if (pos < 0) return
		pushUndo()
		const targetStart = atPlayhead
			? editorState.currentTime
			: (getLineTiming(lyricRows[pos].lyricIndex)?.start ?? editorState.currentTime)
		for (let i = 0; i < clip.items.length; i++) {
			const row = lyricRows[pos + i]
			if (!row) break
			const src = clip.items[i]
			const lt = getOrCreateLineTiming(row.lyricIndex)
			lt.start = Math.max(0, targetStart + src.offset)
			lt.duration = src.duration
			lt.wordTimings = src.wordTimings.map((w) => ({ offset: w.offset, duration: w.duration }))
		}
		markDirty()
	}

	// -----------------------------------------------------------------------
	// Distribute between anchors
	// -----------------------------------------------------------------------

	function canDistributeSelection(): boolean {
		const r = selectedRange()
		if (!r || r.end - r.start < 1) return false
		const first = getLineTiming(lyricRows[r.start].lyricIndex)
		const last = getLineTiming(lyricRows[r.end].lyricIndex)
		return first != null && last != null && last.start > first.start
	}

	function distributeSelection(): void {
		const r = selectedRange()
		if (!r || !canDistributeSelection()) {
			distributeNotice =
				'Marque o início da 1ª e da última linha do trecho (tecla X) e selecione-o (Shift+clique)'
			return
		}

		const lines = lyricRows.slice(r.start, r.end + 1).map((row) => ({
			lineIndex: row.lyricIndex,
			text: row.node.text,
			start: getLineTiming(row.lyricIndex)?.start,
		}))

		const result = distributeBetweenAnchors(lines)
		if (!result) {
			distributeNotice = 'Âncoras insuficientes ou em ordem errada'
			return
		}

		pushUndo()
		for (const row of lyricRows.slice(r.start, r.end + 1)) {
			const lt = getOrCreateLineTiming(row.lyricIndex)
			const start = result.starts.get(row.lyricIndex)
			if (start != null) lt.start = start
			// Intermediate lines get a fresh span; stale word timings no longer fit.
			if (row.lyricIndex !== lines[lines.length - 1].lineIndex) {
				const duration = result.durations.get(row.lyricIndex)
				if (duration != null) lt.duration = duration
				lt.wordTimings = []
			}
		}
		markDirty()

		const count = r.end - r.start + 1
		const first = formatTime(result.starts.get(lines[0].lineIndex)!)
		const last = formatTime(result.starts.get(lines[lines.length - 1].lineIndex)!)
		distributeNotice = `${count} linha(s) distribuídas entre ${first} e ${last} (por sílabas) — ajuste fino manualmente`
		if (fillNoticeTimeout != null) clearTimeout(fillNoticeTimeout)
		fillNoticeTimeout = setTimeout(() => {
			distributeNotice = ''
			fillNoticeTimeout = null
		}, 8000)
	}

	function clearAllTimings(): void {
		if (!editorState.project) return
		editorState.project.timing.splice(0)
		activeLineIdx = null
		activeWordIdx = null
		selectedLineIdx = null
		selectedWordIdx = null
		markDirty()
	}

	// -----------------------------------------------------------------------
	// Playback highlight helpers
	// -----------------------------------------------------------------------

	function isLinePlaybackActive(lt: LineTiming | undefined): boolean {
		if (!lt) return false
		const t = editorState.currentTime
		if (t < lt.start) return false
		if (lt.duration != null) return t <= lt.start + lt.duration
		return true // no duration = still open
	}

	function isWordPlaybackActive(lt: LineTiming | undefined, wi: number): boolean {
		if (!lt || wi < 0 || wi >= lt.wordTimings.length) return false
		const wt = lt.wordTimings[wi]
		if (!wt) return false
		const wordStart = lt.start + wt.offset
		const t = editorState.currentTime
		if (t < wordStart) return false
		if (wt.duration != null) return t <= wordStart + wt.duration
		// No explicit duration: active until next word starts or line ends
		if (wi + 1 < lt.wordTimings.length) {
			const next = lt.wordTimings[wi + 1]
			if (next) return t < lt.start + next.offset
		}
		if (lt.duration != null) return t <= lt.start + lt.duration
		return true
	}

	// -----------------------------------------------------------------------
	// Format helpers
	// -----------------------------------------------------------------------

	function formatTime(seconds: number): string {
		if (!isFinite(seconds) || seconds < 0) seconds = 0
		const mins = Math.floor(seconds / 60)
		const secs = seconds % 60
		return `${mins}:${secs.toFixed(3).padStart(6, '0')}`
	}

	function formatOffset(seconds: number): string {
		if (!isFinite(seconds) || seconds < 0) seconds = 0
		return `+${seconds.toFixed(3)}`
	}

	// -----------------------------------------------------------------------
	// Navigation helpers
	// -----------------------------------------------------------------------

	function selectedLyricPosition(): number {
		if (selectedLineIdx == null) return -1
		return lyricRows.findIndex((r) => r.lyricIndex === selectedLineIdx)
	}

	function selectLineByPosition(pos: number): void {
		if (pos < 0 || pos >= lyricRows.length) return
		selectedLineIdx = lyricRows[pos].lyricIndex
		timingUi.selectedLineIndex = selectedLineIdx
		selectedWordIdx = 0
		scrollSelectedIntoView()
	}

	function advanceSelection(): void {
		const pos = selectedLyricPosition()
		if (pos < lyricRows.length - 1) {
			selectLineByPosition(pos + 1)
		}
	}

	// -----------------------------------------------------------------------
	// Line element refs for scrolling
	// -----------------------------------------------------------------------

	let lineElements = $state<Map<number, HTMLElement>>(new Map())

	function scrollSelectedIntoView(): void {
		// defer to next tick so the DOM has updated
		requestAnimationFrame(() => {
			if (selectedLineIdx == null) return
			const el = lineElements.get(selectedLineIdx)
			el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
		})
	}

	/** Svelte action to register a line element for scroll-into-view. */
	function registerLineEl(node: HTMLElement, lyricIndex: number) {
		lineElements.set(lyricIndex, node)
		return {
			destroy() {
				lineElements.delete(lyricIndex)
			},
		}
	}

	// -----------------------------------------------------------------------
	// Keyboard handler
	// -----------------------------------------------------------------------

	function handleKeydown(e: KeyboardEvent): void {
		if (!editorState.project) return

		switch (e.key) {
			case 'x':
			case 'X': {
				e.preventDefault()
				if (selectedLineIdx == null && lyricRows.length > 0) {
					selectedLineIdx = lyricRows[0].lyricIndex
				}
				if (selectedLineIdx == null) return

				const now = editorState.currentTime

				// End active line if it has no explicit duration
				if (activeLineIdx != null) {
					const activeLt = getLineTiming(activeLineIdx)
					if (activeLt && activeLt.duration == null) {
						activeLt.duration = Math.max(0, now - activeLt.start)
					}
				}

				// Activate selected line
				const lt = getOrCreateLineTiming(selectedLineIdx)
				lt.start = now
				lt.duration = undefined
				lt.wordTimings = []
				activeLineIdx = selectedLineIdx
				activeWordIdx = null
				selectedWordIdx = null
				markDirty()

				// Advance selection
				advanceSelection()
				break
			}

			case 'c':
			case 'C': {
				e.preventDefault()
				if (activeLineIdx == null) return
				const lt = getLineTiming(activeLineIdx)
				if (lt) {
					lt.duration = Math.max(0, editorState.currentTime - lt.start)
					markDirty()
				}
				activeLineIdx = null
				activeWordIdx = null
				break
			}

			case ',': {
				e.preventDefault()
				const now = editorState.currentTime

				// If no active line, activate the selected line and start word 0
				if (activeLineIdx == null) {
					if (selectedLineIdx == null) return
					const row = lyricRows.find((r) => r.lyricIndex === selectedLineIdx)
					if (!row || row.words.length === 0) return

					const lt = getOrCreateLineTiming(selectedLineIdx)
					lt.start = now
					lt.duration = undefined
					lt.wordTimings = [{ offset: 0 }]
					activeLineIdx = selectedLineIdx
					activeWordIdx = 0
					// Select word 1 (the next to be timed), or stay at 0 if only 1 word
					selectedWordIdx = row.words.length > 1 ? 1 : 0
					markDirty()

					// If only 1 word, auto-advance selection to next line
					if (row.words.length === 1) {
						const pos = lyricRows.findIndex((r) => r.lyricIndex === selectedLineIdx)
						if (pos >= 0 && pos < lyricRows.length - 1) {
							selectedLineIdx = lyricRows[pos + 1].lyricIndex
							selectedWordIdx = 0
							scrollSelectedIntoView()
						}
					}
					break
				}

				const lt = getLineTiming(activeLineIdx)
				if (!lt) return
				const row = lyricRows.find((r) => r.lyricIndex === activeLineIdx)
				if (!row) return

				const offset = Math.max(0, now - lt.start)

				// Determine target word
				let targetWord: number
				if (activeWordIdx == null) {
					targetWord = 0
				} else {
					// End previous word
					if (activeWordIdx < lt.wordTimings.length) {
						const prev = lt.wordTimings[activeWordIdx]
						if (prev && prev.duration == null) {
							prev.duration = Math.max(0, offset - prev.offset)
						}
					}
					targetWord = activeWordIdx + 1
				}

				// Cross-line transition: past the last word on current line
				if (targetWord >= row.words.length) {
					lt.duration = Math.max(0, now - lt.start)

					const pos = lyricRows.findIndex((r) => r.lyricIndex === activeLineIdx)
					if (pos < 0 || pos >= lyricRows.length - 1) {
						// No next line — just end the current one
						activeLineIdx = null
						activeWordIdx = null
						markDirty()
						break
					}

					const nextRow = lyricRows[pos + 1]
					const nextLt = getOrCreateLineTiming(nextRow.lyricIndex)
					nextLt.start = now
					nextLt.duration = undefined
					nextLt.wordTimings = [{ offset: 0 }]

					activeLineIdx = nextRow.lyricIndex
					activeWordIdx = 0
					selectedLineIdx = nextRow.lyricIndex
					// Select word 1 (next to be timed) within the new line if it has more than 1 word
					selectedWordIdx = nextRow.words.length > 1 ? 1 : 0
					scrollSelectedIntoView()

					// If next line has only 1 word, auto-advance selection further
					if (nextRow.words.length === 1 && pos + 2 < lyricRows.length) {
						selectedLineIdx = lyricRows[pos + 2].lyricIndex
						selectedWordIdx = 0
						scrollSelectedIntoView()
					}

					markDirty()
					break
				}

				// Starting first word: also set line start time
				if (targetWord === 0) {
					lt.start = now
				}

				// Ensure wordTimings array is long enough
				while (lt.wordTimings.length <= targetWord) {
					lt.wordTimings.push({ offset: 0 })
				}

				lt.wordTimings[targetWord] = { offset }
				activeWordIdx = targetWord
				// Select the next word (what the next comma press will time); last-word
				// case is handled below which overrides this with the next line's first word
				selectedWordIdx = targetWord + 1 < row.words.length ? targetWord + 1 : targetWord
				markDirty()

				// If this is the last word, auto-advance selection to next line
				if (targetWord === row.words.length - 1) {
					const pos = lyricRows.findIndex((r) => r.lyricIndex === activeLineIdx)
					if (pos >= 0 && pos < lyricRows.length - 1) {
						selectedLineIdx = lyricRows[pos + 1].lyricIndex
						selectedWordIdx = 0
						scrollSelectedIntoView()
					}
				}
				break
			}

			case '.': {
				e.preventDefault()
				if (activeLineIdx == null || activeWordIdx == null) return
				const lt = getLineTiming(activeLineIdx)
				if (!lt || activeWordIdx >= lt.wordTimings.length) return

				const wt = lt.wordTimings[activeWordIdx]
				if (wt) {
					const now = editorState.currentTime
					wt.duration = Math.max(0, now - lt.start - wt.offset)
					// also update line duration if this is the last word
					if (activeWordIdx === lt.wordTimings.length - 1) {
						lt.duration = wt.offset + wt.duration
						activeLineIdx = null
					}
					// deactivate current word
					activeWordIdx = null
					markDirty()
				}
				break
			}

			case 'ArrowUp': {
				e.preventDefault()
				const pos = selectedLyricPosition()
				if (pos > 0) {
					selectLineByPosition(pos - 1)
				} else if (pos === -1 && lyricRows.length > 0) {
					selectLineByPosition(0)
				}
				break
			}

			case 'ArrowDown': {
				e.preventDefault()
				const pos = selectedLyricPosition()
				if (pos < lyricRows.length - 1) {
					selectLineByPosition(pos + 1)
				} else if (pos === -1 && lyricRows.length > 0) {
					selectLineByPosition(0)
				}
				break
			}

			case 'ArrowLeft': {
				e.preventDefault()
				if (selectedWordIdx != null && selectedWordIdx > 0) {
					selectedWordIdx--
				}
				break
			}

			case 'ArrowRight': {
				e.preventDefault()
				const lineIdx = activeLineIdx ?? selectedLineIdx
				if (lineIdx == null) return
				const row = lyricRows.find((r) => r.lyricIndex === lineIdx)
				if (!row) return
				if (selectedWordIdx == null) {
					selectedWordIdx = 0
				} else if (selectedWordIdx < row.words.length - 1) {
					selectedWordIdx++
				}
				break
			}

			case 'Delete': {
				e.preventDefault()
				if (selectedLineIdx == null) return
				if (activeLineIdx === selectedLineIdx) {
					activeLineIdx = null
					activeWordIdx = null
				}
				pushUndo()
				removeLineTiming(selectedLineIdx)
				break
			}

			case 'Backspace': {
				e.preventDefault()
				if (activeLineIdx == null || selectedWordIdx == null) return
				if (activeWordIdx === selectedWordIdx) {
					activeWordIdx = null
				}
				removeWordTiming(activeLineIdx, selectedWordIdx)
				// Adjust selectedWordIdx if needed
				const lt = getLineTiming(activeLineIdx)
				if (lt && selectedWordIdx >= lt.wordTimings.length && lt.wordTimings.length > 0) {
					selectedWordIdx = lt.wordTimings.length - 1
				} else if (!lt || lt.wordTimings.length === 0) {
					selectedWordIdx = null
				}
				break
			}

			default:
				return // Don't prevent default for unhandled keys
		}
	}

	// -----------------------------------------------------------------------
	// Auto-fill line ends
	// -----------------------------------------------------------------------

	let fillNotice = $state('')
	let fillNoticeTimeout: ReturnType<typeof setTimeout> | null = null

	onDestroy(() => {
		if (fillNoticeTimeout != null) clearTimeout(fillNoticeTimeout)
	})

	function handleFillEnds(): void {
		const filled = fillLineEnds()
		fillNotice =
			filled > 0
				? `${filled} fim${filled === 1 ? '' : 's'} preenchido${filled === 1 ? '' : 's'}`
				: 'Nenhum fim para preencher'
		if (fillNoticeTimeout != null) clearTimeout(fillNoticeTimeout)
		fillNoticeTimeout = setTimeout(() => {
			fillNotice = ''
			fillNoticeTimeout = null
		}, 4000)
	}

	// -----------------------------------------------------------------------
	// Create space at the playhead
	// -----------------------------------------------------------------------

	let gapSeconds = $state(2)
	let gapNotice = $state('')
	let distributeNotice = $state('')

	function handleCreateSpace(): void {
		const seconds = Number(gapSeconds)
		if (!Number.isFinite(seconds) || seconds === 0) {
			gapNotice = 'Informe quantos segundos (negativo fecha espaço)'
			return
		}

		const result = insertTimingGap(editorState.currentTime, seconds)
		if (!result) {
			gapNotice = 'Nada para deslocar a partir daqui'
			return
		}

		const moved = [
			`${result.lines} linha(s)`,
			...(result.texts > 0 ? [`${result.texts} texto(s)`] : []),
			...(result.countdowns > 0 ? [`${result.countdowns} contagem(ns)`] : []),
			...(result.interludeEdges > 0 ? [`${result.interludeEdges} borda(s) de interlúdio`] : []),
		].join(', ')
		gapNotice =
			(seconds > 0 ? 'Espaço aberto' : 'Espaço fechado') +
			` em ${formatTime(editorState.currentTime)} (${formatSeconds(seconds)}): ${moved} deslocada(s)`
		if (fillNoticeTimeout != null) clearTimeout(fillNoticeTimeout)
		fillNoticeTimeout = setTimeout(() => {
			gapNotice = ''
			fillNoticeTimeout = null
		}, 6000)
	}

	function formatSeconds(value: number): string {
		const sign = value > 0 ? '+' : ''
		return `${sign}${value.toFixed(value % 1 === 0 ? 0 : 1)}s`
	}

	// -----------------------------------------------------------------------
	// Recut line timings from word anchors after Enter-edits in the lyrics
	// -----------------------------------------------------------------------

	let recutNotice = $state('')

	function canRecut(): boolean {
		return !!editorState.project?.timing.some((t) => t.wordTimings.length > 0)
	}

	function handleRecut(): void {
		const project = editorState.project
		if (!project) return
		if (!canRecut()) {
			recutNotice = 'A sincronia atual não tem tempos por palavra para recortar'
			return
		}

		const doc = parsedLyrics()
		if (!doc) {
			recutNotice = 'Nenhuma letra para recortar'
			return
		}
		const newLines = doc.nodes
			.filter((n) => n.type === 'lyric')
			.map((n) => (n.type === 'lyric' ? n.text : ''))

		const outcome = recutLinesFromWords(project.timing, newLines)
		if (outcome.timings.length === 0) {
			recutNotice = 'Nenhuma linha para recortar'
			return
		}

		pushUndo()
		project.timing = outcome.timings
		markDirty()

		recutNotice =
			`${outcome.wordAccurate} linha(s) recortadas pelas quebras` +
			(outcome.untimed > 0
				? ` — ${outcome.untimed} nova(s) sem tempo (estavam além do trecho sincronizado)`
				: '')
		if (fillNoticeTimeout != null) clearTimeout(fillNoticeTimeout)
		fillNoticeTimeout = setTimeout(() => {
			recutNotice = ''
			fillNoticeTimeout = null
		}, 8000)
	}

	// -----------------------------------------------------------------------
	// Clear-all confirmation state
	// -----------------------------------------------------------------------

	let clearAllConfirm = $state(false)
	let clearAllTimeout = $state<ReturnType<typeof setTimeout> | null>(null)

	function requestClearAll(): void {
		if (clearAllConfirm) {
			// Second click — actually clear
			if (clearAllTimeout != null) clearTimeout(clearAllTimeout)
			clearAllTimeout = null
			clearAllConfirm = false
			pushUndo()
			clearAllTimings()
		} else {
			// First click — arm the confirmation
			clearAllConfirm = true
			clearAllTimeout = setTimeout(() => {
				clearAllConfirm = false
				clearAllTimeout = null
			}, 3000)
		}
	}

	// -----------------------------------------------------------------------
	// Global key capture — active whenever the timing tab is open
	// -----------------------------------------------------------------------

	$effect(() => {
		if (editorState.activeTab !== 'timing') return

		function onWindowKeydown(e: KeyboardEvent) {
			// Don't intercept keys while typing in an input/textarea
			const target = e.target as Element
			if (
				target.tagName === 'INPUT' ||
				target.tagName === 'TEXTAREA' ||
				(target as HTMLElement).isContentEditable
			)
				return
			handleKeydown(e)
		}

		window.addEventListener('keydown', onWindowKeydown)
		return () => window.removeEventListener('keydown', onWindowKeydown)
	})
</script>

<div class="flex h-full flex-col {accent.panel}">
	<div class="shrink-0 border-b {accent.border} px-4 py-3">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex flex-wrap items-center gap-3">
				<span class="font-mono text-sm text-zinc-400 tabular-nums" title="Tempo atual"
					>{formatTime(editorState.currentTime)}</span
				>
				<span
					class="inline-flex items-center gap-1 rounded-full bg-emerald-950 px-2 py-0.5 text-[11px] font-medium text-emerald-400 ring-1 ring-emerald-800"
				>
					<span class="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400"></span>
					capturando teclas
				</span>
			</div>
			{#if editorState.project}
				<div class="flex flex-wrap items-center gap-2">
					<button
						class="rounded px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
						onclick={copySegmentFromSelection}
						title="Copia os tempos do bloco a partir da linha selecionada (útil para refrões)"
						>Copiar sincronia</button
					>
					<button
						class="rounded px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-40"
						disabled={!timingClipboard.value}
						onclick={() => pasteSegmentAtSelection(false)}
						title="Cola na linha selecionada usando o tempo dela como âncora">Colar na linha</button
					>
					<button
						class="rounded px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-40"
						disabled={!timingClipboard.value}
						onclick={() => pasteSegmentAtSelection(true)}
						title="Cola na linha selecionada começando no tempo atual do player (desloca para onde você está na música)"
						>Colar no tempo atual</button
					>
					<button
						class="rounded px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-40"
						disabled={!canDistributeSelection()}
						onclick={distributeSelection}
						title="Espalha as linhas do trecho selecionado entre a 1ª e a última âncoras, proporcional às sílabas de cada linha. Marque os tempos das duas pontas com X, selecione o trecho (Shift+clique) e clique aqui."
						>Distribuir</button
					>
					{#if distributeNotice}
						<span class="text-[11px] {accent.clock}">{distributeNotice}</span>
					{/if}
					<button
						class="rounded px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-40"
						disabled={!canRecut()}
						onclick={handleRecut}
						title="Depois de quebrar linhas com Enter no editor de letras (nas vírgulas, por exemplo), recorta os tempos seguindo suas quebras: cada linha nova ganha o tempo das suas palavras. Requer tempos por palavra (transcrição/alinhamento/LRC com palavras)."
						>Recortar linhas</button
					>
					{#if recutNotice}
						<span class="text-[11px] {accent.clock}">{recutNotice}</span>
					{/if}
					<button
						class="rounded px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-40"
						disabled={editorState.project.timing.length === 0}
						onclick={handleFillEnds}
						title="Dá um fim explícito a cada linha sem fim, usando o início da próxima linha (ou o fim da mídia)"
						>Preencher fins</button
					>
					{#if fillNotice}
						<span class="text-[11px] {accent.clock}">{fillNotice}</span>
					{/if}
					<span class="mx-1 h-4 w-px bg-zinc-700"></span>
					<input
						type="number"
						step="0.5"
						class="w-16 rounded bg-zinc-800/60 px-1.5 py-1 text-right font-mono text-xs text-zinc-200 outline-none focus:bg-zinc-800"
						bind:value={gapSeconds}
						title="Quantos segundos abrir (negativo = fechar espaço)"
					/>
					<button
						class="rounded px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
						onclick={handleCreateSpace}
						title="Abre um espaço no tempo atual do player: tudo que começa a partir daqui (linhas, textos, contagens) desloca para a direita. Ctrl+clique numa linha para posicionar o player entre duas frases."
						>Criar espaço</button
					>
					{#if gapNotice}
						<span class="text-[11px] {accent.clock}">{gapNotice}</span>
					{/if}
					{#if timingClipboard.value}
						<span class="text-[11px] text-zinc-500"
							>copiado: {timingClipboard.value.sourceLabel}</span
						>
					{/if}
					{#if editorState.project.timing.length > 0}
						<button
							class="cursor-pointer text-xs tabular-nums transition-colors {clearAllConfirm
								? 'font-medium text-red-400 hover:text-red-300'
								: 'text-zinc-500 hover:text-zinc-300'}"
							onclick={requestClearAll}
							onblur={() => {
								if (clearAllTimeout != null) clearTimeout(clearAllTimeout)
								clearAllConfirm = false
								clearAllTimeout = null
							}}
						>
							{clearAllConfirm ? 'confirmar limpar tudo?' : 'limpar tudo'}
						</button>
					{/if}
					<span class="text-xs text-zinc-500 tabular-nums"
						>{editorState.project.timing.length} linha{editorState.project.timing.length !== 1
							? 's'
							: ''} sincronizada{editorState.project.timing.length !== 1 ? 's' : ''}</span
					>
				</div>
			{/if}
		</div>
		<div class="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-zinc-500">
			<span
				><kbd class="mr-0.5 rounded bg-zinc-800 px-1 py-px font-mono text-zinc-400">X</kbd> início da
				linha</span
			>
			<span
				><kbd class="mr-0.5 rounded bg-zinc-800 px-1 py-px font-mono text-zinc-400">C</kbd> fim da linha</span
			>
			<span
				><kbd class="mr-0.5 rounded bg-zinc-800 px-1 py-px font-mono text-zinc-400">,</kbd> início palavra</span
			>
			<span
				><kbd class="mr-0.5 rounded bg-zinc-800 px-1 py-px font-mono text-zinc-400">.</kbd> fim palavra</span
			>
			<span
				><kbd class="mr-0.5 rounded bg-zinc-800 px-1 py-px font-mono text-zinc-400">Ctrl+clique</kbd
				> ir ao ponto na música</span
			>
			<span
				><kbd class="mr-0.5 rounded bg-zinc-800 px-1 py-px font-mono text-zinc-400"
					>Shift+clique</kbd
				> selecionar trecho (início → fim)</span
			>
			<span
				><kbd class="mr-0.5 rounded bg-zinc-800 px-1 py-px font-mono text-zinc-400"
					>clique no tempo</kbd
				> editar manualmente</span
			>
			<span
				><kbd class="mr-0.5 rounded bg-zinc-800 px-1 py-px font-mono text-zinc-400">Del</kbd> limpar linha</span
			>
		</div>
		{#if selectedRange()}
			{@const r = selectedRange()!}
			<div class="mt-2 text-[11px] {accent.clock}">
				Trecho selecionado: linhas {r.start + 1}–{r.end + 1} ({r.end - r.start + 1} linha(s)). Clique
				em “Copiar sincronia”, depois selecione a linha de destino e clique em “Colar sincronia (deslocar)”.
			</div>
		{:else}
			<div class="mt-2 text-[11px] text-zinc-500">
				Para copiar sincronia de refrão: clique na 1ª linha, Shift+clique na última, depois “Copiar
				sincronia”.
			</div>
		{/if}
	</div>

	{#if editorState.project}
		<div class="min-h-0 flex-1 overflow-y-auto px-2 py-2">
			{#each rows as row, i (row.kind === 'lyric' ? row.lyricIndex : `s-${i}-${row.node.name}`)}
				{#if row.kind === 'section'}
					<!-- Section header divider -->
					<div class="mt-3 mb-1 flex items-center gap-2 px-2 first:mt-0">
						<div class="h-px flex-1 bg-zinc-700"></div>
						<span class="text-xs font-medium tracking-wider text-zinc-500 uppercase">
							{row.node.name}
						</span>
						<div class="h-px flex-1 bg-zinc-700"></div>
					</div>
				{:else}
					{@const isActive = activeLineIdx === row.lyricIndex}
					{@const isSelected = selectedLineIdx === row.lyricIndex}
					{@const lt = getLineTiming(row.lyricIndex)}
					{@const showWords = isActive || isSelected}
					{@const isPlaying = isLinePlaybackActive(lt)}
					{@const inRange = (() => {
						const r = selectedRange()
						if (!r) return false
						const pos = lyricRows.findIndex((x) => x.lyricIndex === row.lyricIndex)
						return pos >= r.start && pos <= r.end
					})()}

					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div
						class="group relative my-0.5 flex cursor-pointer items-center gap-2 rounded px-2 py-1 transition-colors
							{isActive
							? accent.active
							: inRange
								? accent.range
								: isSelected
									? accent.selected
									: isPlaying
										? 'bg-emerald-900/40 text-emerald-200'
										: lt
											? 'text-zinc-200 hover:bg-zinc-800'
											: 'text-zinc-500 hover:bg-zinc-800'}"
						use:registerLineEl={row.lyricIndex}
						onclick={(e: MouseEvent) => {
							selectedLineIdx = row.lyricIndex
							timingUi.selectedLineIndex = row.lyricIndex
							selectedWordIdx = 0
							if (e.shiftKey && rangeAnchorIdx != null) {
								rangeEndIdx = row.lyricIndex
							} else if (!(e.ctrlKey || e.metaKey)) {
								rangeAnchorIdx = row.lyricIndex
								rangeEndIdx = row.lyricIndex
							}
							if (e.ctrlKey || e.metaKey) jumpToLine(row.lyricIndex)
						}}
					>
						<!-- Line number -->
						<span
							class="w-6 shrink-0 text-right font-mono text-xs leading-6
								{isActive ? accent.lineNum : isPlaying ? 'text-emerald-400' : 'text-zinc-600'}"
						>
							{row.lyricIndex}
						</span>

						<!-- Line content -->
						<div class="min-w-0 flex-1">
							{#if showWords && row.words.length > 0}
								<!-- Word-level display -->
								<div class="flex flex-wrap gap-x-1 gap-y-1">
									{#each row.words as word, wi (wi)}
										{@const isActiveWord = isActive && activeWordIdx === wi}
										{@const isSelectedWord = (isActive || isSelected) && selectedWordIdx === wi}
										{@const wt = lt && wi < lt.wordTimings.length ? lt.wordTimings[wi] : undefined}
										{@const isWordPlaying = isWordPlaybackActive(lt, wi)}

										<!-- svelte-ignore a11y_click_events_have_key_events -->
										<!-- svelte-ignore a11y_no_static_element_interactions -->
										<span
											class="inline-flex flex-col items-center"
											onclick={(e: MouseEvent) => {
												e.stopPropagation()
												selectedWordIdx = wi
											}}
										>
											<!-- Word timing (ruby-like, above) -->
											{#if wt}
												<span
													class="text-center font-mono leading-tight
														{isActive ? `text-[6px] ${accent.wordActive}` : 'text-[9px] text-zinc-500'}"
												>
													{formatOffset(wt.offset)}{#if wt.duration != null}<span
															class="text-zinc-600">/{wt.duration.toFixed(2)}</span
														>{/if}
												</span>
											{:else if showWords}
												<span class="text-[9px] leading-tight">&nbsp;</span>
											{/if}

											<!-- Word text -->
											<span
												class="rounded px-0.5 leading-6
													{isActiveWord
													? 'bg-amber-500 font-medium text-black'
													: isSelectedWord
														? 'ring-1 ring-amber-400 ring-inset'
														: isWordPlaying
															? 'bg-emerald-300/30 text-emerald-100'
															: ''}"
											>
												{word}
											</span>
										</span>
									{/each}
								</div>
							{:else}
								<!-- Simple line display -->
								<span class="leading-6">{row.node.text}</span>
							{/if}

							<!-- Sublines (read-only): ruby above hint + tr below caption -->
							{#each row.node.sublines as sub (sub.kind + sub.text)}
								{#if sub.kind === 'ruby'}
									<div
										class="mt-0.5 flex flex-wrap gap-x-1 font-mono text-[10px] text-slate-400 italic"
									>
										<span class="text-zinc-600">ruby</span>
										<span>{sub.text}</span>
									</div>
								{:else}
									<div class="mt-0.5 text-[11px] text-zinc-400 italic">
										<span class="text-zinc-600 not-italic"
											>tr{sub.langTag ? ` ${sub.langTag}` : ''}</span
										>
										&nbsp;{sub.text}
									</div>
								{/if}
							{/each}
						</div>

						<!-- Timing controls (single horizontal line) -->
						<div class="flex shrink-0 items-center gap-1.5 font-mono text-xs">
							{#if lt}
								<label class="flex items-center gap-1" title="Início (s) — clique para editar">
									<span class="text-[10px] text-zinc-600">início</span>
									<input
										type="number"
										step="0.001"
										min="0"
										class="w-[4.5rem] rounded bg-transparent px-1 text-right text-xs leading-6 outline-none hover:bg-zinc-700/60 focus:bg-zinc-900 {isActive
											? accent.startInput
											: 'text-zinc-400'}"
										value={lt.start.toFixed(3)}
										onclick={(e) => e.stopPropagation()}
										onchange={(e) => setLineStart(row.lyricIndex, Number(e.currentTarget.value))}
									/>
								</label>
								{#if lt.duration != null}
									<label class="flex items-center gap-1" title="Fim (s) — clique para editar">
										<span class="text-[10px] text-zinc-600">fim</span>
										<input
											type="number"
											step="0.001"
											min="0"
											class="w-[4.5rem] rounded bg-transparent px-1 text-right text-xs leading-6 outline-none hover:bg-zinc-700/60 focus:bg-zinc-900 {isActive
												? accent.endInput
												: 'text-zinc-400'}"
											value={(lt.start + lt.duration).toFixed(3)}
											onclick={(e) => e.stopPropagation()}
											onchange={(e) => setLineEnd(row.lyricIndex, Number(e.currentTarget.value))}
										/>
									</label>
								{:else}
									<span class="rounded px-1 text-[10px] text-zinc-600">sem fim</span>
								{/if}
								<button
									class="cursor-pointer rounded px-1.5 py-0.5 text-[11px] text-zinc-400 hover:bg-zinc-700/60 hover:text-zinc-100"
									onclick={(e) => {
										e.stopPropagation()
										jumpToLine(row.lyricIndex)
									}}
									title="Ir para este ponto na música">ir ▶</button
								>
							{:else if isSelected && !isActive}
								<span class="font-mono text-xs leading-6 {accent.clock}">
									{formatTime(editorState.currentTime)}
								</span>
							{/if}
						</div>
					</div>
				{/if}
			{/each}

			{#if rows.length === 0}
				<p class="px-2 py-4 text-center text-sm text-zinc-500">
					{t(
						'Sem letras para sincronizar. Adicione a letra na aba Letra primeiro.',
						'No lyrics to time. Add lyrics in the Lyrics tab first.',
					)}
				</p>
			{/if}
		</div>
	{:else}
		<div class="p-4">
			<p class="text-zinc-500">{t('Nenhum projeto carregado.', 'No project loaded.')}</p>
		</div>
	{/if}
</div>
