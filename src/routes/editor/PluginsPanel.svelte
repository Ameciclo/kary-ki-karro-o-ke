<script lang="ts">
	import { onMount } from 'svelte'
	import ArrowSquareOutIcon from 'phosphor-svelte/lib/ArrowSquareOutIcon'
	import MonitorIcon from 'phosphor-svelte/lib/MonitorIcon'
	import HardDrivesIcon from 'phosphor-svelte/lib/HardDrivesIcon'
	import GlobeIcon from 'phosphor-svelte/lib/GlobeIcon'
	import { appSettings, createPluginContext, editorState, runPluginUpdate } from './state.svelte'
	import {
		pluginCategoryLabels,
		pluginCategoryOrder,
		pluginRuntime,
		plugins,
	} from '$lib/kary/plugins/registry'
	import type { KaryPlugin, PluginOption, PluginResult, PluginValue } from '$lib/kary/plugins/types'
	import {
		loadServiceRegistry,
		saveServiceRegistry,
		type ServiceRegistry,
	} from '$lib/kary/services/storage'
	import ServersManager from './ServersManager.svelte'
	import { pluginsUi, setPluginStatus, clearPluginStatus } from './plugins-panel-state.svelte'
	import { safeExternalUrl } from '$lib/kary/plugins/external-url'
	import PromptAssistant from './PromptAssistant.svelte'

	let { initialPluginId = '' }: { initialPluginId?: string } = $props()
	let selectedId = $state(plugins[0]?.id ?? '')
	let collapsedCategories = $state<Set<string>>(new Set())
	let params = $state<Record<string, PluginValue>>({})
	let fileInput: HTMLInputElement | undefined = $state()
	let serversOpen = $state(false)
	let registry = $state<ServiceRegistry>(loadServiceRegistry())

	// Lives in module state: survives switching tabs mid-job (options and
	// messages are restored when the panel comes back).
	const pendingOptions = $derived(pluginsUi.pending)
	const busy = $derived(pluginsUi.busy)
	const message = $derived(pluginsUi.message)
	const job = $derived(pluginsUi.job)

	function persistRegistry(): void {
		saveServiceRegistry($state.snapshot(registry))
	}

	/** Server chosen for the selected plugin's service (if it needs one). */
	const serviceServer = $derived.by(() => {
		if (!selected?.service) return null
		return (
			registry.servers.find((s) => s.id === registry.serviceDefaults[selected.service!]) ??
			registry.servers.find((s) => s.id === registry.defaultServerId) ??
			registry.servers[0] ??
			null
		)
	})

	function setServiceServer(id: string): void {
		if (!selected?.service) return
		registry.serviceDefaults[selected.service] = id
		persistRegistry()
	}

	function toggleServers(): void {
		serversOpen = !serversOpen
		// Refresh the local copy after manager edits.
		if (!serversOpen) registry = loadServiceRegistry()
	}

	const selected = $derived(plugins.find((plugin) => plugin.id === selectedId) ?? plugins[0])
	const fields = $derived.by(() => {
		const ctx = createPluginContext()
		if (!selected || pendingOptions || !ctx) return []
		return selected.fields?.(ctx) ?? []
	})

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	const runtimeLabels: Record<string, { pt: string; en: string }> = {
		local: { pt: 'roda no navegador', en: 'runs in the browser' },
		server: { pt: 'usa o servidor local', en: 'uses the local server' },
		online: { pt: 'acessa serviço na internet', en: 'reaches an online service' },
	}

	function runtimeIcon(runtime: string) {
		if (runtime === 'server') return HardDrivesIcon
		if (runtime === 'online') return GlobeIcon
		return MonitorIcon
	}

	function runtimeTitle(runtime: string) {
		const label = runtimeLabels[runtime]
		return t(label.pt, label.en)
	}
	const plannedPlugins = [
		{ id: 'pitch', pt: 'Correção de afinação', en: 'Pitch correction', category: 'audio' },
		{ id: 'singing', pt: 'Cantor automático', en: 'Automatic singer', category: 'parody' },
		{ id: 'video', pt: 'Gerador de vídeo por IA', en: 'AI video generator', category: 'visual' },
	] as const

	onMount(() => {
		// Returning to the panel mid-flow: bring back the plugin that was
		// waiting on the user (its options are in module state).
		if (pluginsUi.pending) selectedId = pluginsUi.pending.plugin.id
		else if (initialPluginId) selectedId = initialPluginId
		resetParams({ keepPending: !!pluginsUi.pending })
	})

	function resetParams(options: { keepPending?: boolean } = {}) {
		const next: Record<string, PluginValue> = {}
		const ctx = createPluginContext()
		if (selected && ctx) {
			for (const field of selected.fields?.(ctx) ?? []) {
				if (field.defaultValue !== undefined) next[field.key] = field.defaultValue
			}
		}
		params = next
		if (!options.keepPending) {
			pluginsUi.pending = null
			pluginsUi.message = null
		}
	}

	function selectPlugin(id: string) {
		if (busy || pendingOptions) return
		selectedId = id
		resetParams()
	}

	function toggleCategory(category: string) {
		const next = new Set(collapsedCategories)
		if (next.has(category)) next.delete(category)
		else next.add(category)
		collapsedCategories = next
	}

	/** Cancel pending options: clears the running marker of the waiting plugin. */
	function cancelPending() {
		if (pluginsUi.pending) clearPluginStatus(pluginsUi.pending.plugin.id)
		pluginsUi.pending = null
	}

	async function handleResult(result: PluginResult, pluginId?: string) {
		if (result.kind === 'options') {
			pluginsUi.pending = { plugin: selected!, result }
			pluginsUi.message = null
			return
		}
		pluginsUi.pending = null
		pluginsUi.message = { text: result.message, tone: result.tone ?? 'info' }
		if (pluginsUi.message.tone === 'error') console.warn('[plugin]', result.message)
		if (pluginId) {
			setPluginStatus(pluginId, result.tone === 'error' ? 'error' : 'done')
		}
	}

	async function execute(file?: File) {
		if (!selected || busy) return
		pluginsUi.busy = true
		pluginsUi.message = null
		setPluginStatus(selected.id, 'running')
		try {
			const result = await runPluginUpdate((ctx) => selected!.run({ ...params }, ctx, file))
			await handleResult(result, selected.id)
		} catch (error) {
			pluginsUi.message = {
				text: error instanceof Error ? error.message : String(error),
				tone: 'error',
			}
			setPluginStatus(selected.id, 'error')
		} finally {
			pluginsUi.busy = false
			if (fileInput) fileInput.value = ''
		}
	}

	async function choose(option: PluginOption) {
		if (!pendingOptions || busy) return
		pluginsUi.busy = true
		pluginsUi.message = null
		setPluginStatus(pendingOptions.plugin.id, 'running')
		try {
			const result = await runPluginUpdate((ctx) => pendingOptions!.plugin.choose!(option, ctx))
			await handleResult(result, pendingOptions.plugin.id)
		} catch (error) {
			pluginsUi.message = {
				text: error instanceof Error ? error.message : String(error),
				tone: 'error',
			}
			if (pendingOptions) setPluginStatus(pendingOptions.plugin.id, 'error')
		} finally {
			pluginsUi.busy = false
		}
	}
