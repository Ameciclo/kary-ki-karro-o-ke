import { parseLyrics } from './parser'
import { computeBatchMap } from './layout'

export interface LyricLineNumberLabels {
	labels: Map<number, string>
	maxDigits: number
}

/**
 * Build line-number labels for the Monaco editor.
 *
 * When `M` and `B` are provided (overlay.lines / overlay.batch), each batch's
 * first line is labelled `"<batchNum>·<lyricNum>"`. All other lyric lines show
 * only their lyric number, right-padded with spaces so the columns align.
 * Non-lyric lines (commands, blanks) get an empty label.
 */
export function getLyricLineNumberLabels(
	source: string,
	M?: number,
	B?: number,
): LyricLineNumberLabels {
	const doc = parseLyrics(source)
	const labels = new Map<number, string>()
	let lyricNumber = 1

	const batchMap = M != null && B != null ? computeBatchMap(doc.nodes, M, B) : null

	// Collect lyric nodes so we can compute digit widths
	const lyricNodes: { monacoLine: number; lyricNum: number }[] = []
	for (const node of doc.nodes) {
		if (node.type !== 'lyric') continue
		lyricNodes.push({ monacoLine: node.range.start.line, lyricNum: lyricNumber })
		lyricNumber++
	}

	const totalLyrics = lyricNumber - 1
	const lyricDigits = Math.max(1, String(totalLyrics).length)

	if (batchMap && batchMap.size > 0) {
		const maxBatch = Math.max(...batchMap.values())

		for (const { monacoLine, lyricNum } of lyricNodes) {
			// const batch = batchMap.get(lyricNum)
			// if (batch != null) {
			// 	// Batch-start line: "<batchNum> <lyricNum>"
			// 	labels.set(
			// 		monacoLine,
			// 		String(batch) +
			// 			String.fromCharCode(0xa0).repeat(2) +
			// 			String(lyricNum).padStart(lyricDigits, String.fromCharCode(0xa0)),
			// 	)
			// } else {
			// 	// Non-batch-start
			// 	labels.set(monacoLine, String(lyricNum))
			// }
			labels.set(monacoLine, String(lyricNum))
		}

		return {
			labels,
			// maxDigits: Math.max(1, String(maxBatch).length) + lyricDigits + 1,
			maxDigits: Math.max(1, lyricDigits),
		}
	}

	// No batch info — plain lyric numbers
	for (const { monacoLine, lyricNum } of lyricNodes) {
		labels.set(monacoLine, String(lyricNum))
	}

	return {
		labels,
		maxDigits: lyricDigits + 1,
	}
}
