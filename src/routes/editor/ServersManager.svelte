<script lang="ts">
	import { onDestroy } from 'svelte'
	import { appSettings } from './state.svelte'
	import {
		cancelJob,
		createJob,
		fetchCapabilities,
		fetchJobFile,
		listJobs,
		pollJob,
		testServer,
		type ServerTestResult,
	} from '$lib/kary/services/client'
	import {
		loadServiceRegistry,
		saveServiceRegistry,
		type ServiceRegistry,
	} from '$lib/kary/services/storage'
	import type { JobInfo } from '$lib/kary/services/types'
	import { serverPageUrl } from '$lib/kary/plugins/external-url'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	let registry = $state<ServiceRegistry>(loadServiceRegistry())
	let tests = $state<Record<string, ServerTestResult>>({})
	let newName = $state('')
	let newUrl = $state('')
	let newToken = $state('')
	let busy = $state(false)
	let showJobs = $state(false)
	let jobs = $state<JobInfo[]>([])
	let jobTimer: ReturnType<typeof setInterval> | null = null

	function persist(): void {
		saveServiceRegistry($state.snapshot(registry))
	}

	function addServer(): void {
		const url = newUrl.trim()
		if (!url) return
		registry.servers.push({
			id: crypto.randomUUID(),
			name: newName.trim() || url.replace(/^https?:\/\//, ''),
			url,
			...(newToken.trim() ? { token: newToken.trim() } : {}),
		})
		if (!registry.defaultServerId) registry.defaultServerId = registry.servers.at(-1)!.id
		newName = ''
		newUrl = ''
		newToken = ''
		persist()
	}

	function removeServer(id: string): void {
		registry.servers = registry.servers.filter((s) => s.id !== id)
		if (registry.defaultServerId === id) registry.defaultServerId = registry.servers[0]?.id ?? null
		delete tests[id]
		persist()
	}

	function setDefault(id: string): void {
		registry.defaultServerId = id
		persist()
	}

	async function handleTest(id: string): Promise<void> {
		const server = registry.servers.find((s) => s.id === id)
		if (!server || busy) return
		busy = true
		tests[id] = await testServer(server)
		busy = false
	}

	// Pre-download of every model with a visible progress bar per server.
	let installState = $state<
		Record<string, { progress: number | null; note: string; done: string }>
	>({})

	async function handleInstallModels(id: string): Promise<void> {
		const server = registry.servers.find((s) => s.id === id)
		if (!server || installState[id]) return
		try {
			const capabilities = await fetchCapabilities(server, { timeoutMs: 8000 })
			if (!capabilities.services.some((service) => service.id === 'install-models')) {
				installState[id] = {
					progress: null,
					note: '',
					done: t(
						'Esta instalação é antiga — rode bash scripts/install-ki-karro-oke-server.sh para regenerá-la.',
						'This install is outdated — run bash scripts/install-ki-karro-oke-server.sh to regenerate it.',
					),
				}
				return
			}
		} catch {
			installState[id] = {
				progress: null,
				note: '',
				done: t('Não foi possível falar com o servidor.', 'Could not reach the server.'),
			}
			return
		}
		if (
			!window.confirm(
				t(
					'Baixar agora todos os modelos (~7–8 GB no total)? Eles ficam guardados no servidor e não baixam de novo.',
					'Download every model now (~7–8 GB total)? They are stored on the server and are not downloaded again.',
				),
			)
		) {
			return
		}
		installState[id] = { progress: 0, note: t('Enviando tarefa…', 'Submitting job…'), done: '' }
		try {
			const created = await createJob(server, { service: 'install-models', params: {} })
			const job = await pollJob(server, created.jobId, {
				onUpdate: (current) => {
					installState[id] = {
						progress: current.progress ?? 0,
						note: `${current.state}${current.note ? ` · ${current.note}` : ''}`,
						done: '',
					}
				},
			})
			installState[id] = {
				progress: null,
				note: '',
				done:
					job.state === 'done'
						? t(
								'Modelos instalados. O relatório detalhado está em “tarefas e resultados”.',
								'Models installed. The detailed report is under “jobs and results”.',
							)
						: t(
								`Instalação falhou: ${job.error ?? job.state}`,
								`Install failed: ${job.error ?? job.state}`,
							),
			}
		} catch (error) {
			installState[id] = {
				progress: null,
				note: '',
				done: error instanceof Error ? error.message : String(error),
			}
		}
	}

	const defaultServer = $derived(
		registry.servers.find((s) => s.id === registry.defaultServerId) ?? registry.servers[0] ?? null,
	)

	async function refreshJobs(): Promise<void> {
		if (!defaultServer) {
			jobs = []
			return
		}
		try {
			jobs = await listJobs(defaultServer)
		} catch {
			jobs = []
		}
	}

	$effect(() => {
		if (!showJobs) return
		void defaultServer
		refreshJobs()
		jobTimer = setInterval(refreshJobs, 2500)
		return () => {
			if (jobTimer != null) clearInterval(jobTimer)
			jobTimer = null
		}
	})

	async function handleCancel(jobId: string): Promise<void> {
		if (!defaultServer) return
		try {
			await cancelJob(defaultServer, jobId)
		} catch {
			/* refresh shows the real state */
		}
		await refreshJobs()
	}

	async function handleDownload(job: JobInfo, name: string): Promise<void> {
		if (!defaultServer) return
		try {
			const blob = await fetchJobFile(defaultServer, job.id, name)
			const url = URL.createObjectURL(blob)
			const anchor = document.createElement('a')
			anchor.href = url
			anchor.download = name
			anchor.click()
			URL.revokeObjectURL(url)
		} catch {
			/* server gone */
		}
	}

	onDestroy(() => {
		if (jobTimer != null) clearInterval(jobTimer)
	})

	function stateLabel(state: JobInfo['state']): string {
		const map: Record<JobInfo['state'], string> = {
			queued: 'na fila',
			running: 'executando',
			done: 'concluído',
			error: 'erro',
			cancelled: 'cancelado',
		}
		return map[state]
	}
</script>

<div class="rounded border border-zinc-800 bg-zinc-900/60 p-3 text-xs">
	<h4 class="mb-2 font-medium text-zinc-200">
		{t('Servidores de processamento', 'Processing servers')}
	</h4>

	{#if registry.servers.length === 0}
		<details class="mb-2 rounded border border-zinc-700 bg-zinc-800/40 px-3 py-2" open>
			<summary class="cursor-pointer font-medium text-zinc-200">
				{t('Como instalar o servidor local?', 'How to install the local server?')}
			</summary>
			<div class="mt-2 space-y-1.5 text-zinc-400">
				<p>
					{t(
						'Requisitos: Docker + ~10 GB livres. Na pasta do projeto, rode o instalador — ele gera e sobe tudo:',
						'Requirements: Docker + ~10 GB free. In the project folder, run the installer — it generates and starts everything:',
					)}
				</p>
				<code class="block rounded bg-zinc-950 px-2 py-1 text-[11px] text-sky-200">
					bash scripts/install-ki-karro-oke-server.sh
				</code>
				<p>
					{t(
						'Ele imprime um token. Depois cadastre aqui: URL http://localhost:8000 e o token. Guia completo em docs/INSTALACAO.md.',
						'It prints a token. Then register it here: URL http://localhost:8000 and the token. Full guide at docs/INSTALACAO.md.',
					)}
				</p>
				<p class="text-zinc-500">
					{t(
						'Esqueceu o token? Ele fica salvo na instalação: cat ki-karro-oke-server/.env (linha KIKARRO_TOKEN=).',
						'Forgot the token? It is stored in the install: cat ki-karro-oke-server/.env (line KIKARRO_TOKEN=).',
					)}
				</p>
				<p class="text-zinc-500">
					{t(
						'GPU NVIDIA: acrescente --gpu (exige NVIDIA Container Toolkit).',
						'NVIDIA GPU: add --gpu (requires NVIDIA Container Toolkit).',
					)}
				</p>
			</div>
		</details>
		<p class="mb-2 text-zinc-500">
			{t(
				'Nenhum ainda. Ex.: http://localhost:8000 (instalador em scripts/install-ki-karro-oke-server.sh).',
				'None yet. E.g. http://localhost:8000 (installer at scripts/install-ki-karro-oke-server.sh).',
			)}
		</p>
	{:else}
		<div class="space-y-1.5">
			{#each registry.servers as server (server.id)}
				{@const test = tests[server.id]}
				<div
					class="flex flex-wrap items-center gap-2 rounded border border-zinc-800 bg-zinc-800/40 px-2.5 py-1.5"
				>
					<button
						class="size-2.5 shrink-0 cursor-pointer rounded-full
							{registry.defaultServerId === server.id
							? 'bg-emerald-400 ring-2 ring-emerald-600 ring-inset'
							: 'bg-zinc-600 hover:bg-zinc-400'}"
						title={t('Definir como padrão', 'Set as default')}
						onclick={() => setDefault(server.id)}
					></button>
					<span class="min-w-0 flex-1 truncate text-zinc-100">{server.name}</span>
					{#if test}
						{#if test.ok}
							<span class="rounded-full bg-emerald-950 px-1.5 py-0.5 text-[10px] text-emerald-300"
								>{test.latencyMs}ms</span
							>
						{:else}
							<span
								class="rounded-full bg-red-950 px-1.5 py-0.5 text-[10px] text-red-300"
								title={test.error}>{t('indisponível', 'unavailable')}</span
							>
						{/if}
					{/if}
					<button
						class="cursor-pointer rounded px-1.5 py-0.5 text-[11px] text-zinc-300 hover:bg-zinc-700 disabled:opacity-40"
						disabled={busy || !!installState[server.id]}
						onclick={() => handleTest(server.id)}
					>
						{t('Testar', 'Test')}
					</button>
					{#if serverPageUrl(server.url)}
						<a
							class="rounded px-1.5 py-0.5 text-[11px] text-sky-300 hover:bg-zinc-700"
							href={serverPageUrl(server.url) ?? undefined}
							target="_blank"
							rel="noopener noreferrer"
							title={t(
								'Abre o endereço cadastrado; nem todo servidor possui uma página.',
								'Opens the registered address; not every server has a web page.',
							)}>{t('Abrir servidor', 'Open server')} ↗</a
						>
					{/if}
					<button
						class="cursor-pointer rounded px-1.5 py-0.5 text-[11px] text-sky-300 hover:bg-zinc-700 disabled:opacity-40"
						disabled={installState[server.id]?.progress != null}
						title={t(
							'Baixa todos os modelos com antecedência, com barra de progresso',
							'Pre-downloads every model, with a progress bar',
						)}
						onclick={() => handleInstallModels(server.id)}
					>
						{installState[server.id]?.progress != null
							? t('Instalando…', 'Installing…')
							: t('Instalar modelos', 'Install models')}
					</button>
					<button
						class="cursor-pointer rounded px-1.5 py-0.5 text-[11px] text-red-300 hover:bg-red-950/40"
						onclick={() => removeServer(server.id)}
					>
						{t('Remover', 'Remove')}
					</button>
					{#if installState[server.id]}
						{@const install = installState[server.id]}
						<div class="w-full space-y-1">
							{#if install.progress != null}
								<div
									class="h-1.5 w-full overflow-hidden rounded-full border border-zinc-700 bg-zinc-900"
									role="progressbar"
									aria-valuemin="0"
									aria-valuemax="100"
									aria-valuenow={Math.round(install.progress * 100)}
								>
									<div
										class="h-full rounded-full bg-sky-600 transition-[width] duration-300"
										style="width: {Math.round(install.progress * 100)}%"
									></div>
								</div>
							{/if}
							{#if install.note}
								<p role="status" class="text-[10px] text-zinc-400">{install.note}</p>
							{/if}
							{#if install.done}
								<p
									class="text-[10px] {install.done.startsWith('Instalação falhou') ||
									install.done.startsWith('Não foi') ||
									install.done.startsWith('Esta instalação')
										? 'text-red-300'
										: 'text-emerald-300'}"
								>
									{install.done}
								</p>
							{/if}
						</div>
					{/if}
				</div>
			{/each}
		</div>
	{/if}

	<div class="mt-2 grid gap-1.5 border-t border-zinc-800 pt-2 sm:grid-cols-[1fr_1.3fr_1fr_auto]">
		<input
			class="rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-100 outline-none focus:border-zinc-500"
			placeholder={t('Nome', 'Name')}
			bind:value={newName}
		/>
		<input
			class="rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-100 outline-none focus:border-zinc-500"
			placeholder="http://localhost:8000"
			bind:value={newUrl}
		/>
		<input
			class="rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-100 outline-none focus:border-zinc-500"
			placeholder={t('Token (opcional)', 'Token (optional)')}
			bind:value={newToken}
		/>
		<button
			class="cursor-pointer rounded bg-zinc-100 px-2 py-1 font-medium text-zinc-900 hover:bg-white disabled:opacity-40"
			disabled={!newUrl.trim()}
			onclick={addServer}
		>
			{t('Adicionar', 'Add')}
		</button>
	</div>

	{#if registry.servers.length > 0}
		<button
			class="mt-2 cursor-pointer text-[11px] text-zinc-400 hover:text-zinc-200"
			onclick={() => (showJobs = !showJobs)}
		>
			{showJobs
				? t('▾ ocultar tarefas', '▾ hide jobs')
				: t('▸ tarefas e resultados', '▸ jobs and results')}
		</button>

		{#if showJobs}
			<div class="mt-2 space-y-1.5">
				{#if jobs.length === 0}
					<p class="text-zinc-500">{t('Nenhuma tarefa ainda.', 'No jobs yet.')}</p>
				{:else}
					{#each jobs as job (job.id)}
						<div class="rounded border border-zinc-800 bg-zinc-800/40 px-2.5 py-1.5">
							<div class="flex flex-wrap items-center justify-between gap-2">
								<span class="text-zinc-200">
									{job.service}{job.model ? ` · ${job.model}` : ''}
									<span class="text-zinc-500">#{job.id.slice(0, 8)}</span>
								</span>
								<span class="flex items-center gap-2">
									<span class="text-[10px] text-zinc-400">{stateLabel(job.state)}</span>
									{#if job.state === 'queued' || job.state === 'running'}
										<button
											class="cursor-pointer rounded px-1.5 py-0.5 text-[11px] text-red-300 hover:bg-red-950/40"
											onclick={() => handleCancel(job.id)}
										>
											{t('Cancelar', 'Cancel')}
										</button>
									{/if}
									{#if job.state === 'done' && job.files}
										{#each job.files as file (file.name)}
											<button
												class="cursor-pointer rounded bg-zinc-700 px-2 py-0.5 text-[11px] text-zinc-100 hover:bg-zinc-600"
												onclick={() => handleDownload(job, file.name)}
											>
												↓ {file.name}
											</button>
										{/each}
									{/if}
								</span>
							</div>
							{#if job.state === 'running' && job.progress != null}
								<div class="mt-1 h-1 overflow-hidden rounded bg-zinc-700">
									<div
										class="h-full bg-sky-400"
										style="width: {Math.round(job.progress * 100)}%"
									></div>
								</div>
							{:else if job.state === 'error' && job.error}
								<div class="mt-0.5 text-[10px] text-red-300">{job.error}</div>
							{/if}
						</div>
					{/each}
				{/if}
			</div>
		{/if}
	{/if}
</div>
