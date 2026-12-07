import { describe, expect, it } from 'vitest'
import { computeAudioFeatures, sampleFeature } from './audio-features'

/** A 440 Hz sine "song": steady loudness, strong treble, weak bass. */
function sine(seconds: number, sampleRate = 8000): Float32Array {
	const samples = new Float32Array(seconds * sampleRate)
	for (let i = 0; i < samples.length; i++) {
		samples[i] = 0.6 * Math.sin((2 * Math.PI * 440 * i) / sampleRate)
	}
	return samples
}

describe('computeAudioFeatures', () => {
	it('produces normalized 0..1 series with the right length', () => {
		const features = computeAudioFeatures(sine(2), 8000, 0.05)
		expect(features.hop).toBeCloseTo(0.05, 2)
		expect(features.intensity.length).toBe(40)
		for (const series of [features.intensity, features.bass, features.treble]) {
			for (const value of series) {
				expect(value).toBeGreaterThanOrEqual(0)
				expect(value).toBeLessThanOrEqual(1)
			}
			expect(Math.max(...series)).toBeCloseTo(1, 2)
		}
	})

	it('a high-frequency sine has more treble than bass energy', () => {
		const features = computeAudioFeatures(sine(2), 8000, 0.05)
		const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
		expect(mean(features.treble)).toBeGreaterThan(mean(features.bass))
	})

	it('silence yields all-zero series without NaN', () => {
		const features = computeAudioFeatures(new Float32Array(8000), 8000, 0.05)
		expect(features.intensity.every((v) => v === 0)).toBe(true)
		expect(features.bass.every((v) => v === 0)).toBe(true)
		expect(features.treble.every((v) => v === 0)).toBe(true)
	})
})

describe('sampleFeature', () => {
	it('interpolates and clamps at the edges', () => {
		const series = [0, 0.5, 1, 0.5]
		const hop = 1
		expect(sampleFeature(series, hop, -5)).toBe(0)
		expect(sampleFeature(series, hop, 0)).toBe(0)
		expect(sampleFeature(series, hop, 1.5)).toBeCloseTo(0.75)
		expect(sampleFeature(series, hop, 99)).toBe(0.5)
		expect(sampleFeature([], hop, 1)).toBe(0)
	})
})
