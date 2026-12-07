// ---------------------------------------------------------------------------
// Reusable movements for animated backgrounds.
//
// Every movement is a pure function of absolute time (plus per-element
// constants) — no hidden state, so any frame renders independently and the
// preview matches the export pixel-for-pixel. Compose them freely: a template
// element can rotate while it oscillates while it drifts on a parallax band.
// ---------------------------------------------------------------------------

/** Rotation angle in radians, advancing `speed` turns per second. */
export function rotation(t: number, speed: number, phase = 0): number {
	return (t * speed + phase) * Math.PI * 2
}

/**
 * Scale factor pulsing around `base`: base + amount·sin(2π·freq·t + phase).
 * With `freq` taken from the project BPM this syncs to the beat grid.
 */
export function pulse(t: number, freq: number, amount: number, base = 1, phase = 0): number {
	return base + amount * Math.sin(2 * Math.PI * freq * t + phase)
}

/** Vertical (or any-axis) offset oscillating ±amplitude at freq Hz. */
export function oscillation(t: number, freq: number, amplitude: number, phase = 0): number {
	return amplitude * Math.sin(2 * Math.PI * freq * t + phase)
}

/** Linear displacement; `speed` is in units (usually px or widths) per second. */
export function displacement(t: number, speed: number): number {
	return t * speed
}

/**
 * Repetition: a displacement wrapped into [0, span), so elements leaving one
 * side re-enter on the other forever (marquee / conveyor-belt motion).
 */
export function repetition(t: number, speed: number, span: number): number {
	if (span <= 0) return 0
	return (((t * speed) % span) + span) % span
}

/**
 * Parallax factor: how far an element at `depth` (0 = horizon, 1 = foreground)
 * shifts for the same camera pan. Deeper elements move slower and smaller.
 */
export function parallaxFactor(depth: number): number {
	return 0.15 + 0.85 * Math.min(1, Math.max(0, depth))
}

/** Position within the current beat, 0..1 (needs the project tempo). */
export function beatPhase(t: number, bpm: number, anchor: number): number {
	if (bpm <= 0) return 0
	const period = 60 / bpm
	const raw = (((t - anchor) % period) + period) % period
	return raw / period
}

/**
 * Decaying pulse after the last lyric line transition: jumps to 1 at each
 * line start and eases back to 0 over `decay` seconds. Returns 0 before the
 * first line.
 */
export function linePulse(t: number, lineStarts: number[], decay = 0.6): number {
	let last = -Infinity
	for (const start of lineStarts) {
		if (start <= t) last = Math.max(last, start)
		else break
	}
	if (last === -Infinity) return 0
	const elapsed = t - last
	if (elapsed >= decay) return 0
	// Smooth (cosine) ease-out.
	return 0.5 + 0.5 * Math.cos((elapsed / decay) * Math.PI)
}
