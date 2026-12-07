import { describe, expect, it } from 'vitest'
import {
	beatPhase,
	linePulse,
	oscillation,
	parallaxFactor,
	pulse,
	repetition,
	rotation,
} from './movements'

describe('movements', () => {
	it('rotation advances speed turns per second', () => {
		expect(rotation(0, 1)).toBe(0)
		expect(rotation(1, 2, 0)).toBeCloseTo(Math.PI * 4)
		expect(rotation(0, 1, 0.25)).toBeCloseTo(Math.PI / 2)
	})

	it('pulse oscillates around the base value', () => {
		expect(pulse(0, 1, 0.1)).toBe(1)
		expect(pulse(0.75, 1, 0.1)).toBeCloseTo(0.9, 6)
		expect(pulse(0.25, 1, 0.1, 2)).toBeCloseTo(2.1, 6)
	})

	it('oscillation stays within ±amplitude', () => {
		for (let t = 0; t < 10; t += 0.07) {
			const value = oscillation(t, 3, 5)
			expect(Math.abs(value)).toBeLessThanOrEqual(5)
		}
	})

	it('repetition wraps into [0, span) including negatives', () => {
		expect(repetition(0, 100, 10)).toBe(0)
		expect(repetition(0.15, 100, 10)).toBeCloseTo(5)
		expect(repetition(-0.03, 100, 10)).toBeCloseTo(7)
		expect(repetition(1, 100, 0)).toBe(0)
	})

	it('parallax grows with depth and is clamped', () => {
		expect(parallaxFactor(0)).toBeCloseTo(0.15)
		expect(parallaxFactor(1)).toBeCloseTo(1)
		expect(parallaxFactor(2)).toBeCloseTo(1)
		expect(parallaxFactor(-1)).toBeCloseTo(0.15)
		expect(parallaxFactor(0.5)).toBeGreaterThan(parallaxFactor(0.25))
	})

	it('beatPhase walks 0..1 within each beat, anchored', () => {
		const bpm = 120
		const anchor = 1
		expect(beatPhase(anchor, bpm, anchor)).toBe(0)
		expect(beatPhase(anchor + 0.25, bpm, anchor)).toBeCloseTo(0.5)
		expect(beatPhase(anchor - 0.25, bpm, anchor)).toBeCloseTo(0.5)
		expect(beatPhase(0, 0, 0)).toBe(0)
	})

	it('linePulse fires and decays at each line start', () => {
		const starts = [1, 3]
		expect(linePulse(0.5, starts)).toBe(0)
		expect(linePulse(1, starts)).toBe(1)
		expect(linePulse(1.3, starts, 0.6)).toBeCloseTo(0.5 + 0.5 * Math.cos((0.3 / 0.6) * Math.PI), 6)
		expect(linePulse(1.6, starts)).toBe(0)
		expect(linePulse(3.1, starts)).toBeGreaterThan(0.9)
	})
})
