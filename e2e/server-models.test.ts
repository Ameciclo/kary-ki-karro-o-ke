import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

const setup = readFileSync('scripts/server-setup.html', 'utf8')

test('link rápido preenche token e remove fragmento sem enviar credenciais', async ({ page }) => {
	const token = 'teste &=% #á'
	await page.route('**/models', (route) => route.fulfill({ json: { models: [] } }))
	await page.goto(`/?home#token=${encodeURIComponent(token)}`)
	await page.setContent(setup)
	await expect(page.locator('#token')).toHaveValue(token)
	expect(new URL(page.url()).hash).toBe('')
	expect(new URL(page.url()).search).toBe('?home')
	expect(await page.evaluate(() => localStorage.getItem('server-token'))).toBeNull()
})

test('gerencia modelos individualmente, com fila, cancelamento e remoção', async ({ page }) => {
	const models = [
		{ id: 'cover', installed: false, filesPresent: false, state: null, jobId: null },
		{ id: 'align', installed: false, filesPresent: false, state: null, jobId: null },
		{ id: 'separate', installed: true, filesPresent: true, state: null, jobId: null },
	]
	await page.route('**/models', (route) => {
		expect(route.request().headers().authorization).toBe('Bearer test-token')
		return route.fulfill({ json: { models } })
	})
	await page.route('**/jobs', (route) => {
		const body = route.request().postData() ?? ''
		expect(body).not.toContain('test-token')
		const model = body.includes('"cover"') ? models[0] : models[1]
		Object.assign(model, { state: model.id === 'cover' ? 'running' : 'queued', jobId: model.id })
		return route.fulfill({ json: { jobId: model.id } })
	})
	await page.route('**/jobs/align', (route) => {
		Object.assign(models[1], { state: 'cancelled', jobId: null })
		Object.assign(models[0], { state: 'done', jobId: null, installed: true })
		return route.fulfill({ json: { ok: true } })
	})
	await page.route('**/models/separate', (route) => {
		expect(route.request().method()).toBe('DELETE')
		Object.assign(models[2], { installed: false, filesPresent: false })
		return route.fulfill({ json: { ok: true } })
	})
	await page.goto('/')
	await page.setContent(setup)
	await page.locator('#token').fill('test-token')
	await page.getByRole('button', { name: 'Conectar / atualizar' }).click()
	const cover = page.locator('section.module').filter({ hasText: 'Gerar capas' })
	const align = page.locator('section.module').filter({ hasText: 'Sincronizar letra' })
	const separate = page.locator('section.module').filter({ hasText: 'Separar voz' })
	await expect(separate.getByText('Instalado', { exact: true })).toBeVisible()
	await cover.getByRole('button', { name: 'Instalar' }).click()
	await expect(cover.getByText('Baixando/preparando')).toBeVisible()
	await expect(cover.locator('progress')).toHaveCount(0)
	await align.getByRole('button', { name: 'Instalar' }).click()
	await expect(align.getByText('Na fila')).toBeVisible()
	await expect(cover.getByRole('button', { name: 'Instalar' })).toHaveCount(0)
	await page.goto('/?home#token=test-token')
	await page.setContent(setup)
	await expect(align.getByText('Na fila')).toBeVisible()
	await expect(cover.getByText('Baixando/preparando')).toBeVisible()
	page.once('dialog', (dialog) => dialog.accept())
	await align.getByRole('button', { name: 'Cancelar' }).click()
	await expect(align.getByRole('button', { name: 'Instalar' })).toBeVisible()
	await expect(cover.getByText('Instalado', { exact: true })).toBeVisible()
	page.once('dialog', (dialog) => dialog.accept())
	await separate.getByRole('button', { name: 'Remover' }).click()
	await expect(separate.getByText('Não instalado', { exact: true })).toBeVisible()
	await page.locator('#language').selectOption('en')
	await expect(page.getByRole('heading', { name: 'Set up your server' })).toBeVisible()
})
