<script lang="ts">
	import { onMount } from 'svelte'
	import { addMediaFile, appSettings, editorState, pushUndo } from './state.svelte'
	import { coverState } from './cover-state.svelte'
	import { createJob, fetchCapabilities, fetchJobFile, pollJob } from '$lib/kary/services/client'
	import { loadServiceRegistry } from '$lib/kary/services/storage'
	import {
		buildPrompt,
		defaultTemplate,
		makeAssistantUrl,
		providers,
		styles,
		type AssistantKind,
		type ImageStyle,
	} from '$lib/kary/plugins/prompt-assistant'

	let { kind }: { kind: AssistantKind } = $props()
	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)
	const key = $derived(`ki-karro-oke:prompt-assistant:${kind}`)
	const fieldClass =
		'w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-100'
	let style = $state<ImageStyle>('poster')
	let templates = $state<Record<string, string>>({})
	let provider = $state('chatgpt')
	let customUrl = $state('')
	let extra = $state('')
	let includeOriginal = $state(false)
	let includeParody = $state(false)
	let includeTitle = $state(true)
	let notice = $state('')
	let copied = $state(false)
	let serverId = $state('')
	let registry = $state(loadServiceRegistry())
	let generatedPrompt = $state('')
	let imageUrl = $state('')
	const language = $derived(appSettings.language === 'en' ? 'en' : 'pt')
	const templateKey = $derived(kind === 'image' ? `${language}:${style}` : language)
	const template = $derived(templates[templateKey] ?? defaultTemplate(kind, language, style))
	const project = $derived(editorState.project)
	$effect(() => {
		if (!coverState.image || coverState.projectId !== editorState.projectId) {
			imageUrl = ''
			return
		}
		const url = URL.createObjectURL(coverState.image)
		imageUrl = url
		return () => URL.revokeObjectURL(url)
	})
	const prompt = $derived(
		buildPrompt(template, [
			{
				label: t('Música', 'Song'),
				value: [project?.metadata.title, project?.metadata.artist].filter(Boolean).join(' — '),
				include: includeTitle,
			},
			{
				label: t('Nome da paródia', 'Parody title'),
				value: project?.metadata.parodyTitle ?? '',
				include: includeTitle,
			},
			{
				label: t('Letra original', 'Original lyrics'),
				value: project?.lyrics ?? '',
				include: includeOriginal,
			},
			{
				label: t('Paródia atual', 'Current parody'),
				value: project?.parodyLyrics ?? '',
				include: includeParody,
			},
			{ label: t('Instruções adicionais', 'Additional instructions'), value: extra, include: true },
		]),
	)
	const destination = $derived(
		provider === 'custom' ? customUrl : (providers[provider as keyof typeof providers]?.url ?? ''),
	)

	onMount(() => {
		registry = loadServiceRegistry()
		serverId =
			registry.serviceDefaults.cover ?? registry.defaultServerId ?? registry.servers[0]?.id ?? ''
		try {
			const saved = JSON.parse(localStorage.getItem(key) ?? '{}')
			if (
				saved.templates &&
				typeof saved.templates === 'object' &&
				!Array.isArray(saved.templates)
			) {
				templates = Object.fromEntries(
					Object.entries(saved.templates).filter(([, value]) => typeof value === 'string'),
				) as Record<string, string>
			}
			if (
				typeof saved.provider === 'string' &&
				(saved.provider === 'custom' || saved.provider in providers)
			)
				provider = saved.provider
			if (typeof saved.customUrl === 'string') customUrl = saved.customUrl
			if (styles.includes(saved.style)) style = saved.style
		} catch {
			notice = t(
				'Não foi possível carregar as preferências salvas.',
				'Could not load saved preferences.',
			)
		}
	})

	async function runLocal(service: 'cover' | 'cover-prompt') {
		const server = registry.servers.find((item) => item.id === serverId)
		const projectId = editorState.projectId
		if (!server || !projectId || coverState.busy) {
			notice = t(
				'Cadastre e selecione um servidor na seção servidores.',
				'Register and select a server in the servers section.',
			)
			return
		}
		const text = service === 'cover' ? generatedPrompt.trim() || prompt : prompt
		if (!text.trim()) return

		// Validate before submitting: a server generated before this service
		// existed answers HTTP 400 with no hint of how to fix it.
		let capabilities = null
		try {
			capabilities = await fetchCapabilities(server, { timeoutMs: 8000 })
		} catch {
			/* keep capabilities null; the submit attempt will surface the error */
		}
		if (capabilities && !capabilities.services.some((item) => item.id === service)) {
			coverState.error = t(
				`O servidor “${server.name}” não oferece este serviço — a instalação local é de uma versão antiga. Rode bash scripts/install-ki-karro-oke-server.sh para regenerá-la e aguarde o rebuild do contêiner.`,
				`Server “${server.name}” does not offer this service — the local install is from an older version. Run bash scripts/install-ki-karro-oke-server.sh to regenerate it and wait for the container rebuild.`,
			)
			return
		}

		const warning =
			service === 'cover'
				? t(
						`Gerar a capa envia o texto ao servidor ${server.name}. A primeira execução baixa o DreamShaper 8 (vários GB) e, sem GPU, cada imagem pode levar vários minutos. Continuar?`,
						`Generating the cover sends the text to server ${server.name}. The first run downloads DreamShaper 8 (several GB) and, without a GPU, each image can take several minutes. Continue?`,
					)
				: t(
						`A sugestão envia o texto ao Ollama no servidor ${server.name}. A primeira execução baixa o modelo (cerca de 2 GB). Continuar?`,
						`The suggestion sends the text to Ollama on server ${server.name}. The first run downloads the model (about 2 GB). Continue?`,
					)
		if (!window.confirm(warning)) return
		coverState.busy = true
		coverState.error = ''
		coverState.progress = null
		coverState.status = t('Enviando tarefa…', 'Submitting job…')
		try {
			const params: Record<string, string | number | boolean> =
				service === 'cover'
					? { prompt: text, seed: Math.floor(Math.random() * 2147483647) }
					: { text }
			const created = await createJob(server, { service, params })
			const job = await pollJob(server, created.jobId, {
				onUpdate: (current) => {
					coverState.progress = current.progress ?? null
					const percent = current.progress != null ? `${Math.round(current.progress * 100)}%` : ''
					const phase = current.note ? ` · ${current.note}` : ''
					coverState.status = `${current.state}${percent ? ` · ${percent}` : ''}${phase}`
				},
			})
			if (job.state !== 'done') throw new Error(job.error || job.state)
			const name = service === 'cover' ? 'cover.png' : 'prompt.txt'
			if (!job.files?.some((file) => file.name === name)) throw new Error(`Missing ${name}`)
			const blob = await fetchJobFile(server, job.id, name)
			if (service === 'cover') {
				coverState.image = blob
				coverState.projectId = projectId
			} else {
				coverState.suggestion = await blob.text()
				coverState.projectId = projectId
			}
			coverState.status = t('Concluído.', 'Finished.')
		} catch (error) {
			coverState.error = error instanceof Error ? error.message : String(error)
		} finally {
			coverState.busy = false
			coverState.progress = null
		}
	}

	async function importCover() {
		if (!coverState.image || coverState.projectId !== editorState.projectId) return
		if (!window.confirm(t('Adicionar a imagem como nova camada?', 'Add the image as a new layer?')))
			return
		try {
			pushUndo()
			await addMediaFile(new File([coverState.image], 'capa.png', { type: 'image/png' }))
			notice = t('Capa adicionada como camada.', 'Cover added as a layer.')
		} catch (error) {
			notice = error instanceof Error ? error.message : String(error)
		}
	}

	function save() {
		try {
			localStorage.setItem(
				key,
				JSON.stringify({ templates: $state.snapshot(templates), provider, customUrl, style }),
			)
			notice = t('Preferências salvas neste navegador.', 'Preferences saved in this browser.')
		} catch {
			notice = t('Não foi possível salvar as preferências.', 'Could not save preferences.')
		}
	}

	async function copy() {
		try {
			await navigator.clipboard.writeText(prompt)
			copied = true
			notice = t('Prompt copiado.', 'Prompt copied.')
		} catch {
			notice = t(
				'Não foi possível copiar. Selecione e copie o texto da prévia.',
				'Could not copy. Select and copy the preview text.',
			)
		}
	}

	function openAssistant(withPrompt = true) {
		try {
			const result = makeAssistantUrl(destination.trim(), withPrompt ? prompt : '')
			if (result.url.length > 8000) {
				notice = t(
					'O link é longo demais. Copie o prompt e abra o site sem preenchimento.',
					'The link is too long. Copy the prompt and open the site without prefill.',
				)
				return
			}
			if (
				!window.confirm(
					t(
						result.prefilled && withPrompt
							? 'O prompt será enviado no endereço ao abrir o site. Continuar?'
							: 'Este site será aberto sem o prompt. Copie-o antes de continuar. Abrir?',
						result.prefilled && withPrompt
							? 'The prompt will be shared in the URL when opening the site. Continue?'
							: 'This site will open without the prompt. Copy it first. Open?',
					),
				)
			)
				return
			window.open(result.url, '_blank', 'noopener,noreferrer')
			notice =
				result.prefilled && withPrompt
					? t(
							'Site aberto. O preenchimento depende do serviço.',
							'Site opened. Prefill depends on the service.',
						)
					: t(
							'Site aberto sem prompt; cole o texto copiado.',
							'Site opened without a prompt; paste the copied text.',
						)
		} catch {
			notice = t('Informe uma URL HTTP ou HTTPS válida.', 'Enter a valid HTTP or HTTPS URL.')
		}
	}
