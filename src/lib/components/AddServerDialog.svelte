<script lang="ts">
	import { appSettings } from '../../routes/editor/state.svelte'
	import { saveServiceRegistry, loadServiceRegistry } from '$lib/kary/services/storage'
	import { testServer, type ServerTestResult } from '$lib/kary/services/client'
	import { onMount } from 'svelte'
	import type { ServiceServer } from '$lib/kary/services/types'
	import { serverPageUrl } from '$lib/kary/plugins/external-url'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	let {
		open = false,
		onclose,
		onadded,
		onchanged,
		initialTab = 'add',
	}: {
		open?: boolean
		onclose: () => void
		onadded?: (id: string) => void
		onchanged?: () => void
		initialTab?: 'add' | 'edit'
	} = $props()

	const fieldClass =
		'w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-100 outline-none focus:border-zinc-500'

	let name = $state('Servidor local')
	let url = $state('http://localhost:8000')
	let token = $state('')
	let testing = $state(false)
	let result = $state<ServerTestResult | null>(null)
	let error = $state('')
	let dialog = $state<HTMLDialogElement>(null!)
	let tab = $state<'add' | 'edit'>('add')
	let registry = $state(loadServiceRegistry())
	let editing = $state<ServiceServer | null>(null)
	let editError = $state('')

	onMount(() => {
		tab = initialTab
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
				const current = loadServiceRegistry()
				current.servers.push(server)
				if (!current.defaultServerId) current.defaultServerId = id
				if (!current.serviceDefaults.download) current.serviceDefaults.download = id
				saveServiceRegistry(current)
				registry = loadServiceRegistry()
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

	function saveEdit() {
		if (!editing) return
		try {
			const parsed = new URL(editing.url.trim())
			if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error()
			const current = loadServiceRegistry()
			const index = current.servers.findIndex((server) => server.id === editing?.id)
			if (index < 0) throw new Error()
			current.servers[index] = {
				id: editing.id,
				name: editing.name.trim() || parsed.host,
				url: editing.url.trim(),
				...(editing.token?.trim() ? { token: editing.token.trim() } : {}),
			}
			saveServiceRegistry(current)
			registry = loadServiceRegistry()
			editing = null
			editError = ''
			onchanged?.()
		} catch {
			editError = t(
				'Confira a URL e tente salvar novamente.',
				'Check the URL and try saving again.',
			)
		}
	}

	function removeServer(server: ServiceServer) {
		if (
			!window.confirm(t(`Remover o servidor "${server.name}"?`, `Remove server "${server.name}"?`))
		)
			return
		try {
			const current = loadServiceRegistry()
			current.servers = current.servers.filter((entry) => entry.id !== server.id)
			if (current.defaultServerId === server.id)
				current.defaultServerId = current.servers[0]?.id ?? null
			for (const [service, id] of Object.entries(current.serviceDefaults)) {
				if (id === server.id) delete current.serviceDefaults[service]
			}
			saveServiceRegistry(current)
			registry = loadServiceRegistry()
			editing = null
			editError = ''
			onchanged?.()
		} catch {
			editError = t('Não foi possível remover o servidor.', 'Could not remove the server.')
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
			aria-label={t('Servidores', 'Servers')}
		>
			<div class="flex items-center justify-between">
				<h3 class="font-semibold">
					{t('Servidores de processamento', 'Processing servers')}
				</h3>
				<button class="cursor-pointer text-zinc-400 hover:text-white" onclick={() => dialog.close()}
					>{t('Fechar', 'Close')}</button
				>
			</div>
			<div class="flex gap-2 border-b border-zinc-700 pb-2">
				<button
					type="button"
					class:font-bold={tab === 'add'}
					class="rounded px-2 py-1 text-sky-300 hover:bg-zinc-800"
					aria-pressed={tab === 'add'}
					onclick={() => (tab = 'add')}>{t('Adicionar servidor', 'Add server')}</button
				>
				<button
					type="button"
					class:font-bold={tab === 'edit'}
					class="rounded px-2 py-1 text-sky-300 hover:bg-zinc-800"
					aria-pressed={tab === 'edit'}
					onclick={() => {
						registry = loadServiceRegistry()
						tab = 'edit'
					}}>{t('Editar servidores', 'Edit servers')}</button
				>
			</div>
			{#if tab === 'add'}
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
					<input
						class={fieldClass}
						bind:value={url}
						type="url"
						placeholder="http://localhost:8000"
					/>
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
			{:else}
				{#if registry.servers.length === 0}
					<p class="text-zinc-400">{t('Nenhum servidor cadastrado.', 'No servers registered.')}</p>
				{/if}
				{#each registry.servers as server (server.id)}
					<div class="rounded border border-zinc-700 p-3">
						{#if editing?.id === server.id}
							<div class="space-y-2">
								<label class="block space-y-1 text-xs text-zinc-400"
									>{t('Nome', 'Name')}<input class={fieldClass} bind:value={editing.name} /></label
								>
								<label class="block space-y-1 text-xs text-zinc-400"
									>URL<input type="url" class={fieldClass} bind:value={editing.url} /></label
								>
								<label class="block space-y-1 text-xs text-zinc-400"
									>Token<input
										type="password"
										autocomplete="off"
										class={fieldClass}
										bind:value={editing.token}
									/></label
								>
								<div class="flex gap-3">
									<button class="text-sky-300 hover:underline" onclick={saveEdit}
										>{t('Salvar alterações', 'Save changes')}</button
									>
									<button
										class="text-zinc-400 hover:underline"
										onclick={() => {
											editing = null
											editError = ''
										}}>{t('Cancelar', 'Cancel')}</button
									>
								</div>
							</div>
						{:else}
							<p class="font-medium">{server.name}</p>
							<p class="text-xs break-all text-zinc-400">{server.url}</p>
							<div class="mt-2 flex gap-3">
								{#if serverPageUrl(server.url)}
									<a
										href={serverPageUrl(server.url) ?? undefined}
										target="_blank"
										rel="noopener noreferrer"
										class="text-sky-300 hover:underline"
										title={t(
											'Nem todo servidor possui uma página.',
											'Not every server has a web page.',
										)}>{t('Abrir servidor', 'Open server')} ↗</a
									>
								{/if}
								<button
									class="text-sky-300 hover:underline"
									onclick={() => {
										editing = { ...server }
										editError = ''
									}}>{t('Editar', 'Edit')}</button
								>
								<button class="text-red-300 hover:underline" onclick={() => removeServer(server)}
									>{t('Remover', 'Remove')}</button
								>
							</div>
						{/if}
					</div>
				{/each}
				{#if editError}<p role="alert" class="text-red-300">{editError}</p>{/if}
			{/if}
		</div>
	</dialog>
{/if}
