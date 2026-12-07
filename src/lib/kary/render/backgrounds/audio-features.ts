// ---------------------------------------------------------------------------
// Deterministic audio features for reactive backgrounds.
//
// Computed once from the decoded mono mix and sampled by absolute time, so
// the preview and the exported video see identical values (no live analyser,
// which would be non-deterministic across machines). Three bands, all cheap
// one-pass DSP:
//   - intensity: windowed RMS of the raw signal (loudness)
//   - bass:      windowed RMS after a one-pole low-pass (~180 Hz)
//   - treble:    windowed RMS of the first difference (high-frequency energy)
// ---------------------------------------------------------------------------

export interface AudioFeatures {
	/** Seconds between samples. */
	hop: number
	/** Normalized 0..1 per hop. */
	intensity: number[]
	/** Normalized 0..1 per hop. */
	bass: number[]
	/** Normalized 0..1 per hop. */
	treble: number[]
}

function windowRms(samples: Float32Array, hopSize: number, windows: number): Float32Array {
	const out = new Float32Array(windows)
	for (let w = 0; w < windows; w++) {
		const start = w * hopSize
		const end = Math.min(start + hopSize, samples.length)
		let sum = 0
		for (let i = start; i < end; i++) sum += samples[i] * samples[i]
		out[w] = Math.sqrt(sum / Math.max(1, end - start))
	}
	return out
}

/** Scale a window series into 0..1 by its own maximum. */
function normalize(series: Float32Array): number[] {
	let max = 0
	for (const v of series) if (v > max) max = v
	if (max <= 0) return Array.from(series, () => 0)
	return Array.from(series, (v) => v / max)
}

export function computeAudioFeatures(
	samples: Float32Array,
	sampleRate: number,
	hopSeconds = 0.05,
): AudioFeatures {
	const hopSize = Math.max(1, Math.round(sampleRate * hopSeconds))
	const windows = Math.ceil(samples.length / hopSize)

	// Bass proxy: one-pole low-pass, then per-window RMS.
	const alpha = 1 - Math.exp((-2 * Math.PI * 180) / sampleRate)
	const lowpassed = new Float32Array(samples.length)
	let lp = 0
	for (let i = 0; i < samples.length; i++) {
		lp += alpha * (samples[i] - lp)
		lowpassed[i] = lp
	}

	// Treble proxy: first difference emphasizes high frequencies.
	const diffed = new Float32Array(samples.length)
	for (let i = 1; i < samples.length; i++) diffed[i] = samples[i] - samples[i - 1]

	return {
		hop: hopSize / sampleRate,
		intensity: normalize(windowRms(samples, hopSize, windows)),
		bass: normalize(windowRms(lowpassed, hopSize, windows)),
		treble: normalize(windowRms(diffed, hopSize, windows)),
	}
}

/** Linear-interpolated sample of a feature series at time `t` (clamped). */
export function sampleFeature(series: number[], hop: number, t: number): number {
	if (series.length === 0) return 0
	const raw = t / hop
	const i = Math.floor(raw)
	if (i < 0) return series[0]
	if (i >= series.length - 1) return series[series.length - 1]
	const frac = raw - i
	return series[i] * (1 - frac) + series[i + 1] * frac
}
