import { expect, test } from '@playwright/test'

test('gerenciador abre endereço cadastrado sem enviar token na URL', async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem(
			'ki-karro-oke:servers',
			JSON.stringify({
				servers: [
					{
						id: 'srv',
						name: 'Servidor de teste',
						url: 'http://localhost:8000/base?token=segredo#fragmento',
						token: 'segredo',
					},
				],
				defaultServerId: 'srv',
				serviceDefaults: {},
			}),
		)
	})
	await page.goto('/new/media')
	await page.getByLabel('Título da música', { exact: true }).fill('Exemplo')
	await page.getByLabel('Artista', { exact: true }).fill('Artista')
	await page.getByRole('button', { name: 'Criar e abrir editor' }).click()
	await page.waitForURL('**/editor')
	await page.getByText('Plugins', { exact: true }).first().click()
	await page.getByRole('button', { name: /servidores/ }).first().click()
	const link = page.getByRole('link', { name: /Abrir servidor/ })
	await expect(link).toHaveAttribute('href', 'http://localhost:8000/base')
	await expect(link).toHaveAttribute('target', '_blank')
})
