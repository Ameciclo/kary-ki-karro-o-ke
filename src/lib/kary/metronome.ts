/**
 * Web Audio metronome: synthesized click track for the timeline beat grid.
 * No audio assets — clicks are short oscillator blips. The accented (measure
 * downbeat) click is higher-pitched than the regular beat click.
 *
 * Clicks are scheduled with a small lookahead against the AudioContext clock,
 * mapping media (project) time to realtime via the current playback rate, so
 * timing stays accurate between animation frames.
 */

let ctx: AudioContext | null = null
/** Next grid beat index to schedule (k in `anchor + k·period`). */
let nextBeatK = 0
let lastAnchor = Number.NaN
let lastBpm = Number.NaN

function getCtx(): AudioContext {
	if (!ctx) ctx = new AudioContext()
	return ctx
}

/** Create/resume the AudioContext. Call from a user gesture (e.g. the toggle). */
export function primeMetronome(): void {
	const c = getCtx()
	if (c.state === 'suspended') void c.resume()
}

/** Forget scheduling position — call on seek, play start, and pause. */
export function resetMetronome(): void {
	nextBeatK = 0
	lastAnchor = Number.NaN
	lastBpm = Number.NaN
}

interface TickOptions {
	/** Current project/media time in seconds. */
	mediaTime: number
	bpm: number
	beatsPerMeasure: number
	/** Absolute time in seconds of a downbeat. */
	anchor: number
	/** Playback rate (media seconds per realtime second). */
	rate: number
	/** Click volume (0–1). */
	volume: number
	/** Audio offset (seconds, positive = audio behind video) */
	audioOffset: number
}

/** Schedule any beats falling within the lookahead window. Call each frame while playing. */
export function metronomeTick(opts: TickOptions): void {
	const { mediaTime, bpm, beatsPerMeasure, anchor, rate, volume, audioOffset } = opts
	if (bpm <= 0 || rate <= 0 || volume <= 0) return
	const period = 60 / bpm
	const perMeasure = beatsPerMeasure > 0 ? beatsPerMeasure : 4

	const c = getCtx()
	if (c.state === 'suspended') void c.resume()

	// Look far enough ahead (in media seconds) to still schedule each beat before
	// its latency window, plus a frame of margin.
	const lookahead = audioOffset * rate + 0.12

	// Re-seek the grid index when the tempo changed or we drifted after a jump.
	const expected = anchor + nextBeatK * period
	if (anchor !== lastAnchor || bpm !== lastBpm || expected < mediaTime - period) {
		lastAnchor = anchor
		lastBpm = bpm
		nextBeatK = Math.ceil((mediaTime - anchor) / period - 1e-9)
	}

	while (true) {
		const beatTime = anchor + nextBeatK * period
		if (beatTime > mediaTime + lookahead) break
		if (beatTime >= mediaTime) {
			// Subtract latency so the click reaches the speaker at the beat's wall time.
			const when = Math.max(
				c.currentTime,
				c.currentTime + (beatTime - mediaTime) / rate - audioOffset,
			)
			const isMeasure = ((nextBeatK % perMeasure) + perMeasure) % perMeasure === 0
			playClick(c, when, isMeasure, volume)
		}
		nextBeatK++
	}
}

function playClick(c: AudioContext, when: number, accent: boolean, volume: number): void {
	const osc = c.createOscillator()
	const gain = c.createGain()
	osc.frequency.value = accent ? 1500 : 800
	const peak = (accent ? 0.9 : 0.7) * volume * 1.5
	gain.gain.setValueAtTime(0.0001, when)
	gain.gain.exponentialRampToValueAtTime(peak, when + 0.001)
	gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.05)
	osc.connect(gain).connect(c.destination)
	osc.start(when)
	osc.stop(when + 0.06)
}
