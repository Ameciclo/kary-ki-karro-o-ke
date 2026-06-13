/** A single resolved countdown numeral. */
export interface CountdownTick {
	/** Absolute time the numeral appears (its grid beat). */
	time: number
	/** The numeral shown (counts down N→1). */
	value: number
	/** How long the numeral stays on screen (until the next beat, or window end). */
	duration: number
	/** Fade-in duration (non-zero only for the first numeral). */
	fadeIn: number
	/** Fade-out duration (non-zero only for the last numeral). */
	fadeOut: number
}

/** The grid + window fields needed to resolve a countdown's numerals. */
export interface CountdownGrid {
	anchor: number
	interval: number
	start: number
	end: number
	fadeIn: number
	fadeOut: number
}

/**
 * Resolve a countdown to its numerals: the beat-grid beats (`anchor + k·interval`)
 * that fall within the window `[start, end]`, counting down N→1. The window is a
 * selector over the fixed grid — moving it changes which beats are included, not
 * the grid itself. Fade-in applies only to the first numeral, fade-out only to
 * the last.
 */
export function countdownTicks(cd: CountdownGrid): CountdownTick[] {
	if (cd.interval <= 0 || cd.end <= cd.start) return []
	const kMin = Math.ceil((cd.start - cd.anchor) / cd.interval - 1e-9)
	const kMax = Math.floor((cd.end - cd.anchor) / cd.interval + 1e-9)
	const beats: number[] = []
	for (let k = kMin; k <= kMax; k++) beats.push(cd.anchor + k * cd.interval)
	const m = beats.length
	const ticks: CountdownTick[] = []
	for (let i = 0; i < m; i++) {
		const next = i < m - 1 ? beats[i + 1] : cd.end
		ticks.push({
			time: beats[i],
			value: m - i,
			duration: Math.max(0, next - beats[i]),
			fadeIn: i === 0 ? cd.fadeIn : 0,
			fadeOut: i === m - 1 ? cd.fadeOut : 0,
		})
	}
	return ticks
}

/**
 * Resolve a bpm-based countdown to its numerals. Thin wrapper over
 * {@link countdownTicks} that converts `bpm` to the beat interval (`60/bpm`).
 * `bpm <= 0` yields no numerals.
 */
export function resolveCountdown(cd: {
	bpm: number
	anchor: number
	start: number
	end: number
	fadeIn: number
	fadeOut: number
}): CountdownTick[] {
	return countdownTicks({
		anchor: cd.anchor,
		interval: cd.bpm > 0 ? 60 / cd.bpm : 0,
		start: cd.start,
		end: cd.end,
		fadeIn: cd.fadeIn,
		fadeOut: cd.fadeOut,
	})
}

/**
 * Least-squares fit of tap timestamps to a uniform grid `t_k ≈ anchor + k·interval`.
 * Returns the fitted `{ anchor, interval, count }` (count = number of taps), or
 * `null` for fewer than 2 taps. Removes human jitter while preserving the tapped
 * tempo and phase.
 */
export function fitCountdownGrid(
	taps: number[],
): { anchor: number; interval: number; count: number } | null {
	const n = taps.length
	if (n < 2) return null
	// Linear regression of taps[k] against k: slope = interval, intercept = anchor.
	const sumK = (n * (n - 1)) / 2
	const sumKK = ((n - 1) * n * (2 * n - 1)) / 6
	let sumT = 0
	let sumKT = 0
	for (let k = 0; k < n; k++) {
		sumT += taps[k]
		sumKT += k * taps[k]
	}
	const denom = n * sumKK - sumK * sumK
	if (denom === 0) return null
	const interval = (n * sumKT - sumK * sumT) / denom
	const anchor = (sumT - interval * sumK) / n
	return { anchor, interval, count: n }
}
