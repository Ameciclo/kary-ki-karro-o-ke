// ---------------------------------------------------------------------------
// Layout Issues — detected problems with lyrics rendering layout
// ---------------------------------------------------------------------------

export type LayoutIssueSeverity = 'error' | 'warning'

export interface LayoutIssue {
	/** Stable identifier for deduplication (e.g. "lines-overflow", "line-too-long:3"). */
	id: string
	severity: LayoutIssueSeverity
	/** Short human-readable description. */
	message: string
	/** Guidance on how to fix the issue. */
	suggestion: string
	/** Optional 1-based lyric line index related to this issue. */
	lineIndex?: number
}
