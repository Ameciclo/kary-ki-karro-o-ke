import type { InterludeTiming, LineTiming } from '../kary'
import type { LyricsNode } from './ast'

// ---------------------------------------------------------------------------
// Timing reconciliation
//
// Lyric timings are keyed by ordinal (LineTiming.lineIndex, 1-based; interlude
// override index, 0-based). Editing the lyrics text re-enumerates those
// ordinals from scratch, so an insert/delete near the top would otherwise leave
// every downstream timing attached to the wrong line. This module diffs the old
// and new lyric-line sequences and rewrites the stored ordinals so each timing
// stays glued to its original line/interlude.
// ---------------------------------------------------------------------------

/** Whitespace-split token count, matching the renderer's word tokenization. */
function wordCount(text: string): number {
	return text.split(/\s+/).filter((s) => s.length > 0).length
}

/** Lyric-line texts in document order (1-based ordinal = arrayIndex + 1). */
export function extractLyricLines(nodes: LyricsNode[]): string[] {
	const lines: string[] = []
	for (const node of nodes) {
		if (node.type === 'lyric') lines.push(node.text)
	}
	return lines
}

/**
 * For each `[interlude]` marker (0-based ordinal = array index), the count of
 * lyric lines preceding it — its anchor. 0 means it sits before the first line.
 */
export function extractInterludePrevs(nodes: LyricsNode[]): number[] {
	const prevs: number[] = []
	let lyricIndex = 0
	for (const node of nodes) {
		if (node.type === 'lyric') lyricIndex++
		else if (node.type === 'command' && node.name === 'interlude') prevs.push(lyricIndex)
	}
	return prevs
}

export interface LineDiff {
	/** old 1-based lyric ordinal → new 1-based lyric ordinal. */
	lineMap: Map<number, number>
	/** old ordinals matched via positional pairing (text may differ). */
	substituted: Set<number>
	/** old ordinals with no counterpart in the new document. */
	removedOrdinals: number[]
}

/**
 * Diff two lyric-line text sequences. Equal lines anchor an LCS; the gaps
 * between anchors are paired positionally (substitution) so an in-line edit
 * keeps its slot rather than orphaning. Leftover old lines are removed; leftover
 * new lines are left untimed.
 */
