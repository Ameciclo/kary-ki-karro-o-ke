<script lang="ts">
	import { goto } from '$app/navigation'
	import { appSettings } from '../editor/state.svelte'
	import AddServerDialog from '$lib/components/AddServerDialog.svelte'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	let copied = $state('')
	let addServerOpen = $state(false)

	async function copy(text: string, key: string) {
		try {
			await navigator.clipboard.writeText(text)
			copied = key
			setTimeout(() => (copied = ''), 2000)
		} catch {
			/* clipboard bloqueado — a pessoa pode selecionar manualmente */
		}
	}
</script>

<svelte:head>
	<title>{t('Como instalar o servidor', 'How to install the server')} - kary</title>
</svelte:head>

<div class="mx-auto max-w-2xl px-4 py-10">
	<button
		class="cursor-pointer text-sm text-zinc-400 underline hover:text-zinc-200"
		onclick={() => history.back()}>{t('← voltar', '← back')}</button
	>
	<h1 class="mt-2 text-3xl font-semibold text-zinc-50">
		{t('Como instalar o servidor local', 'How to install the local server')}
	</h1>
	<p class="mt-2 text-sm leading-relaxed text-zinc-300">
		{t(
			'O editor de karaokê funciona sozinho no navegador. O servidor é opcional e acrescenta: baixar músicas, separar voz do instrumental, transcrever a letra e gerar capas com IA — o processamento acontece na sua máquina; buscas e downloads precisam de internet.',
			'The karaoke editor works on its own in the browser. The server is optional and adds: downloading songs, separating vocals, transcribing lyrics and generating covers with AI — processing runs on your machine; searches and downloads require internet.',
		)}
	</p>

	<div class="mt-6 grid gap-3 sm:grid-cols-3">
		<div class="rounded border border-zinc-700 bg-zinc-900/60 p-3">
			<p class="text-xs font-semibold text-zinc-200">Docker</p>
			<p class="mt-1 text-[11px] text-zinc-400">
				{t(
					'Programa gratuito que roda o servidor em um “container”.',
					'Free program that runs the server in a “container”.',
				)}
			</p>
		</div>
		<div class="rounded border border-zinc-700 bg-zinc-900/60 p-3">
			<p class="text-xs font-semibold text-zinc-200">~10 GB {t('livres', 'free')}</p>
			<p class="mt-1 text-[11px] text-zinc-400">
				{t('De disco, para os programas e modelos de IA.', 'Of disk, for programs and AI models.')}
			</p>
		</div>
		<div class="rounded border border-zinc-700 bg-zinc-900/60 p-3">
			<p class="text-xs font-semibold text-zinc-200">Internet</p>
			<p class="mt-1 text-[11px] text-zinc-400">
				{t(
					'Necessária para instalar, buscar e baixar músicas.',
					'Needed for setup and for searching and downloading songs.',
				)}
			</p>
		</div>
	</div>

	<ol class="mt-8 space-y-6">
		<li class="rounded border border-zinc-700 bg-zinc-900/60 p-4">
			<h2 class="font-medium text-zinc-100">1 · {t('Verifique o Docker', 'Check Docker')}</h2>
			<p class="mt-1 text-xs text-zinc-400">
				{t(
					'No Linux, abra o Terminal (Ctrl+Alt+T) e cole os comandos abaixo. Este guia usa Linux:',
					'On Linux, open Terminal (Ctrl+Alt+T) and paste the commands below. This guide is for Linux:',
				)}
			</p>
			<div class="mt-2 flex items-center gap-2">
				<code class="flex-1 rounded bg-zinc-950 px-3 py-2 text-xs text-sky-200"
					>docker --version &amp;&amp; docker compose version</code
				>
				<button
					class="cursor-pointer rounded bg-zinc-700 px-2 py-1.5 text-xs text-zinc-100 hover:bg-zinc-600"
					onclick={() => copy('docker --version && docker compose version', 'docker')}
				>
					{copied === 'docker' ? t('copiado ✓', 'copied ✓') : t('copiar', 'copy')}
				</button>
			</div>
			<p class="mt-2 text-xs text-zinc-400">
				{t(
					'Deu erro? Instale o Docker Engine e o plugin Compose conforme docs.docker.com/engine/install/ e verifique se o Docker está iniciado.',
					'Got an error? Install Docker Engine and the Compose plugin as described at docs.docker.com/engine/install/ and ensure Docker is running.',
				)}
			</p>
			<a
				class="mt-2 inline-block text-xs text-sky-300 underline"
				href="https://docs.docker.com/engine/install/"
				target="_blank"
				rel="noopener noreferrer"
				>Docker: {t('instruções oficiais de instalação', 'official installation instructions')} ↗</a
			>
		</li>

		<li class="rounded border border-zinc-700 bg-zinc-900/60 p-4">
			<h2 class="font-medium text-zinc-100">2 · {t('Rode o instalador', 'Run the installer')}</h2>
			<p class="mt-2 text-xs text-zinc-400">
				{t(
					'Se ainda não tem os arquivos do aplicativo, instale o Git e copie os comandos abaixo no terminal. Isso cria uma pasta nova; se já tiver os arquivos, não precisa repetir.',
					'If you do not have the application files yet, install Git and copy the commands below into the terminal. This creates a new folder; skip this if you already have the files.',
				)}
			</p>
			<div class="mt-2 flex items-center gap-2">
				<code
					class="min-w-0 flex-1 overflow-x-auto rounded bg-zinc-950 px-3 py-2 text-xs text-sky-200"
					>git clone https://github.com/Ameciclo/kary-ki-karro-o-ke.git</code
				>
				<button
					class="cursor-pointer rounded bg-zinc-700 px-2 py-1.5 text-xs text-zinc-100 hover:bg-zinc-600"
					onclick={() =>
						copy('git clone https://github.com/Ameciclo/kary-ki-karro-o-ke.git', 'clone')}
					>{copied === 'clone' ? t('copiado ✓', 'copied ✓') : t('copiar', 'copy')}</button
				>
			</div>
			<div class="mt-2 flex items-center gap-2">
				<code
					class="min-w-0 flex-1 overflow-x-auto rounded bg-zinc-950 px-3 py-2 text-xs text-sky-200"
					>cd kary-ki-karro-o-ke</code
				>
				<button
					class="cursor-pointer rounded bg-zinc-700 px-2 py-1.5 text-xs text-zinc-100 hover:bg-zinc-600"
					onclick={() => copy('cd kary-ki-karro-o-ke', 'cd')}
					>{copied === 'cd' ? t('copiado ✓', 'copied ✓') : t('copiar', 'copy')}</button
				>
			</div>
			<p class="mt-1 text-xs text-zinc-400">
				{t(
					'No terminal, entre na pasta do código do Ki-Karro-Okê (a pasta que contém scripts). Este comando usa essa pasta e atualiza uma instalação anterior:',
					'In the terminal, enter the Ki-Karro-Okê source folder (the one containing scripts). This command uses that folder and updates an existing installation:',
				)}
			</p>
			<div class="mt-2 flex items-center gap-2">
				<code class="flex-1 rounded bg-zinc-950 px-3 py-2 text-xs text-sky-200"
					>bash scripts/install-ki-karro-oke-server.sh</code
				>
				<button
					class="cursor-pointer rounded bg-zinc-700 px-2 py-1.5 text-xs text-zinc-100 hover:bg-zinc-600"
					onclick={() => copy('bash scripts/install-ki-karro-oke-server.sh', 'install')}
				>
					{copied === 'install' ? t('copiado ✓', 'copied ✓') : t('copiar', 'copy')}
				</button>
			</div>
			<p class="mt-2 text-xs text-zinc-400">
				{t(
					'Ele baixa os programas e sobe o servidor sozinho — pode levar alguns minutos. No final aparece um “token” (senha), mais ou menos assim: ✓ Servidor no ar: http://localhost:8000 (token: …).',
					'It downloads the programs and starts the server by itself — it may take a few minutes. At the end a “token” (password) appears, like: ✓ Server up: http://localhost:8000 (token: …).',
				)}
			</p>
			<p class="mt-2 text-xs text-zinc-400">
				{t(
					'Quando estiver ligado, abra a página do servidor para escolher quais modelos baixar:',
					'Once it is running, open the server page to choose which models to download:',
				)}
				<a
					href="http://localhost:8000/"
					target="_blank"
					rel="noopener noreferrer"
					class="text-sky-300 underline">http://localhost:8000/ ↗</a
				>
			</p>
			<p class="mt-2 text-xs text-amber-300">
				{t(
					'O Docker publica a porta 8000 também na rede por padrão. Use uma rede confiável, proteja o token e não exponha essa porta à internet.',
					'Docker publishes port 8000 on the network by default. Use a trusted network, protect the token, and do not expose this port to the internet.',
				)}
			</p>
		</li>

		<li class="rounded border border-zinc-700 bg-zinc-900/60 p-4">
			<h2 class="font-medium text-zinc-100">
				3 · {t('Cadastre o servidor aqui embaixo', 'Register the server below')}
			</h2>
			<p class="mt-1 text-xs text-zinc-400">
				{t(
					'Perdeu o token? Na mesma pasta usada na instalação, execute o comando abaixo e copie somente o valor depois de KIKARRO_TOKEN=. Não compartilhe essa senha:',
					'Lost the token? In the same folder used for installation, run the command below and copy only the value after KIKARRO_TOKEN=. Do not share this password:',
				)}
			</p>
			<div class="mt-2 flex items-center gap-2">
				<code class="flex-1 rounded bg-zinc-950 px-3 py-2 text-xs text-sky-200"
					>cat ki-karro-oke-server/.env</code
				>
				<button
					class="cursor-pointer rounded bg-zinc-700 px-2 py-1.5 text-xs text-zinc-100 hover:bg-zinc-600"
					onclick={() => copy('cat ki-karro-oke-server/.env', 'env')}
				>
					{copied === 'env' ? t('copiado ✓', 'copied ✓') : t('copiar', 'copy')}
				</button>
			</div>
			<button
				class="mt-3 cursor-pointer rounded bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-white"
				onclick={() => (addServerOpen = true)}
			>
				{t('Adicionar servidor', 'Add server')}
			</button>
		</li>
	</ol>

	{#if addServerOpen}<AddServerDialog open onclose={() => (addServerOpen = false)} />{/if}

	<p class="mt-8 text-xs text-zinc-400">
		{t(
			'Depois, os modelos de IA (opcional) baixam com o botão “Instalar modelos” no painel de servidores. Placa NVIDIA? Rode o instalador com --gpu para capas bem mais rápidas. Guia técnico completo: docs/INSTALACAO.md.',
			'Later, the AI models (optional) download via the “Install models” button in the servers panel. NVIDIA GPU? Run the installer with --gpu for much faster covers. Full technical guide: docs/INSTALACAO.md.',
		)}
	</p>
	<button
		class="mt-4 cursor-pointer text-sm text-sky-300 underline hover:text-sky-100"
		onclick={() => goto('/')}>{t('Ir para a lista de projetos', 'Go to the project list')}</button
	>
</div>
