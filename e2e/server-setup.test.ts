import { expect, test } from '@playwright/test'

test('cadastro testa antes de salvar e seleciona o servidor novo', async ({ page }) => {
	let authorized = false
	await page.route('http://localhost:8000/capabilities', async (route) => {
		await route.fulfill({
			status: authorized ? 200 : 401,
			headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
			json: authorized ? { services: [] } : { detail: 'Token inválido' },
		})
	})
	await page.goto('/new/media')
	await page.getByText('Buscar ou baixar música').click()
	const select = page.getByLabel('Servidor de download')
	await select.selectOption('__add__')
	const dialog = page.getByRole('dialog', { name: 'Servidores' })
	await dialog.getByLabel('Token (o instalador mostra no final)').fill('teste')
	await dialog.getByRole('button', { name: 'Adicionar e testar' }).click()
	await expect(dialog.getByRole('alert')).toContainText('Não foi possível conectar')
	expect(await page.evaluate(() => localStorage.getItem('ki-karro-oke:servers'))).toBeNull()
	authorized = true
	await dialog.getByRole('button', { name: 'Adicionar e testar' }).click()
	await expect(dialog.getByText(/Cadastrado!/)).toBeVisible()
	await dialog.getByRole('button', { name: 'Concluir' }).click()
	await expect(dialog).toHaveCount(0)
	await expect(select.locator('option:checked')).toHaveText('Servidor local')
	const registry = await page.evaluate(() =>
		JSON.parse(localStorage.getItem('ki-karro-oke:servers')!),
	)
	expect(registry.servers).toHaveLength(1)
	await page.getByRole('button', { name: 'Editar servidores' }).click()
	await dialog.getByRole('button', { name: 'Editar', exact: true }).click()
	await dialog.getByLabel('Nome').fill('Servidor atualizado')
	await dialog.getByRole('button', { name: 'Salvar alterações' }).click()
	await expect(select.locator('option:checked')).toHaveText('Servidor atualizado')
	page.once('dialog', (confirmation) => confirmation.accept())
	await dialog.getByRole('button', { name: 'Remover' }).click()
	await expect(dialog.getByText('Nenhum servidor cadastrado.')).toBeVisible()
	await expect(select.locator('option:checked')).toHaveText('Nenhum servidor')
	const updated = await page.evaluate(() =>
		JSON.parse(localStorage.getItem('ki-karro-oke:servers')!),
	)
	expect(updated.servers).toHaveLength(0)
	expect(updated.serviceDefaults.download).toBeUndefined()
})

test('guia de instalação apresenta passos e cadastro', async ({ page }) => {
	await page.goto('/install')
	await expect(page.getByRole('heading', { name: 'Como instalar o servidor local' })).toBeVisible()
	await page.getByRole('button', { name: 'Adicionar servidor' }).click()
	await expect(page.getByRole('dialog', { name: 'Servidores' })).toBeVisible()
	await page.keyboard.press('Escape')
	await expect(page.getByRole('dialog')).toHaveCount(0)
})
