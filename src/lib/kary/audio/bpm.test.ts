import { describe, expect, it } from 'vitest'
import { analyzeTempo } from './bpm'

/** Synthetic click track: a short percussive burst every `60/bpm` seconds. */
function clickTrack(bpm: number, seconds = 30, sampleRate = 44100): Float32Array {
	const samples = new Float32Array(seconds * sampleRate)
	const period = (60 / bpm) * sampleRate
	for (let t = 0; t * period < samples.length; t++) {
		const start = Math.round(t * period)
		for (let i = 0; i < 400 && start + i < samples.length; i++) {
			// Decaying burst — a plausible percussive onset envelope.
			samples[start + i] = (1 - i / 400) * (i % 2 === 0 ? 1 : -0.8)
		}
	}
	return samples
}

describe('analyzeTempo', () => {
	it('finds 120 BPM from a click track', () => {
		const candidates = analyzeTempo(clickTrack(120), 44100)

		expect(candidates.length).toBeGreaterThan(0)
		expect(candidates[0].bpm).toBeGreaterThanOrEqual(118)
		expect(candidates[0].bpm).toBeLessThanOrEqual(122)
	})

	it('finds 90 BPM and anchors on the first audible click', () => {
		const candidates = analyzeTempo(clickTrack(90), 44100)

		expect(candidates[0].bpm).toBeGreaterThanOrEqual(88)
		expect(candidates[0].bpm).toBeLessThanOrEqual(92)
		// The anchor is grid-equivalent to the true first click at t=0.
		const period = 60 / candidates[0].bpm
		const mod = candidates[0].anchor % period
		expect(Math.min(mod, period - mod)).toBeLessThan(0.05)
	})

	it('keeps the true tempo above its half/double confusion', () => {
		// A 120 BPM track must not report 60 as the strongest candidate.
		const candidates = analyzeTempo(clickTrack(120), 44100)
		const sixty = candidates.find((c) => Math.abs(c.bpm - 60) < 2)

		if (sixty) expect(sixty.confidence).toBeLessThan(1)
	})

	it('anchors are absolute times inside the track', () => {
		const bpm = 100
		const candidates = analyzeTempo(clickTrack(bpm), 44100)

		for (const candidate of candidates) {
			expect(candidate.anchor).toBeGreaterThanOrEqual(0)
			expect(candidate.anchor).toBeLessThan(30)
		}
	})

	it('returns nothing for silence', () => {
		expect(analyzeTempo(new Float32Array(44100 * 5), 44100)).toEqual([])
	})

	it('returns nothing for a flat signal', () => {
		const flat = new Float32Array(44100 * 5).fill(0.5)
		expect(analyzeTempo(flat, 44100)).toEqual([])
	})

	it('handles an offset start (clicks begin at 2s)', () => {
		const bpm = 128
		const sampleRate = 44100
		const samples = new Float32Array(32 * sampleRate)
		const period = (60 / bpm) * sampleRate
		for (let t = 0; ; t++) {
			const start = Math.round(2 * sampleRate + t * period)
			if (start >= samples.length) break
			for (let i = 0; i < 400 && start + i < samples.length; i++) {
				samples[start + i] = (1 - i / 400) * (i % 2 === 0 ? 1 : -0.8)
			}
		}

		const candidates = analyzeTempo(samples, sampleRate)
		expect(candidates[0].bpm).toBeGreaterThanOrEqual(126)
		expect(candidates[0].bpm).toBeLessThanOrEqual(130)
		expect(Math.abs(candidates[0].anchor - 2)).toBeLessThan(0.05)
	})
})
