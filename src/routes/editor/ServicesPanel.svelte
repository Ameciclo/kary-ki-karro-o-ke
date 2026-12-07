<script lang="ts">
	import { onDestroy } from 'svelte'
	import { appSettings, editorState } from './state.svelte'
	import {
		cancelJob,
		fetchCapabilities,
		fetchJobFile,
		listJobs,
		testServer,
		type ServerTestResult,
	} from '$lib/kary/services/client'
	import {
		emptyRegistry,
		loadServiceRegistry,
		saveServiceRegistry,
		type ServiceRegistry,
	} from '$lib/kary/services/storage'
	import type { JobInfo, ServerCapabilities } from '$lib/kary/services/types'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	// -----------------------------------------------------------------------
	// Registry (persisted) + live connection state
	// -----------------------------------------------------------------------

	let registry = $state<ServiceRegistry>(loadServiceRegistry())
	let tests = $state<Record<string, ServerTestResult>>({})
	let capabilities = $state<Record<string, ServerCapabilities>>({})

	let newName = $state('')
	let newUrl = $state('')
	let newToken = $state('')
	let busy = $state(false)

	function persist(): void {
		saveServiceRegistry($state.snapshot(registry))
	}

	const defaultServer = $derived(
		registry.servers.find((s) => s.id === registry.defaultServerId) ?? registry.servers[0] ?? null,
	)

	function serverById(id: string) {
		return registry.servers.find((s) => s.id === id) ?? null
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
		registry.serviceDefaults = Object.fromEntries(
			Object.entries(registry.serviceDefaults).filter(([, sid]) => sid !== id),
		)
		delete tests[id]
		delete capabilities[id]
		persist()
	}

	function setDefault(id: string): void {
		registry.defaultServerId = id
		persist()
	}

	function setServiceDefault(serviceId: string, serverId: string): void {
		registry.serviceDefaults[serviceId] = serverId
		persist()
	}

	async function handleTest(id: string): Promise<void> {
		const server = serverById(id)
		if (!server || busy) return
		busy = true
		tests[id] = await testServer(server)
		if (tests[id].ok && tests[id].capabilities) capabilities[id] = tests[id].capabilities!
		busy = false
	}

	function serverLabel(serverId: string): string {
		return serverById(serverId)?.name ?? serverId
	}

	// -----------------------------------------------------------------------
	// Jobs of the default server (list + live refresh while the tab is open)
	// -----------------------------------------------------------------------

	let jobs = $state<JobInfo[]>([])
	let jobsError = $state('')
	let jobTimer: ReturnType<typeof setInterval> | null = null

	async function refreshJobs(): Promise<void> {
		const server = defaultServer
		if (!server) {
			jobs = []
			return
		}
		try {
			jobs = await listJobs(server)
			jobsError = ''
		} catch (error) {
			jobsError = error instanceof Error ? error.message : String(error)
		}
	}

	$effect(() => {
		if (editorState.activeTab !== 'services') return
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
			/* refresh will show the real state */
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
		} catch (error) {
			jobsError = error instanceof Error ? error.message : String(error)
		}
	}

	onDestroy(() => {
		if (jobTimer != null) clearInterval(jobTimer)
	})

	// -----------------------------------------------------------------------
	// Copyable install instructions
	// -----------------------------------------------------------------------

	let copied = $state(false)

	const installCommands = `# 1) Tenha o Docker instalado (docs.docker.com)
# 2) Baixe e inicie o servidor de processamento:
git clone https://github.com/ameciclo/ki-karro-oke-server
cd ki-karro-oke-server
docker compose up -d          # CPU
# com GPU NVIDIA:
docker compose --profile gpu up -d
# 3) Cadastre aqui: http://localhost:8000 (docs em /docs)`

	async function copyCommands(): Promise<void> {
		try {
			await navigator.clipboard.writeText(installCommands)
			copied = true
			setTimeout(() => (copied = false), 2500)
		} catch {
			/* clipboard blocked — the text is selectable anyway */
		}
	}

	function formatBytes(bytes?: number): string {
		if (bytes == null) return ''
		const units = ['B', 'KB', 'MB', 'GB']
		let value = bytes
		let unit = 0
		while (value >= 1024 && unit < units.length - 1) {
			value /= 1024
			unit++
		}
		return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`
	}

	function stateLabel(state: JobInfo['state']): string {
		const map: Record<JobInfo['state'], { pt: string; en: string }> = {
			queued: { pt: 'na fila', en: 'queued' },
			running: { pt: 'executando', en: 'running' },
			done: { pt: 'concluído', en: 'done' },
			error: { pt: 'erro', en: 'error' },
			cancelled: { pt: 'cancelado', en: 'cancelled' },
		}
		const entry = map[state]
		return appSettings.language === 'pt' ? entry.pt : entry.en
	}
</script>

<div class="flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4">
	<header>
		<h2 class="text-base font-semibold text-zinc-100">{t('Serviços', 'Services')}</h2>
		<p class="mt-1 text-xs leading-relaxed text-zinc-500">
			{t(
				'Servidor opcional de processamento (separação vocal, transcrição, alinhamento). O editor funciona 100% sem ele — nada é enviado a não ser quando você executa um plugin.',
				'Optional processing server (vocal separation, transcription, alignment). The editor works fully without it — nothing is sent unless you run a plugin.',
			)}
		</p>
	</header>

	<!-- Registered servers -->
	<section class="rounded border border-zinc-800 bg-zinc-900/40 p-3">
		<h3 class="mb-2 text-sm font-medium text-zinc-200">
			{t('Servidores cadastrados', 'Registered servers')}
		</h3>

		{#if registry.servers.length === 0}
			<p class="text-xs text-zinc-500">
				{t('Nenhum servidor ainda. Cadastre abaixo.', 'No servers yet. Add one below.')}
			</p>
		{:else}
			<div class="space-y-2">
				{#each registry.servers as server (server.id)}
					{@const test = tests[server.id]}
					<div
						class="flex flex-wrap items-center gap-2 rounded border border-zinc-800 bg-zinc-800/40 px-3 py-2"
					>
						<button
							class="size-3 shrink-0 cursor-pointer rounded-full ring-2 ring-inset
								{registry.defaultServerId === server.id
								? 'bg-emerald-400 ring-emerald-600'
								: 'bg-zinc-600 ring-zinc-700 hover:bg-zinc-400'}"
							title={t('Definir como servidor padrão', 'Set as default server')}
							onclick={() => setDefault(server.id)}
						></button>
						<div class="min-w-0 flex-1">
							<div class="flex items-center gap-2">
								<span class="truncate text-sm text-zinc-100">{server.name}</span>
								{#if test}
									{#if test.ok}
										<span
											class="rounded-full bg-emerald-950 px-2 py-0.5 text-[10px] text-emerald-300 ring-1 ring-emerald-800"
											>{t('online', 'online')} · {test.latencyMs}ms</span
										>
									{:else}
										<span
											class="rounded-full bg-red-950 px-2 py-0.5 text-[10px] text-red-300 ring-1 ring-red-800"
											title={test.error}>{t('indisponível', 'unavailable')}</span
										>
									{/if}
								{/if}
							</div>
							<div class="truncate text-[11px] text-zinc-500">{server.url}</div>
						</div>
						<button
							class="cursor-pointer rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-200 transition-colors hover:bg-zinc-600 disabled:opacity-50"
							disabled={busy}
							onclick={() => handleTest(server.id)}
						>
							{t('Testar', 'Test')}
						</button>
						<button
							class="cursor-pointer rounded px-2 py-1 text-xs text-red-300 transition-colors hover:bg-red-950/40"
							title={t('Remover servidor', 'Remove server')}
							onclick={() => removeServer(server.id)}
						>
							{t('Remover', 'Remove')}
						</button>
					</div>
				{/each}
			</div>
		{/if}

		<!-- Add server -->
		<div class="mt-3 grid gap-2 border-t border-zinc-800 pt-3 sm:grid-cols-[1fr_1.4fr_1fr_auto]">
			<input
				class="rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
				placeholder={t('Nome (ex.: Local)', 'Name (e.g. Local)')}
				bind:value={newName}
			/>
			<input
				class="rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
				placeholder="http://localhost:8000"
				bind:value={newUrl}
			/>
			<input
				class="rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
				placeholder={t('Token (opcional)', 'Token (optional)')}
				bind:value={newToken}
			/>
			<button
				class="cursor-pointer rounded bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-900 transition-colors hover:bg-white disabled:opacity-40"
				disabled={!newUrl.trim()}
				onclick={addServer}
			>
				{t('Adicionar', 'Add')}
			</button>
		</div>
	</section>

	<!-- Capabilities of the default server -->
	{#if defaultServer && capabilities[defaultServer.id]}
		{@const caps = capabilities[defaultServer.id]}
		<section class="rounded border border-zinc-800 bg-zinc-900/40 p-3">
			<h3 class="mb-1 text-sm font-medium text-zinc-200">
				{t('Serviços disponíveis em', 'Services available on')} “{defaultServer.name}”
			</h3>
			<p class="mb-3 text-[11px] text-zinc-500">
				{caps.name} v{caps.version} · {caps.hardware.device}{caps.hardware.gpuName
					? ` (${caps.hardware.gpuName})`
					: ''}
			</p>

			<div class="space-y-2">
				{#each caps.services as service (service.id)}
					<div class="rounded border border-zinc-800 bg-zinc-800/40 p-2">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<div>
								<div class="text-xs font-medium text-zinc-100">{service.label}</div>
								{#if service.description}
									<div class="text-[11px] text-zinc-500">{service.description}</div>
								{/if}
							</div>
							<label class="flex items-center gap-1 text-[11px] text-zinc-400">
								{t('usar servidor', 'use server')}
								<select
									class="rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-[11px] text-zinc-100 outline-none"
									value={registry.serviceDefaults[service.id] ?? defaultServer.id}
									onchange={(e) => setServiceDefault(service.id, e.currentTarget.value)}
								>
									{#each registry.servers as s (s.id)}
										<option value={s.id}>{s.name}</option>
									{/each}
								</select>
							</label>
						</div>
						{#if service.models.length > 0}
							<div class="mt-2 space-y-1">
								{#each service.models as model (model.id)}
									<div class="flex items-center gap-2 text-[11px]">
										<span
											class="size-1.5 rounded-full {model.installed
												? 'bg-emerald-400'
												: 'bg-zinc-600'}"
											title={model.installed
												? t('já instalado', 'installed')
												: t('requer download', 'needs download')}
										></span>
										<span class="text-zinc-200">{model.label}</span>
										{#if model.downloadBytes}
											<span class="text-zinc-500"
												>{t('download', 'download')} {formatBytes(model.downloadBytes)}</span
											>
										{/if}
										{#if model.estimatedRamGb}
											<span class="text-zinc-500">≈ {model.estimatedRamGb}GB RAM</span>
										{/if}
									</div>
								{/each}
							</div>
						{/if}
					</div>
				{/each}
			</div>
		</section>
	{/if}

	<!-- Jobs -->
	{#if defaultServer}
		<section class="rounded border border-zinc-800 bg-zinc-900/40 p-3">
			<div class="mb-2 flex items-center justify-between">
				<h3 class="text-sm font-medium text-zinc-200">
					{t('Tarefas em', 'Jobs on')} “{defaultServer.name}”
				</h3>
				<button
					class="cursor-pointer rounded px-2 py-0.5 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
					onclick={refreshJobs}
				>
					{t('Atualizar', 'Refresh')}
				</button>
			</div>

			{#if jobsError}
				<p class="text-xs text-red-300">{jobsError}</p>
			{:else if jobs.length === 0}
				<p class="text-xs text-zinc-500">
					{t(
						'Nenhuma tarefa ainda. Elas aparecem aqui ao executar plugins de IA.',
						'No jobs yet. They show up here when you run AI plugins.',
					)}
				</p>
			{:else}
				<div class="space-y-2">
					{#each jobs as job (job.id)}
						<div class="rounded border border-zinc-800 bg-zinc-800/40 px-3 py-2">
							<div class="flex flex-wrap items-center justify-between gap-2 text-xs">
								<span class="text-zinc-200">
									{job.service}{job.model ? ` · ${job.model}` : ''}
									<span class="text-zinc-500">#{job.id.slice(0, 8)}</span>
								</span>
								<span class="flex items-center gap-2">
									<span
										class="rounded-full px-2 py-0.5 text-[10px]
										{job.state === 'done'
											? 'bg-emerald-950 text-emerald-300 ring-1 ring-emerald-800'
											: job.state === 'error'
												? 'bg-red-950 text-red-300 ring-1 ring-red-800'
												: job.state === 'running'
													? 'bg-sky-950 text-sky-300 ring-1 ring-sky-800'
													: 'bg-zinc-900 text-zinc-400 ring-1 ring-zinc-700'}"
									>
										{stateLabel(job.state)}
									</span>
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
												title={file.sizeBytes ? formatBytes(file.sizeBytes) : ''}
												onclick={() => handleDownload(job, file.name)}
											>
												↓ {file.name}
											</button>
										{/each}
									{/if}
								</span>
							</div>

							{#if job.state === 'running' && job.progress != null}
								<div class="mt-1.5 h-1.5 overflow-hidden rounded bg-zinc-700">
									<div
										class="h-full bg-sky-400 transition-all"
										style="width: {Math.round(job.progress * 100)}%"
									></div>
								</div>
								{#if job.etaSeconds}
									<div class="mt-0.5 text-[10px] text-zinc-500">≈ {Math.ceil(job.etaSeconds)}s</div>
								{/if}
							{:else if job.state === 'queued' && job.queuedAhead != null}
								<div class="mt-1 text-[10px] text-zinc-500">
									{job.queuedAhead}
									{t('à frente na fila', 'ahead in queue')}
								</div>
							{:else if job.state === 'error' && job.error}
								<div class="mt-1 text-[11px] text-red-300">{job.error}</div>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</section>
	{/if}

	<!-- Install instructions -->
	<section class="rounded border border-zinc-800 bg-zinc-900/40 p-3">
		<div class="mb-2 flex items-center justify-between">
			<h3 class="text-sm font-medium text-zinc-200">
				{t('Instalar o servidor local', 'Install the local server')}
			</h3>
			<button
				class="cursor-pointer rounded bg-zinc-700 px-2 py-1 text-[11px] text-zinc-100 transition-colors hover:bg-zinc-600"
				onclick={copyCommands}
			>
				{copied ? t('Copiado!', 'Copied!') : t('Copiar comandos', 'Copy commands')}
			</button>
		</div>
		<pre
			class="overflow-x-auto rounded bg-zinc-950 p-3 text-[11px] leading-relaxed text-zinc-300">{installCommands}</pre>
		<p class="mt-2 text-[11px] text-zinc-500">
			{t(
				'O servidor não lê nem altera nada do seu computador além dos arquivos que você envia por plugin; tudo fica na rede local, e o mesmo servidor pode rodar na máquina da Ameciclo ou num servidor remoto.',
				'The server never touches your machine beyond the files you send via plugins; everything stays on your network, and the same server can run on Ameciclo’s machine or a remote host.',
			)}
		</p>
	</section>
</div>
