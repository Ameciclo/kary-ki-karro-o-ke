<script lang="ts">
	import { onMount, onDestroy } from 'svelte'
	import * as monaco from 'monaco-editor'
	import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
	import { LANGUAGE_ID } from '$lib/kary/lyrics/monarch'
	import { getLyricLineNumberLabels } from '$lib/kary/lyrics/line-numbers'
	import { THEME_NAME } from '$lib/kary/lyrics/theme'
	import {
		registerLyricsLanguage,
		updateDiagnostics,
		updateLayoutDiagnostics,
	} from '$lib/kary/lyrics/language'
	import type { LayoutIssue } from '$lib/kary/layout-issues'

	interface Props {
		value: string
		onchange?: (value: string) => void
		lyricsLineNumbers?: boolean
		/** Overlay config — when provided, batch numbers appear in the gutter. */
		overlay?: { lines: number; batch: number }
		/** Layout issues from the renderer, pushed as Monaco diagnostics. */
		layoutIssues?: LayoutIssue[]
		/** Extra gutter text per *Monaco* line (e.g. syllable deltas), shown after the line number. */
		lineAnnotations?: Map<number, string>
		/** Called when the visible top line changes (for scroll sync). */
		onTopLineChange?: (line: number) => void
		/** When set, reveal this line at top (for scroll sync). */
		revealTopLine?: number
	}

	let {
		value,
		onchange,
		lyricsLineNumbers = false,
		overlay,
		layoutIssues,
		lineAnnotations,
		onTopLineChange,
		revealTopLine,
	}: Props = $props()

	let container: HTMLDivElement
	let editor: monaco.editor.IStandaloneCodeEditor | undefined
	let ignoreNextChange = false

	function getLineNumberOptions(
		source: string,
		annotations?: Map<number, string>,
	): Pick<
		monaco.editor.IStandaloneEditorConstructionOptions,
		'lineNumbers' | 'lineNumbersMinChars'
	> {
		const annotationChars = Math.max(
			0,
			...[...(annotations?.values() ?? [])].map((text) => text.length),
		)

		if (!lyricsLineNumbers) {
			return {
				lineNumbers: (lineNumber) => {
					const annotation = annotations?.get(lineNumber)
					return annotation ? `${annotation}|${lineNumber}` : String(lineNumber)
				},
				lineNumbersMinChars: 3 + annotationChars,
			}
		}

		const { labels, maxDigits } = getLyricLineNumberLabels(
			source,
			overlay?.lines,
			overlay?.batch,
			// undefined,
		)

		return {
			lineNumbers: (lineNumber) => {
				const label = labels.get(lineNumber) ?? ''
				const annotation = annotations?.get(lineNumber)
				return annotation ? `${annotation}|${label}` : label
			},
			lineNumbersMinChars: maxDigits + 2 + annotationChars,
		}
	}

	function updateLineNumbers(source: string) {
		if (!editor) return
		editor.updateOptions(getLineNumberOptions(source, lineAnnotations))
	}

	// -- Web worker setup (must run before any editor is created) ---------------
	self.MonacoEnvironment = {
		getWorker() {
			return new editorWorker()
		},
	}

	onMount(() => {
		registerLyricsLanguage()

		editor = monaco.editor.create(container, {
			value,
			language: LANGUAGE_ID,
			theme: THEME_NAME,
			automaticLayout: true,
			minimap: { enabled: false },
			fontSize: 14,
			fontFamily: "'CommitMono', 'Fira Code', monospace",
			allowVariableFonts: true,
			lineDecorationsWidth: 0,
			placeholder: 'Escreva ou cole a letra aqui...',
			renderLineHighlight: 'all',
			cursorSmoothCaretAnimation: 'on',
			scrollBeyondLastLine: false,
			wordWrap: 'on',
			padding: { top: 8, bottom: 8 },
			overviewRulerLanes: 0,
			hideCursorInOverviewRuler: true,
			overviewRulerBorder: false,
			scrollbar: {
				verticalScrollbarSize: 8,
				horizontalScrollbarSize: 8,
			},
			contextmenu: true,
			tabSize: 2,
			fixedOverflowWidgets: true,
			unicodeHighlight: {
				ambiguousCharacters: false,
			},
			'semanticHighlighting.enabled': true,
			...getLineNumberOptions(value, lineAnnotations),
		})

		// Initial diagnostics
		const model = editor.getModel()
		if (model) updateDiagnostics(model)

		// Scroll sync (top visible line)
		editor.onDidScrollChange((e) => {
			if (!e.scrollTopChanged) return
			const top = editor!.getVisibleRanges()[0]?.startLineNumber
			if (top && onTopLineChange) onTopLineChange(top)
		})

		// Content change listener
		editor.onDidChangeModelContent(() => {
			if (ignoreNextChange) {
				ignoreNextChange = false
				return
			}
			const newValue = editor!.getValue()
			updateLineNumbers(newValue)
			onchange?.(newValue)

			// Update diagnostics (debounced via requestIdleCallback)
			const model = editor!.getModel()
			if (model) {
				requestIdleCallback(() => updateDiagnostics(model))
			}
		})
	})

	onDestroy(() => {
		editor?.dispose()
	})

	// Sync external value changes into the editor
	$effect(() => {
		if (editor && value !== editor.getValue()) {
			ignoreNextChange = true
			editor.setValue(value)
			updateLineNumbers(value)
		}
	})

	$effect(() => {
		if (!editor) return
		updateLineNumbers(editor.getValue())
	})

	// Refresh gutter annotations when the caller recomputes them
	$effect(() => {
		if (!editor) return
		void lineAnnotations
		updateLineNumbers(editor.getValue())
	})

	// Push layout issues as Monaco diagnostics whenever they change
	$effect(() => {
		const issues = layoutIssues ?? []
		const model = editor?.getModel()
		if (!model) return
		updateLayoutDiagnostics(model, issues)
	})

	// Scroll sync: reveal requested top line
	let lastRevealed = -1
	$effect(() => {
		const line = revealTopLine
		if (!editor || !line || line === lastRevealed) return
		lastRevealed = line
		const current = editor.getVisibleRanges()[0]?.startLineNumber
		if (current === line) return
		editor.setScrollTop(editor.getTopForLineNumber(line))
	})
</script>

<div bind:this={container} class="h-full w-full"></div>
