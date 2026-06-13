import { describe, expect, it } from 'vitest'
import { countdownTicks, fitCountdownGrid } from './countdown'

describe('countdownTicks', () => {
	const grid = { anchor: 10, interval: 1, fadeIn: 0, fadeOut: 0 }

	it('returns the grid beats inside the window, descending N→1', () => {
		const ticks = countdownTicks({ ...grid, start: 10, end: 13.5 })
		expect(ticks.map((t) => t.time)).toEqual([10, 11, 12, 13])
		expect(ticks.map((t) => t.value)).toEqual([4, 3, 2, 1])
		expect(ticks.map((t) => t.duration)).toEqual([1, 1, 1, 0.5])
	})

	it('moving the window selects different beats without changing the grid', () => {
		const ticks = countdownTicks({ ...grid, start: 11.5, end: 13.5 })
		expect(ticks.map((t) => t.time)).toEqual([12, 13])
		expect(ticks.map((t) => t.value)).toEqual([2, 1])
	})

	it('respects a phase offset', () => {
		const ticks = countdownTicks({
			anchor: 10.25,
			interval: 1,
			start: 10,
			end: 12.5,
			fadeIn: 0,
			fadeOut: 0,
		})
		expect(ticks.map((t) => t.time)).toEqual([10.25, 11.25, 12.25])
	})

	it('applies fade in only to the first and fade out only to the last', () => {
		const ticks = countdownTicks({ ...grid, start: 10, end: 13.5, fadeIn: 0.2, fadeOut: 0.3 })
		expect(ticks.map((t) => t.fadeIn)).toEqual([0.2, 0, 0, 0])
		expect(ticks.map((t) => t.fadeOut)).toEqual([0, 0, 0, 0.3])
	})

	it('returns empty for a non-positive window or interval', () => {
		expect(countdownTicks({ ...grid, start: 12, end: 10 })).toEqual([])
		expect(
			countdownTicks({ anchor: 10, interval: 0, start: 10, end: 13, fadeIn: 0, fadeOut: 0 }),
		).toEqual([])
	})
})

describe('fitCountdownGrid', () => {
	it('returns null for fewer than 2 taps', () => {
		expect(fitCountdownGrid([])).toBeNull()
		expect(fitCountdownGrid([1])).toBeNull()
	})

	it('recovers a clean uniform grid exactly', () => {
		const grid = fitCountdownGrid([10, 10.5, 11, 11.5])
		expect(grid).not.toBeNull()
		expect(grid!.count).toBe(4)
		expect(grid!.anchor).toBeCloseTo(10)
		expect(grid!.interval).toBeCloseTo(0.5)
	})

	it('averages out jitter to the underlying tempo and phase', () => {
		// True grid: anchor 4, interval 1. Symmetric jitter cancels in the fit.
		const grid = fitCountdownGrid([4.05, 4.95, 6.05, 6.95])
		expect(grid!.count).toBe(4)
		expect(grid!.anchor).toBeCloseTo(4, 1)
		expect(grid!.interval).toBeCloseTo(1, 1)
	})
})
