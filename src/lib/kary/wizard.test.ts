import { beforeEach, describe, expect, it } from 'vitest'
import { loadWizard, saveWizard } from './wizard'

describe('wizard progress', () => {
	beforeEach(() => localStorage.clear())
	it('keeps progress separate per project', () => {
		saveWizard('one', { step: 3, open: true })
		expect(loadWizard('one')).toEqual({ step: 3, open: true })
		expect(loadWizard('two')).toBeNull()
	})
	it('ignores malformed or out-of-range data', () => {
		localStorage.setItem('ki-karro-oke:wizard:one', '{"step":99,"open":true}')
		expect(loadWizard('one')).toBeNull()
		localStorage.setItem('ki-karro-oke:wizard:one', '{')
		expect(loadWizard('one')).toBeNull()
	})
})
