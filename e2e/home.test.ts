import { expect, test } from '@playwright/test'

test.describe('home page', () => {
	test('home page shows New and Import buttons', async ({ page }) => {
		await page.goto('/')
		await expect(page.getByRole('heading', { name: 'Ki-Karro-Okê' })).toBeVisible()
		await expect(page.getByText('derivado do Kary')).toBeVisible()
		await expect(page.getByRole('link', { name: 'Novo' })).toBeVisible()
		await expect(page.getByRole('button', { name: 'Importar .kary' })).toBeVisible()
	})
})