</script>

<div class="flex h-full min-h-0 flex-col gap-4 p-4">
	<header class="flex items-start justify-between gap-4">
		<div class="flex min-w-0 flex-wrap items-center gap-2">
			<p class="mt-1 text-xs text-zinc-500">
				{t(
					'Ferramentas locais e serviços opcionais, executados sob demanda.',
					'Local tools and optional services, run on demand.',
				)}
			</p>
			<div class="flex shrink-0 items-center gap-1">
				<button
					class="cursor-pointer rounded px-1.5 py-0.5 text-[11px] text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
					onclick={() => (collapsedCategories = new Set())}
					title={t('Expandir todas as categorias', 'Expand all categories')}
				>
					{t('expandir tudo', 'expand all')}
				</button>
				<button
					class="cursor-pointer rounded px-1.5 py-0.5 text-[11px] text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
					onclick={() => (collapsedCategories = new Set(pluginCategoryOrder))}
					title={t('Recolher todas as categorias', 'Collapse all categories')}
				>
					{t('recolher tudo', 'collapse all')}
				</button>
			</div>
		</div>
		<div class="flex shrink-0 items-center gap-3">
			{#if appSettings.parodyMode && editorState.project}
				<div class="flex items-center gap-1.5 text-[11px]">
					<span class="text-zinc-500">{t('versão ativa', 'active version')}</span>
					<span
						class="rounded-full px-2 py-0.5 font-medium ring-1 ring-inset
							{editorState.project.activeLyrics === 'parody'
							? 'bg-pink-950 text-pink-200 ring-pink-700'
							: 'bg-sky-950 text-sky-200 ring-sky-800'}"
					>
						{editorState.project.activeLyrics === 'parody'
							? t('Paródia', 'Parody')
							: t('Original', 'Original')}
					</span>
				</div>
			{/if}
			<button
				class="cursor-pointer rounded px-2 py-1 text-[11px] text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
				onclick={toggleServers}
			>
				{serversOpen ? t('▾ fechar servidores', '▾ close servers') : t('▸ servidores', '▸ servers')}
			</button>
		</div>
	</header>

	{#if serversOpen}
		<ServersManager />
	{/if}

	<div class="grid min-h-0 flex-1 gap-4 lg:grid-cols-[220px_1fr]">
		<aside class="min-h-0 overflow-y-auto rounded border border-zinc-800 bg-zinc-900/40">
			{#each pluginCategoryOrder as category (category)}
				{#if plugins.some((plugin) => plugin.category === category) || plannedPlugins.some((plugin) => plugin.category === category)}
					<button
						class="sticky top-0 z-10 flex w-full cursor-pointer items-center gap-1 border-b border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-semibold tracking-wide text-zinc-400 uppercase hover:text-zinc-200"
						aria-expanded={!collapsedCategories.has(category)}
						onclick={() => toggleCategory(category)}
					>
						<span class="text-[10px]">{collapsedCategories.has(category) ? '▸' : '▾'}</span>
						{pluginCategoryLabels[category][appSettings.language]}
						{#if collapsedCategories.has(category)}
							<span class="ml-auto font-normal normal-case">
								{plugins.filter((plugin) => plugin.category === category).length +
									plannedPlugins.filter((plugin) => plugin.category === category).length}
							</span>
						{/if}
					</button>
					{#if !collapsedCategories.has(category)}
						{#each plugins.filter((plugin) => plugin.category === category) as plugin (plugin.id)}
							{@const status = pluginsUi.pluginStatus[plugin.id]}
							<button
								class="flex w-full cursor-pointer items-center gap-2 border-b border-zinc-800/70 px-3 py-3 text-left transition-colors {selectedId ===
								plugin.id
									? 'bg-zinc-800/80'
									: 'hover:bg-zinc-800/40'}"
								disabled={busy || !!pendingOptions}
								onclick={() => selectPlugin(plugin.id)}
							>
								{#if status?.state === 'running'}
									<span
										aria-label={t('executando', 'running')}
										title={t('Executando…', 'Running…')}
										class="size-3.5 shrink-0 animate-spin rounded-full border-2 border-sky-500 border-t-transparent"
									></span>
								{:else if status?.state === 'error'}
									<span
										aria-label={t('erro', 'error')}
										title={t('Última execução falhou', 'Last run failed')}
										class="size-2 shrink-0 rounded-full bg-amber-400"
									></span>
								{:else if status?.state === 'done'}
									<span
										aria-label={t('concluído', 'done')}
										title={t('Última execução concluída', 'Last run succeeded')}
										class="size-2 shrink-0 rounded-full bg-sky-400"
									></span>
								{:else}
									<span class="size-2 shrink-0 rounded-full bg-transparent"></span>
								{/if}
								<span class="min-w-0 flex-1">
									<span class="block text-sm font-medium text-zinc-100">{plugin.name}</span>
									<span class="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-500">
										<span
											class="flex items-center gap-0.5"
											title={pluginRuntime(plugin)
												.map((rt) => runtimeTitle(rt))
												.join(' · ')}
										>
											{#each pluginRuntime(plugin) as rt (rt)}
												{@const Icon = runtimeIcon(rt)}
												<Icon
													class="size-3 {rt === 'server'
														? 'text-amber-300/80'
														: rt === 'online'
															? 'text-sky-300/80'
															: 'text-emerald-300/80'}"
												/>
											{/each}
										</span>
										v{plugin.version}
									</span>
								</span>
							</button>
						{/each}
						{#each plannedPlugins.filter((plugin) => plugin.category === category) as plugin (plugin.id)}
							<button
								class="block w-full cursor-not-allowed border-b border-zinc-800/70 px-3 py-3 text-left text-zinc-500"
								disabled
								title={t('Recurso ainda não disponível', 'Feature not yet available')}
							>
								<div class="text-sm font-medium">{t(plugin.pt, plugin.en)}</div>
								<div class="mt-0.5 text-[11px] text-amber-400/80">
									{t('Em breve', 'Coming soon')}
								</div>
							</button>
						{/each}
					{/if}
				{/if}
			{/each}
			<div class="border-t border-zinc-800 px-3 py-2 text-[10px] text-zinc-500">
				<span class="flex items-center gap-1"
					><MonitorIcon class="size-3 text-emerald-300/80" />
					{t('navegador', 'browser')}</span
				>
				<span class="mx-1">·</span>
				<span class="flex items-center gap-1"
					><HardDrivesIcon class="size-3 text-amber-300/80" />
					{t('servidor local', 'local server')}</span
				>
				<span class="mx-1">·</span>
				<span class="flex items-center gap-1"
					><GlobeIcon class="size-3 text-sky-300/80" />
					{t('internet', 'online')}</span
				>
			</div>
		</aside>

		<section class="min-h-0 overflow-y-auto rounded border border-zinc-800 bg-zinc-900/40 p-4">
			{#if selected}
				<div class="flex flex-wrap items-center gap-2">
					<h3 class="text-sm font-semibold text-zinc-100">{selected.name}</h3>
					{#each pluginRuntime(selected) as rt (rt)}
						{@const Icon = runtimeIcon(rt)}
						<span
							class="flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px]
								{rt === 'server'
								? 'border-amber-800/60 bg-amber-950/30 text-amber-200'
								: rt === 'online'
									? 'border-sky-800/60 bg-sky-950/30 text-sky-200'
									: 'border-emerald-800/60 bg-emerald-950/30 text-emerald-200'}"
						>
							<Icon class="size-3" />
							{t(runtimeLabels[rt].pt, runtimeLabels[rt].en)}
						</span>
					{/each}
				</div>
				{#if selected.assistant}
					{#key selected.id}<PromptAssistant kind={selected.assistant} />{/key}
				{:else}
					<p class="mt-1 text-xs leading-relaxed text-zinc-400">{selected.description}</p>

					{#if selected.service}
						<!-- Per-plugin connection block: where this service runs. -->
						<div
							class="mt-4 flex flex-wrap items-center gap-2 rounded border border-zinc-800 bg-zinc-800/30 px-3 py-2 text-xs"
						>
							<span class="text-zinc-400">{t('Servidor', 'Server')}</span>
							{#if registry.servers.length === 0}
								<span class="text-zinc-500">{t('nenhum cadastrado', 'none registered')}</span>
							{:else}
								<select
									class="rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-100 outline-none focus:border-zinc-500"
									value={serviceServer?.id ?? ''}
									onchange={(e) => setServiceServer(e.currentTarget.value)}
								>
									{#each registry.servers as server (server.id)}
										<option value={server.id}>{server.name}</option>
									{/each}
								</select>
							{/if}
							<button
								class="ml-auto cursor-pointer rounded px-2 py-1 text-[11px] text-zinc-300 transition-colors hover:bg-zinc-700"
								title={t(
									'Adicionar, testar e gerenciar servidores',
									'Add, test and manage servers',
								)}
								onclick={() => {
									if (!serversOpen) serversOpen = true
								}}
							>
								{t('Gerenciar servidores', 'Manage servers')}
							</button>
						</div>
					{/if}

					{#if pendingOptions}
						<div class="mt-5">
							<div class="mb-2 flex items-center justify-between">
								<div class="text-xs font-medium text-zinc-300">{pendingOptions.result.title}</div>
								<button
									class="cursor-pointer text-xs text-zinc-500 hover:text-zinc-200"
									onclick={cancelPending}
								>
									{t('Cancelar', 'Cancel')}
								</button>
							</div>
							<div class="space-y-2">
								{#each pendingOptions.result.options as option (option.id)}
									<div
										class="flex items-center rounded border border-zinc-700 bg-zinc-800/60 transition-colors hover:border-zinc-500 hover:bg-zinc-800"
									>
										<button
											class="min-w-0 flex-1 cursor-pointer px-3 py-2 text-left disabled:opacity-50"
											disabled={busy}
											onclick={() => choose(option)}
										>
											<div class="text-sm text-zinc-100">{option.title}</div>
											{#if option.subtitle}<div class="text-xs text-zinc-400">
													{option.subtitle}
												</div>{/if}
											{#if option.detail}<div class="mt-0.5 text-[11px] text-zinc-500">
													{option.detail}
												</div>{/if}
										</button>
										{#if option.sourceUrl && safeExternalUrl(option.sourceUrl)}
											<a
												class="mr-2 shrink-0 rounded p-2 text-zinc-400 hover:bg-zinc-700 hover:text-sky-200"
												href={safeExternalUrl(option.sourceUrl) ?? undefined}
												target="_blank"
												rel="noopener noreferrer"
												title={t('Abrir fonte original', 'Open original source')}
												aria-label={t(
													`Abrir fonte original: ${option.title}`,
													`Open original source: ${option.title}`,
												)}><ArrowSquareOutIcon class="size-4" aria-hidden="true" /></a
											>
										{/if}
									</div>
								{/each}
								{#if pendingOptions.result.hint}
									<p
										class="mt-3 rounded border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-[11px] leading-relaxed whitespace-pre-wrap text-zinc-400"
									>
										{pendingOptions.result.hint}
									</p>
								{/if}
							</div>
						</div>
					{:else}
						{#if fields.length > 0}
							<div class="mt-5 grid gap-3 sm:grid-cols-2">
								{#each fields as field (field.key)}
									<label class="flex flex-col gap-1 text-xs text-zinc-400">
										{field.label}
										{#if field.type === 'select'}
											<select
												class="rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-100 outline-none focus:border-zinc-500"
												value={String(params[field.key] ?? field.choices?.[0]?.value ?? '')}
												onchange={(e) =>
													(params[field.key] = (e.currentTarget as HTMLSelectElement).value)}
											>
												{#each field.choices ?? [] as choice (choice.value)}
													<option value={choice.value}>{choice.label}</option>
												{/each}
											</select>
										{:else}
											<input
												class="rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-100 outline-none focus:border-zinc-500"
												type={field.type}
												placeholder={field.placeholder ?? ''}
												value={params[field.key] ?? ''}
												required={field.required}
												oninput={(e) =>
													(params[field.key] = (e.currentTarget as HTMLInputElement).value)}
											/>
										{/if}
									</label>
								{/each}
							</div>
						{/if}
						{#if selected.id === 'audio.download-music' && safeExternalUrl(String(params.url ?? ''))}
							<a
								class="mt-2 inline-block text-xs text-sky-300 underline hover:text-sky-100"
								href={safeExternalUrl(String(params.url ?? '')) ?? undefined}
								target="_blank"
								rel="noopener noreferrer"
							>
								{t('Abrir fonte original', 'Open original source')} ↗
							</a>
						{/if}

						{#if selected.fileInput}
							<div class="mt-5">
								<div class="mb-1 block text-xs text-zinc-400">{selected.fileInput.label}</div>
								<input
									bind:this={fileInput}
									class="block w-full text-xs text-zinc-400 file:mr-3 file:cursor-pointer file:rounded file:border-0 file:bg-zinc-700 file:px-3 file:py-1.5 file:text-zinc-100"
									type="file"
									accept={selected.fileInput.accept}
									onchange={(e) => {
										const file = (e.currentTarget as HTMLInputElement).files?.[0]
										if (file) execute(file)
									}}
								/>
							</div>
						{/if}

						{#if !selected.fileInput}
							<div class="mt-5">
								<button
									class="inline-flex cursor-pointer items-center gap-2 rounded bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-900 transition-colors hover:bg-white disabled:opacity-50"
									disabled={busy}
									onclick={() => execute()}
								>
									{#if busy}
										<span
											aria-hidden="true"
											class="size-4 animate-spin rounded-full border-2 border-zinc-400 border-t-zinc-900"
										></span>
									{/if}
									{busy
										? selected.id === 'audio.download-music' && !String(params.url ?? '').trim()
											? t('Buscando…', 'Searching…')
											: t('Executando…', 'Running…')
										: t('Executar', 'Run')}
								</button>
							</div>
						{/if}
					{/if}

					{#if busy}
						<div
							class="mt-4 rounded border border-amber-900/60 bg-amber-950/30 px-3 py-2 text-xs text-amber-200"
						>
							{t(
								'Executando no servidor — não feche esta aba/página até terminar. (Você pode trocar de aba aqui dentro; o resultado aparece quando voltar.)',
								'Running on the server — do not close this tab/page until it finishes. (You can switch tabs inside the editor; the result will be here when you come back.)',
							)}
						</div>
						{#if job}
							<div class="mt-2 space-y-1">
								<div
									class="h-2 w-full overflow-hidden rounded-full border border-zinc-700 bg-zinc-900"
									role="progressbar"
									aria-valuemin="0"
									aria-valuemax="100"
									aria-valuenow={job.progress != null ? Math.round(job.progress * 100) : undefined}
								>
									<div
										class="h-full rounded-full bg-sky-600 transition-[width] duration-300"
										style="width: {job.progress != null ? Math.round(job.progress * 100) : 0}%"
									></div>
								</div>
								<p role="status" class="text-[11px] text-zinc-400">
									{#if job.state === 'queued'}
										{t('Na fila', 'Queued')}{job.queuedAhead != null
											? ` · ${job.queuedAhead} ${t('à frente', 'ahead')}`
											: ''}
									{:else}
										{t('executando', 'running')}{job.progress != null
											? ` · ${Math.round(job.progress * 100)}%`
											: ''}{job.note ? ` · ${job.note}` : ''}
									{/if}
								</p>
							</div>
						{/if}
					{:else if selected?.service}
						<div
							class="mt-4 rounded border border-zinc-800 bg-zinc-900/40 px-3 py-2 text-[11px] text-zinc-500"
						>
							{t(
								'Este plugin usa o servidor local. Durante a execução, não feche a página; você pode trocar de aba no editor e voltar aqui para ver o resultado.',
								'This plugin uses the local server. While it runs, do not close the page; you can switch editor tabs and come back here to see the result.',
							)}
						</div>
					{/if}

					{#if message}
						<div
							class="mt-4 rounded border px-3 py-2 text-xs {message.tone === 'error'
								? 'border-red-900 bg-red-950/40 text-red-200'
								: message.tone === 'success'
									? 'border-emerald-900 bg-emerald-950/40 text-emerald-200'
									: 'border-zinc-700 bg-zinc-800/50 text-zinc-300'}"
						>
							{message.text}
						</div>
					{/if}
				{/if}
			{:else}
				<p class="text-sm text-zinc-500">
					{t('Nenhum plugin registrado.', 'No plugins registered.')}
				</p>
			{/if}
		</section>
	</div>
</div>
