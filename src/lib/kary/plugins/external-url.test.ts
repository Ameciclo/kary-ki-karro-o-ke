import { describe, expect, it } from 'vitest'
import { safeExternalUrl, serverPageUrl } from './external-url'

describe('safeExternalUrl', () => {
	it('accepts http and https links', () => {
		expect(safeExternalUrl('https://example.com/watch?v=1')).toBe('https://example.com/watch?v=1')
		expect(safeExternalUrl('http://localhost:8000/')).toBe('http://localhost:8000/')
	})
	it('rejects unsafe, invalid or credential-bearing links', () => {
		expect(safeExternalUrl('javascript:alert(1)')).toBeNull()
		expect(safeExternalUrl('https://user:pass@example.com')).toBeNull()
		expect(safeExternalUrl('not a url')).toBeNull()
	})
})

describe('serverPageUrl', () => {
	it('removes query and fragment without changing the server path', () => {
		expect(serverPageUrl('http://localhost:8000/base?token=secret#other')).toBe(
			'http://localhost:8000/base',
		)
	})
	it('rejects unsafe URLs and embedded credentials', () => {
		expect(serverPageUrl('https://user:pass@example.com')).toBeNull()
		expect(serverPageUrl('javascript:alert(1)')).toBeNull()
	})
})