export function diffLines(oldArr: string[], newArr: string[]): LineDiff {
	const n = oldArr.length
	const m = newArr.length

	// LCS DP table over line text.
	const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
	for (let i = n - 1; i >= 0; i--) {
		for (let j = m - 1; j >= 0; j--) {
			dp[i][j] =
				oldArr[i] === newArr[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
		}
	}

	// Backtrack to matched (oldIdx, newIdx) pairs, 0-based.
	const anchors: Array<[number, number]> = []
	let i = 0
	let j = 0
	while (i < n && j < m) {
		if (oldArr[i] === newArr[j]) {
			anchors.push([i, j])
			i++
			j++
		} else if (dp[i + 1][j] >= dp[i][j + 1]) {
			i++
		} else {
			j++
		}
	}

	const lineMap = new Map<number, number>()
	const substituted = new Set<number>()
	const removedOrdinals: number[] = []

	// Walk anchors, pairing the gap between each consecutive pair of anchors.
	let prevOld = 0
	let prevNew = 0
	const handleGap = (oldStart: number, oldEnd: number, newStart: number, newEnd: number) => {
		const oldGap = oldEnd - oldStart
		const newGap = newEnd - newStart
		const paired = Math.min(oldGap, newGap)
		for (let k = 0; k < paired; k++) {
			const oldOrd = oldStart + k + 1
			const newOrd = newStart + k + 1
			lineMap.set(oldOrd, newOrd)
			substituted.add(oldOrd)
		}
		for (let k = paired; k < oldGap; k++) removedOrdinals.push(oldStart + k + 1)
		// Leftover new lines (newStart+paired .. newEnd) stay untimed — no action.
	}

	for (const [oldIdx, newIdx] of anchors) {
		handleGap(prevOld, oldIdx, prevNew, newIdx)
		lineMap.set(oldIdx + 1, newIdx + 1) // exact match
		prevOld = oldIdx + 1
		prevNew = newIdx + 1
	}
	handleGap(prevOld, n, prevNew, m)

	return { lineMap, substituted, removedOrdinals }
}

// ---------------------------------------------------------------------------
// Tombstone cache — session-only, rescues deleted timings across edits
// (undo, cut/paste line-moves). Keyed by exact line text; most-recent match
// wins. Capped FIFO. Not persisted to KDL.
// ---------------------------------------------------------------------------

export interface TombstoneEntry {
	text: string
	timing: LineTiming
}
export type Tombstone = TombstoneEntry[]

const TOMBSTONE_CAP = 100

export function createTombstone(): Tombstone {
	return []
}

function pushTombstone(tomb: Tombstone, text: string, timing: LineTiming): void {
	tomb.push({ text, timing })
	if (tomb.length > TOMBSTONE_CAP) tomb.shift()
}

function takeTombstone(tomb: Tombstone, text: string): LineTiming | undefined {
	for (let k = tomb.length - 1; k >= 0; k--) {
		if (tomb[k].text === text) return tomb.splice(k, 1)[0].timing
	}
	return undefined
}

// ---------------------------------------------------------------------------
// reconcile
// ---------------------------------------------------------------------------

export interface ReconcileResult {
	timing: LineTiming[]
	interludes: InterludeTiming[]
}

/**
 * Remap stored timings from the old lyrics document to the new one. Mutates
 * `tombstone` (parks removed timings, consumes restorable ones). Returns fresh
 * arrays; the caller assigns them back onto the project.
 */
export function reconcile(
	oldNodes: LyricsNode[],
	newNodes: LyricsNode[],
	timing: LineTiming[],
	interludes: InterludeTiming[],
	tombstone: Tombstone,
): ReconcileResult {
	const oldLines = extractLyricLines(oldNodes)
	const newLines = extractLyricLines(newNodes)
	const { lineMap, substituted, removedOrdinals } = diffLines(oldLines, newLines)

	// 1. Remap surviving line timings; park removed ones in the tombstone.
	const newTiming: LineTiming[] = []
	const covered = new Set<number>()
	const removedSet = new Set(removedOrdinals)
	for (const t of timing) {
		const target = lineMap.get(t.lineIndex)
		if (target === undefined) {
			if (removedSet.has(t.lineIndex)) {
				pushTombstone(tombstone, oldLines[t.lineIndex - 1] ?? '', t)
			}
			// Timing for a line that vanished without being in the diff (stale
			// ordinal beyond the document) is dropped silently.
			continue
		}
		let wordTimings = t.wordTimings
		if (substituted.has(t.lineIndex)) {
			const oldText = oldLines[t.lineIndex - 1] ?? ''
			const newText = newLines[target - 1] ?? ''
			if (wordCount(oldText) !== wordCount(newText)) wordTimings = []
		}
		newTiming.push({ ...t, lineIndex: target, wordTimings })
		covered.add(target)
	}

	// 2. Restore tombstoned timings onto inserted lines whose text matches.
	for (let newOrd = 1; newOrd <= newLines.length; newOrd++) {
		if (covered.has(newOrd)) continue
		const restored = takeTombstone(tombstone, newLines[newOrd - 1])
		if (restored) {
			newTiming.push({ ...restored, lineIndex: newOrd })
			covered.add(newOrd)
		}
	}

	// 3. Remap interlude overrides by anchored neighbor line.
	const interludeMap = remapInterludes(oldNodes, newNodes, lineMap)
	const newInterludes: InterludeTiming[] = []
	for (const o of interludes) {
		const target = interludeMap.get(o.index)
		if (target !== undefined) newInterludes.push({ ...o, index: target })
	}

	return { timing: newTiming, interludes: newInterludes }
}

/**
 * Map old interlude ordinals → new interlude ordinals by their anchor (count of
 * preceding lyric lines), translated through `lineMap`. Interludes sharing an
 * anchor are matched in positional order.
 */
function remapInterludes(
	oldNodes: LyricsNode[],
	newNodes: LyricsNode[],
	lineMap: Map<number, number>,
): Map<number, number> {
	const oldPrevs = extractInterludePrevs(oldNodes)
	const newPrevs = extractInterludePrevs(newNodes)

	// Translate an old anchor into the new ordinal space. Walks down to the
	// nearest surviving predecessor when the exact anchor line was removed.
	const mapPrev = (prev: number): number => {
		for (let p = prev; p >= 1; p--) {
			const mapped = lineMap.get(p)
			if (mapped !== undefined) return mapped
		}
		return 0
	}

	// New interlude ordinals grouped by anchor, in document order (a queue).
	const byAnchor = new Map<number, number[]>()
	newPrevs.forEach((prev, ordinal) => {
		const list = byAnchor.get(prev) ?? []
		list.push(ordinal)
		byAnchor.set(prev, list)
	})

	const map = new Map<number, number>()
	oldPrevs.forEach((prev, oldOrdinal) => {
		const queue = byAnchor.get(mapPrev(prev))
		if (queue && queue.length > 0) map.set(oldOrdinal, queue.shift()!)
	})
	return map
}
