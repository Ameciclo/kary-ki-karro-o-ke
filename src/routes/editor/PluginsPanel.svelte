<script lang="ts">
	import { onMount } from 'svelte'
	import { appSettings, createPluginContext, editorState, runPluginUpdate } from './state.svelte'
	import { pluginCategoryLabels, plugins } from '$lib/kary/plugins/registry'
	import type { KaryPlugin, PluginOption, PluginResult, PluginValue } from '$lib/kary/plugins/types'

	let selectedId = $state(plugins[0]?.id ?? '')
	let params = $state<Record<string, PluginValue>>({})
	let pendingOptions = $state<{
		plugin: KaryPlugin
		result: Extract<PluginResult, { kind: 'options' }>
	} | null>(null)
	let busy = $state(false)
	let message = $state<{ text: string; tone: 'info' | 'success' | 'error' } | null>(null)
	let fileInput: HTMLInputElement | undefined = $state()

	const selected = $derived(plugins.find((plugin) => plugin.id === selectedId) ?? plugins[0])
	const fields = $derived.by(() => {
		const ctx = createPluginContext()
		if (!selected || pendingOptions || !ctx) return []
		return selected.fields?.(ctx) ?? []
	})

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	onMount(() => {
		resetParams()
	})

	function resetParams() {
		const next: Record<string, PluginValue> = {}
		const ctx = createPluginContext()
		if (selected && ctx) {
			for (const field of selected.fields?.(ctx) ?? []) {
				if (field.defaultValue !== undefined) next[field.key] = field.defaultValue
			}
		}
		params = next
		pendingOptions = null
		message = null
	}

	function selectPlugin(id: string) {
		selectedId = id
		resetParams()
	}

	async function handleResult(result: PluginResult) {
		if (result.kind === 'options') {
			pendingOptions = { plugin: selected!, result }
			message = null
			return
		}
		pendingOptions = null
		message = { text: result.message, tone: result.tone ?? 'info' }
		if (message.tone === 'error') console.warn('[plugin]', result.message)
	}

	async function execute(file?: File) {
		if (!selected || busy) return
		busy = true
		message = null
		try {
			const result = await runPluginUpdate((ctx) => selected!.run({ ...params }, ctx, file))
			await handleResult(result)
		} catch (error) {
			message = { text: error instanceof Error ? error.message : String(error), tone: 'error' }
		} finally {
			busy = false
			if (fileInput) fileInput.value = ''
		}
	}

	async function choose(option: PluginOption) {
		if (!pendingOptions || busy) return
		busy = true
		message = null
		try {
			const result = await runPluginUpdate((ctx) => pendingOptions!.plugin.choose!(option, ctx))
			await handleResult(result)
		} catch (error) {
			message = { text: error instanceof Error ? error.message : String(error), tone: 'error' }
		} finally {
			busy = false
		}
	}
</script>

<div class="flex h-full min-h-0 flex-col gap-4 p-4">
	<header class="flex items-start justify-between gap-4">
		<div>
			<h2 class="text-base font-semibold text-zinc-100">{t('Plugins', 'Plugins')}</h2>
			<p class="mt-1 text-xs text-zinc-500">
				{t(
					'Ferramentas locais e serviços opcionais, executados sob demanda.',
					'Local tools and optional services, run on demand.',
				)}
			</p>
		</div>
		{#if appSettings.parodyMode && editorState.project}
			<div class="flex shrink-0 items-center gap-1.5 text-[11px]">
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
	</header>

	<div class="grid min-h-0 flex-1 gap-4 lg:grid-cols-[220px_1fr]">
		<aside class="min-h-0 overflow-y-auto rounded border border-zinc-800 bg-zinc-900/40">
			{#each plugins as plugin (plugin.id)}
				<button
					class="block w-full cursor-pointer border-b border-zinc-800/70 px-3 py-3 text-left transition-colors {selectedId ===
					plugin.id
						? 'bg-zinc-800/80'
						: 'hover:bg-zinc-800/40'}"
					onclick={() => selectPlugin(plugin.id)}
				>
					<div class="text-sm font-medium text-zinc-100">{plugin.name}</div>
					<div class="mt-0.5 text-[11px] text-zinc-500">
						{pluginCategoryLabels[plugin.category][appSettings.language]} · v{plugin.version}
					</div>
				</button>
			{/each}
		</aside>

		<section class="min-h-0 overflow-y-auto rounded border border-zinc-800 bg-zinc-900/40 p-4">
			{#if selected}
				<h3 class="text-sm font-semibold text-zinc-100">{selected.name}</h3>
				<p class="mt-1 text-xs leading-relaxed text-zinc-400">{selected.description}</p>

				{#if pendingOptions}
					<div class="mt-5">
						<div class="mb-2 flex items-center justify-between">
							<div class="text-xs font-medium text-zinc-300">{pendingOptions.result.title}</div>
							<button
								class="cursor-pointer text-xs text-zinc-500 hover:text-zinc-200"
								onclick={() => (pendingOptions = null)}
							>
								{t('Cancelar', 'Cancel')}
							</button>
						</div>
						<div class="space-y-2">
							{#each pendingOptions.result.options as option (option.id)}
								<button
									class="block w-full cursor-pointer rounded border border-zinc-700 bg-zinc-800/60 px-3 py-2 text-left transition-colors hover:border-zinc-500 hover:bg-zinc-800"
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
							{/each}
							{#if pendingOptions.result.hint}
								<p
									class="mt-3 rounded border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-[11px] leading-relaxed text-zinc-400"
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
								class="cursor-pointer rounded bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-900 transition-colors hover:bg-white disabled:opacity-50"
								disabled={busy}
								onclick={() => execute()}
							>
								{busy ? t('Executando…', 'Running…') : t('Executar', 'Run')}
							</button>
						</div>
					{/if}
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
			{:else}
				<p class="text-sm text-zinc-500">
					{t('Nenhum plugin registrado.', 'No plugins registered.')}
				</p>
			{/if}
		</section>
	</div>
</div>