</script>

<div class="mt-4 space-y-4 text-sm">
	<p class="text-xs text-zinc-400">
		{t(
			'Edite o modelo, escolha o que incluir e confira a prévia. Nada é enviado automaticamente.',
			'Edit the template, choose what to include and review the preview. Nothing is sent automatically.',
		)}
	</p>
	{#if kind === 'image'}
		<label class="block space-y-1">
			<span>{t('Estilo', 'Style')}</span>
			<select class={fieldClass} bind:value={style}>
				<option value="poster">{t('Cartaz', 'Poster')}</option>
				<option value="illustration">{t('Ilustração', 'Illustration')}</option>
				<option value="photo">{t('Fotografia', 'Photography')}</option>
				<option value="comics">{t('Quadrinhos', 'Comics')}</option>
			</select>
		</label>
	{/if}
	<label class="block space-y-1">
		<span>{t('Modelo de prompt editável', 'Editable prompt template')}</span>
		<textarea
			class={fieldClass}
			rows="5"
			value={template}
			oninput={(e) => (templates[templateKey] = e.currentTarget.value)}
		></textarea>
	</label>
	<button
		class="text-xs text-sky-300 hover:underline"
		onclick={() => {
			delete templates[templateKey]
		}}
	>
		{t('Restaurar modelo padrão', 'Restore default template')}
	</button>
	<div class="flex flex-wrap gap-4 text-xs text-zinc-300">
		<label
			><input type="checkbox" bind:checked={includeTitle} />
			{t('Incluir título e artista', 'Include title and artist')}</label
		>
		<label
			><input type="checkbox" bind:checked={includeOriginal} />
			{t('Incluir letra original', 'Include original lyrics')}</label
		>
		<label
			><input type="checkbox" bind:checked={includeParody} />
			{t('Incluir paródia atual', 'Include current parody')}</label
		>
	</div>
	<label class="block space-y-1">
		<span>{t('Tema e instruções adicionais', 'Theme and additional instructions')}</span>
		<textarea class={fieldClass} rows="3" bind:value={extra}></textarea>
	</label>
	<label class="block space-y-1">
		<span>{t('Prévia do prompt', 'Prompt preview')}</span>
		<textarea class={fieldClass} rows="8" readonly value={prompt}></textarea>
	</label>
	{#if kind === 'image'}
		<div class="space-y-3 rounded border border-zinc-700 p-3">
			<h4 class="font-medium">
				{t('Gerar capa local · 768 × 432', 'Generate local cover · 768 × 432')}
			</h4>
			<label class="block space-y-1">
				<span>{t('Servidor', 'Server')}</span>
				<select class={fieldClass} bind:value={serverId}>
					<option value="">{t('Selecione um servidor', 'Select a server')}</option>
					{#each registry.servers as server (server.id)}
						<option value={server.id}>{server.name}</option>
					{/each}
				</select>
			</label>
			<button
				class="text-xs text-sky-300 hover:underline"
				onclick={() => (registry = loadServiceRegistry())}
			>
				{t('Atualizar lista de servidores', 'Refresh server list')}
			</button>
			<p class="text-xs text-zinc-400">
				{t(
					'A sugestão usa Ollama opcional. Se não estiver ativo, use o prompt manual. Os modelos são baixados na primeira utilização.',
					'Suggestions use optional Ollama. If it is not running, use the manual prompt. Models are downloaded on first use.',
				)}
			</p>
			<p class="text-xs text-zinc-500">
				{t('Para ativar Ollama no servidor Docker: ', 'To enable Ollama on the Docker server: ')}
				<code>docker compose --profile image up -d</code>
			</p>
			<button
				class="rounded bg-zinc-700 px-3 py-2 disabled:opacity-50"
				disabled={coverState.busy || !serverId}
				onclick={() => runLocal('cover-prompt')}
				>{t('Sugerir prompt com Ollama', 'Suggest prompt with Ollama')}</button
			>
			{#if coverState.suggestion && coverState.projectId === editorState.projectId}
				<label class="block space-y-1">
					<span
						>{t(
							'Sugestão recebida (revise antes de usar)',
							'Received suggestion (review before use)',
						)}</span
					>
					<textarea class={fieldClass} rows="4" readonly value={coverState.suggestion}></textarea>
				</label>
				<button
					class="rounded bg-zinc-700 px-3 py-2"
					onclick={() => (generatedPrompt = coverState.suggestion)}
					>{t('Usar sugestão', 'Use suggestion')}</button
				>
			{/if}
			<label class="block space-y-1">
				<span
					>{t(
						'Prompt para gerar (vazio usa a prévia acima)',
						'Generation prompt (empty uses the preview above)',
					)}</span
				>
				<textarea class={fieldClass} rows="4" bind:value={generatedPrompt}></textarea>
			</label>
			<button
				class="rounded bg-sky-700 px-3 py-2 disabled:opacity-50"
				disabled={coverState.busy || !serverId}
				onclick={() => runLocal('cover')}
				>{t('Gerar com DreamShaper 8', 'Generate with DreamShaper 8')}</button
			>
			{#if coverState.status}
				<p role="status" class="text-xs text-zinc-400">{coverState.status}</p>
			{/if}
			{#if coverState.busy && coverState.progress != null}
				<div
					class="h-2 w-full overflow-hidden rounded-full border border-zinc-700 bg-zinc-900"
					role="progressbar"
					aria-valuemin="0"
					aria-valuemax="100"
					aria-valuenow={Math.round(coverState.progress * 100)}
				>
					<div
						class="h-full rounded-full bg-sky-600 transition-[width] duration-300"
						style="width: {Math.round(coverState.progress * 100)}%"
					></div>
				</div>
			{/if}
			{#if coverState.error}<p role="alert" class="text-xs text-red-300">{coverState.error}</p>{/if}
			{#if imageUrl}
				<img
					src={imageUrl}
					alt={t('Prévia da capa gerada', 'Generated cover preview')}
					class="w-full rounded"
				/>
				<div class="flex gap-2">
					<button class="rounded bg-zinc-700 px-3 py-2" onclick={importCover}
						>{t('Adicionar como camada', 'Add as layer')}</button
					>
					<a class="rounded bg-zinc-700 px-3 py-2" href={imageUrl} download="capa.png"
						>{t('Baixar imagem', 'Download image')}</a
					>
				</div>
			{/if}
		</div>
	{/if}
	<label class="block space-y-1">
		<span>{t('IA favorita', 'Favorite AI')}</span>
		<select class={fieldClass} bind:value={provider}>
			{#each Object.entries(providers) as [id, item]}
				<option value={id}>{item.name}</option>
			{/each}
			<option value="custom">{t('URL personalizada', 'Custom URL')}</option>
		</select>
	</label>
	{#if provider === 'custom'}
		<label class="block space-y-1">
			<span
				>{t(
					'URL (use {prompt} onde o texto deve ser inserido)',
					'URL (use {prompt} where the text should be inserted)',
				)}</span
			>
			<input
				type="url"
				class={fieldClass}
				bind:value={customUrl}
				placeholder="https://example.com/?q={prompt}"
			/>
		</label>
	{/if}
	<p class="text-xs text-amber-300">
		{t(
			'Links podem guardar o prompt no histórico e compartilhá-lo com o serviço. O preenchimento depende de cada site; Gemini e Meta AI abrem sem prompt. Para letras longas, prefira copiar e colar.',
			'Links can store the prompt in browser history and share it with the service. Prefill depends on each site; Gemini and Meta AI open without a prompt. For long lyrics, prefer copy and paste.',
		)}
	</p>
	<div class="flex flex-wrap gap-2">
		<button class="rounded bg-zinc-100 px-3 py-2 text-zinc-900" onclick={copy}
			>{copied ? t('Copiar novamente', 'Copy again') : t('Copiar prompt', 'Copy prompt')}</button
		>
		<button class="rounded bg-zinc-700 px-3 py-2" onclick={() => openAssistant()}
			>{t('Abrir IA favorita', 'Open favorite AI')}</button
		>
		<button class="rounded bg-zinc-800 px-3 py-2" onclick={() => openAssistant(false)}
			>{t('Abrir sem prompt', 'Open without prompt')}</button
		>
		<button class="rounded bg-zinc-800 px-3 py-2" onclick={save}
			>{t('Salvar preferências', 'Save preferences')}</button
		>
	</div>
	{#if notice}<p role="status" class="text-xs text-sky-300">{notice}</p>{/if}
	{#if kind === 'parody'}<p class="text-xs text-zinc-500">
			{t(
				'Conexões diretas com serviços locais ou online ainda não estão disponíveis. Copie o prompt ou abra o site escolhido.',
				'Direct connections to local or online services are not available yet. Copy the prompt or open the selected site.',
			)}
		</p>{/if}
</div>
