const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
	['year', 1000 * 60 * 60 * 24 * 365],
	['month', 1000 * 60 * 60 * 24 * 30],
	['week', 1000 * 60 * 60 * 24 * 7],
	['day', 1000 * 60 * 60 * 24],
	['hour', 1000 * 60 * 60],
	['minute', 1000 * 60],
]

/**
 * Format an epoch-ms timestamp as a relative time string (e.g. "2 hours ago",
 * "yesterday", "just now"), picking the largest applicable unit.
 */
export function formatRelativeTime(ms: number): string {
	if (!ms) return 'never'
	const diff = ms - Date.now()
	const abs = Math.abs(diff)

	for (const [unit, size] of UNITS) {
		if (abs >= size) {
			return rtf.format(Math.round(diff / size), unit)
		}
	}
	return 'just now'
}
