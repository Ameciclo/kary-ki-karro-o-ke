import { expect, test } from '@playwright/test'

test.describe('home page', () => {
	test('home page shows New and Import buttons', async ({ page }) => {
		await page.goto('/')
		await expect(page.getByRole('heading', { name: 'kary' })).toBeVisible()
		await expect(page.getByRole('link', { name: 'New' })).toBeVisible()
		await expect(page.getByRole('button', { name: 'Import .kary' })).toBeVisible()
	})
})
