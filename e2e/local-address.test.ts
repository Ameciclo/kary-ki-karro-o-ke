import { expect, test } from '@playwright/test'

test('editor responde no endereço amigável e no endereço antigo', async ({ page }) => {
	for (const hostname of ['localhost', 'karaoke.localhost']) {
		await page.goto(`http://${hostname}:4173/?home`)
		await expect(page.getByRole('heading', { name: 'Ki-Karro-Okê' })).toBeVisible()
		expect(await page.evaluate(() => window.isSecureContext)).toBe(true)
		expect(
			await page.evaluate(async () => {
				try {
					await navigator.storage.getDirectory()
					return true
				} catch {
					return false
				}
			}),
		).toBe(true)
	}
})
