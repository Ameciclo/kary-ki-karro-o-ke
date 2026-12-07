/**
 * Local tempo analysis — onset-flux comb filter over the decoded audio.
 *
 * Pure DSP: takes a mono signal, returns BPM candidates with a beat-grid
 * anchor. Nothing here touches the DOM, the network or the project model, so
 * it runs in tests with synthetic click tracks and in the browser with the
 * loaded audio. Estimation only — the user always confirms the final BPM.
 *
 * Why a comb filter and not plain autocorrelation: for a steady beat the
 * comb score of a tempo and of its half are nearly identical (every other
 * beat still lands on an onset), so a small log-normal prior around
 * ~120 BPM breaks the tie the way a human foot would.
 */

export interface BpmCandidate {
	/** Estimated tempo in beats per minute. */
	bpm: number
	/** Normalized strength relative to the best candidate (0..1). */
	confidence: number
	/** Phase of the first beat, in seconds (0 <= anchor < beat period). */
	anchor: number
}

export interface DetectBpmOptions {
	/** Lower tempo bound. Default 60. */
	minBpm?: number
	/** Upper tempo bound. Default 200. */
	maxBpm?: number
	/** Analysis hop size in seconds. Default ~11.6ms (512 samples @ 44.1k). */
	hopSeconds?: number
	/** How many candidates to return. Default 3. */
	maxCandidates?: number
}

/** Log-normal tempo prior, one octave sigma, centered at 120 BPM. */
function tempoPrior(bpm: number): number {
	const octaves = Math.log2(bpm / 120)
	return Math.exp(-0.5 * octaves * octaves)
}

interface Envelope {
	/** Rectified energy-difference per frame (the "onset strength" signal). */
	flux: Float32Array
	/** Frames per second. */
	frameRate: number
}

function buildOnsetEnvelope(
	samples: Float32Array,
	sampleRate: number,
	hopSeconds: number,
): Envelope {
	const hop = Math.max(1, Math.round(sampleRate * hopSeconds))
	const frames = Math.floor(samples.length / hop)
	const flux = new Float32Array(frames)

	let previous = 0
	for (let f = 0; f < frames; f++) {
		const start = f * hop
		let energy = 0
		for (let i = start; i < start + hop; i++) {
			const s = samples[i]
			energy += s * s
		}
		// Frame 0 is skipped: rising from "nothing" to any steady signal
		// would otherwise register one fake onset at the very start.
		if (f > 0) flux[f] = Math.max(0, energy - previous)
		previous = energy
	}
	return { flux, frameRate: sampleRate / hop }
}

/** Linearly interpolated onset strength at a fractional frame position. */
function fluxAt(flux: Float32Array, position: number): number {
	const i = Math.floor(position)
	if (i < 0 || i >= flux.length) return 0
	const frac = position - i
	const a = flux[i]
	const b = i + 1 < flux.length ? flux[i + 1] : 0
	return a + (b - a) * frac
}

/**
 * Comb score for one beat period: mean onset strength at beat positions,
 * maximized over the beat phase. Returns the best phase in frames.
 */
function combScore(flux: Float32Array, lag: number): { score: number; phase: number } {
	const steps = Math.max(1, Math.ceil(lag * 2))
	let bestScore = -1
	let bestPhase = 0

	for (let s = 0; s < steps; s++) {
		const phase = (s * lag) / steps
		let sum = 0
		let count = 0
		for (let t = phase; t < flux.length; t += lag) {
			sum += fluxAt(flux, t)
			count++
		}
		const mean = count > 0 ? sum / count : 0
		if (mean > bestScore) {
			bestScore = mean
			bestPhase = phase
		}
	}
	return { score: bestScore, phase: bestPhase }
}

/**
 * Anchor for a candidate grid: the first strong onset of the track snapped to
 * the nearest grid point, so beat 1 sits where the music actually begins
 * instead of at an arbitrary phase rotation. (Grid-equivalent anchors are
 * valid for the metronome; this just picks the most human-readable one.)
 */
function anchorTime(flux: Float32Array, phase: number, lag: number, maxFlux: number): number {
	const threshold = 0.3 * maxFlux
	let first = -1
	for (let i = 0; i < flux.length; i++) {
		if (flux[i] >= threshold) {
			first = i
			break
		}
	}
	if (first < 0) return Math.max(0, phase)

	const k = Math.round((first - phase) / lag)
	return Math.max(0, phase + k * lag)
}

/** Estimate tempo candidates (strongest first) from a mono signal. */
export function analyzeTempo(
	samples: Float32Array,
	sampleRate: number,
	options: DetectBpmOptions = {},
): BpmCandidate[] {
	const minBpm = options.minBpm ?? 60
	const maxBpm = options.maxBpm ?? 200
	const maxCandidates = options.maxCandidates ?? 3
	if (samples.length === 0 || sampleRate <= 0 || minBpm >= maxBpm) return []

	const { flux, frameRate } = buildOnsetEnvelope(
		samples,
		sampleRate,
		options.hopSeconds ?? 512 / 44100,
	)

	let total = 0
	let maxFlux = 0
	for (let i = 0; i < flux.length; i++) {
		total += flux[i]
		if (flux[i] > maxFlux) maxFlux = flux[i]
	}
	if (total <= 0) return [] // silence (or a perfectly flat signal)

	// Score every 0.25 BPM in range and collect local maxima.
	const scores: { bpm: number; score: number; phase: number }[] = []
	for (let bpm = minBpm; bpm <= maxBpm; bpm += 0.25) {
		const lag = (frameRate * 60) / bpm
		const { score, phase } = combScore(flux, lag)
		scores.push({ bpm, score: score * tempoPrior(bpm), phase })
	}

	const peaks = scores.filter(
		(score, i) =>
			(i === 0 || score.score >= scores[i - 1].score) &&
			(i === scores.length - 1 || score.score > scores[i + 1].score),
	)
	if (peaks.length === 0) return []

	peaks.sort((a, b) => b.score - a.score)

	// Deduplicate peaks that are within 2% of an already-kept, stronger one.
	const kept = peaks.filter(
		(peak, i) => !peaks.slice(0, i).some((k) => Math.abs(k.bpm - peak.bpm) / k.bpm < 0.02),
	)

	const best = kept[0]
	return kept.slice(0, maxCandidates).map((peak) => {
		const lag = (frameRate * 60) / peak.bpm
		const anchorFrame = anchorTime(flux, peak.phase, lag, maxFlux)
		return {
			bpm: Math.round(peak.bpm * 10) / 10,
			confidence: best.score > 0 ? Math.min(1, peak.score / best.score) : 0,
			anchor: Math.round((anchorFrame / frameRate) * 1000) / 1000,
		}
	})
}
