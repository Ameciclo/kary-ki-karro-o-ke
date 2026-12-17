<script lang="ts">
	import { appSettings } from '../../routes/editor/state.svelte'
	import { saveServiceRegistry, loadServiceRegistry } from '$lib/kary/services/storage'
	import { testServer, type ServerTestResult } from '$lib/kary/services/client'
	import { onMount } from 'svelte'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	let {
		open = false,
		onclose,
		onadded,
	}: { open?: boolean; onclose: () => void; onadded?: (id: string) => void } = $props()

	const fieldClass =
		'w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-100 outline-none focus:border-zinc-500'

	let name = $state('Servidor local')
	let url = $state('http://localhost:8000')
	let token = $state('')
	let testing = $state(false)
	let result = $state<ServerTestResult | null>(null)
	let error = $state('')
	let dialog = $state<HTMLDialogElement>(null!)

	onMount(() => {
		if (open) dialog.showModal()
	})

	async function addAndTest() {
		error = ''
		result = null
		let parsed: URL
		try {
			parsed = new URL(url.trim())
			if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error()
		} catch {
			error = t(
				'Informe uma URL http:// ou https:// válida.',
				'Enter a valid http:// or https:// URL.',
			)
			return
		}
		testing = true
		const id = crypto.randomUUID()
		const server = {
			id,
			name: name.trim() || parsed.host,
			url: url.trim(),
			...(token.trim() ? { token: token.trim() } : {}),
		}
		try {
			result = await testServer(server)
			if (result.ok) {
				const registry = loadServiceRegistry()
				registry.servers.push(server)
				if (!registry.defaultServerId) registry.defaultServerId = id
				if (!registry.serviceDefaults.download) registry.serviceDefaults.download = id
				saveServiceRegistry(registry)
				onadded?.(id)
			}
		} catch {
			error = t(
				'Não foi possível salvar o cadastro neste navegador.',
				'Could not save the server in this browser.',
			)
			result = null
		} finally {
			testing = false
		}
	}
</script>

{#if open}
	<dialog
		bind:this={dialog}
		{onclose}
		class="m-auto max-h-[90vh] w-full max-w-md rounded border border-zinc-700 bg-zinc-900 text-zinc-100 backdrop:bg-black/60"
	>
		<div
			class="w-full max-w-md space-y-3 rounded border border-zinc-700 bg-zinc-900 p-4 text-sm text-zinc-100"
			role="dialog"
			aria-modal="true"
			aria-label={t('Adicionar servidor', 'Add server')}
		>
			<div class="flex items-center justify-between">
				<h3 class="font-semibold">
					{t('Adicionar servidor de processamento', 'Add processing server')}
				</h3>
				<button class="cursor-pointer text-zinc-400 hover:text-white" onclick={() => dialog.close()}
					>{t('Fechar', 'Close')}</button
				>
			</div>
			<p class="text-xs text-zinc-400">
				{t(
					'Serve para baixar músicas, separar voz, transcrever e gerar capas. Sem instruções? Veja a página “Como instalar o servidor”.',
					'Used to download songs, separate vocals, transcribe and generate covers. Need instructions? See the “How to install the server” page.',
				)}
			</p>
			<a
				class="text-xs text-sky-300 underline"
				href="/install"
				target="_blank"
				rel="noopener noreferrer"
			>
				{t(
					'Como instalar o servidor? (abre outra aba)',
					'How to install the server? (opens a new tab)',
				)}
			</a>
			<label class="block space-y-1 text-xs text-zinc-400">
				{t('Nome', 'Name')}
				<input class={fieldClass} bind:value={name} />
			</label>
			<label class="block space-y-1 text-xs text-zinc-400">
				URL
				<input class={fieldClass} bind:value={url} type="url" placeholder="http://localhost:8000" />
			</label>
			<label class="block space-y-1 text-xs text-zinc-400">
				{t('Token (o instalador mostra no final)', 'Token (the installer prints it at the end)')}
				<input class={fieldClass} bind:value={token} type="password" autocomplete="off" />
			</label>
			{#if error}<p role="alert" class="text-xs text-red-300">{error}</p>{/if}
			{#if result}
				{#if result.ok}
					<p class="text-xs text-emerald-300">
						{t(
							`Servidor respondendo (${result.latencyMs}ms). Cadastrado!`,
							`Server responding (${result.latencyMs}ms). Registered!`,
						)}
					</p>
				{:else}
					<p role="alert" class="text-xs text-red-300" title={result.error}>
						{t(
							'Não foi possível conectar; confira o token e se o servidor está ligado: ',
							'Could not connect; check the token and whether the server is running: ',
						)}{result.error?.slice(0, 120)}
					</p>
				{/if}
			{/if}
			<div class="flex justify-end gap-2">
				{#if result?.ok}
					<button
						class="cursor-pointer rounded bg-zinc-100 px-3 py-2 font-medium text-zinc-900 hover:bg-white"
						onclick={() => dialog.close()}>{t('Concluir', 'Done')}</button
					>
				{:else}
					<button
						class="cursor-pointer rounded bg-zinc-100 px-3 py-2 font-medium text-zinc-900 hover:bg-white disabled:opacity-50"
						disabled={testing}
						onclick={addAndTest}
					>
						{testing ? t('Testando…', 'Testing…') : t('Adicionar e testar', 'Add and test')}
					</button>
				{/if}
			</div>
		</div>
	</dialog>
{/if}
