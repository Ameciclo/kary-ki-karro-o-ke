import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

test('página do servidor envia seleção e mostra falhas individuais', async ({ page }) => {
	let selected: string[] = []
	await page.route('**/jobs', async (route) => {
		expect(route.request().headers().authorization).toBe('Bearer test-token')
		const body = route.request().postData() ?? ''
		expect(body).not.toContain('test-token')
		expect(body).toContain('"steps":["cover"]')
		selected = ['cover']
		await route.fulfill({ json: { jobId: 'test' } })
	})
	await page.route('**/jobs/test', (route) =>
		route.fulfill({ json: { state: 'done', progress: 1 } }),
	)
	await page.route('**/jobs/test/files/install.json', (route) =>
		route.fulfill({ json: { steps: [{ id: 'cover', ok: false, error: 'sem espaço' }] } }),
	)
	await page.goto('/')
	await page.setContent(readFileSync('scripts/server-setup.html', 'utf8'))
	await page.locator('#token').fill('test-token')
	await page.getByText('Gerar capas', { exact: true }).click()
	await page.getByRole('button', { name: 'Baixar modelos selecionados' }).click()
	await expect(page.getByText('Alguns modelos não foram preparados.')).toBeVisible()
	await expect(page.getByText('Capa: falhou — sem espaço')).toBeVisible()
	expect(selected).toEqual(['cover'])
	await page.locator('#language').selectOption('en')
	await expect(page.getByRole('heading', { name: 'Set up your server' })).toBeVisible()
})
