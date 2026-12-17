import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

test('link rápido preenche token e remove fragmento sem enviar credenciais', async ({ page }) => {
	const token = 'teste &=% #á'
	await page.goto(`/?home#token=${encodeURIComponent(token)}`)
	await page.setContent(readFileSync('scripts/server-setup.html', 'utf8'))
	await expect(page.locator('#token')).toHaveValue(token)
	expect(new URL(page.url()).hash).toBe('')
	expect(new URL(page.url()).search).toBe('?home')
	expect(await page.evaluate(() => localStorage.getItem('server-token'))).toBeNull()
})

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
	await expect(page.getByText('Capa: Falhou — sem espaço')).toBeVisible()
	await expect(page.getByRole('button', { name: 'Selecionar modelos que falharam' })).toBeVisible()
	expect(selected).toEqual(['cover'])
	await page.locator('#language').selectOption('en')
	await expect(page.getByRole('heading', { name: 'Set up your server' })).toBeVisible()
})

test('solicita cancelamento e mostra estados individuais', async ({ page }) => {
	let cancelled = false
	await page.route('**/jobs', (route) => route.fulfill({ json: { jobId: 'cancel-test' } }))
	await page.route('**/jobs/cancel-test', (route) => {
		if (route.request().method() === 'DELETE') {
			cancelled = true
			return route.fulfill({ json: { ok: true, state: 'running' } })
		}
		return route.fulfill({
			json: cancelled
				? {
						state: 'cancelled',
						cancelRequested: true,
						steps: [
							{ id: 'cover', state: 'done' },
							{ id: 'cover-prompt', state: 'cancelled' },
						],
					}
				: {
						state: 'running',
						steps: [
							{ id: 'cover', state: 'running', progress: null },
							{ id: 'cover-prompt', state: 'queued' },
						],
					},
		})
	})
	await page.goto('/')
	await page.setContent(readFileSync('scripts/server-setup.html', 'utf8'))
	await page.locator('#token').fill('test-token')
	await page.getByText('Gerar capas', { exact: true }).click()
	await page.getByText('Sugerir prompt de capa', { exact: true }).click()
	await page.getByRole('button', { name: 'Baixar modelos selecionados' }).click()
	await expect(page.getByText('Capa: Baixando/preparando')).toBeVisible()
	await expect(page.locator('#report progress')).toHaveCount(0)
	await page.getByRole('button', { name: 'Cancelar instalação' }).click()
	await expect(page.getByText('Instalação cancelada.')).toBeVisible({ timeout: 8000 })
	await expect(page.getByText('Capa: Concluído')).toBeVisible()
	await expect(page.getByText('Sugestão de prompt: Cancelado')).toBeVisible()
})
