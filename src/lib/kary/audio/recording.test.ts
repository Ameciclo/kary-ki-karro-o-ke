import { describe, expect, it } from 'vitest'
import { alignedWav } from './recording'

describe('alignedWav', () => {
	it('pads a take with silence at its project start', async () => {
		const data = new DataView(await alignedWav([new Float32Array([0.5, -1])], 2, 1).arrayBuffer())
		expect(data.getUint32(40, true)).toBe(8)
		expect(data.getInt16(44, true)).toBe(0)
		expect(data.getInt16(48, true)).toBe(16383)
		expect(data.getInt16(50, true)).toBe(-32768)
	})
	it('trims audio that would start before zero', async () => {
		const data = new DataView(
			await alignedWav([new Float32Array([0.2, 0.5])], 2, -0.5).arrayBuffer(),
		)
		expect(data.getUint32(40, true)).toBe(2)
		expect(data.getInt16(44, true)).toBe(16383)
	})
	it('rejects invalid timing', () => {
		expect(() => alignedWav([new Float32Array(1)], 44100, Infinity)).toThrow()
	})
})
