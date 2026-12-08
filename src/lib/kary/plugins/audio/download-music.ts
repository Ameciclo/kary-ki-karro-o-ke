import type { KaryPlugin, PluginOption, PluginResult } from '../types'

/** Derive a decent track name from the URL's last path segment. */
function fileNameFromUrl(url: string): string {
	try {
		const parsed = new URL(url)
		const last = parsed.pathname.split('/').filter(Boolean).at(-1)
		if (!last) return 'baixado.wav'
		return decodeURIComponent(last).includes('.')
			? decodeURIComponent(last)
			: `${decodeURIComponent(last)}.wav`
	} catch {
		return 'baixado.wav'
	}
}

/** Heuristic: is this blob plausibly audio (never a page of HTML)? */
function looksLikeAudio(blob: Blob): boolean {
	if (blob.size === 0) return false
	const type = blob.type.toLowerCase()
	if (type.startsWith('text/html')) return false
	return (
		type.startsWith('audio/') ||
		type.startsWith('video/') ||
		type === 'application/octet-stream' ||
		type === '' ||
		type.startsWith('application/') // vague binary → let the decoder decide
	)
}

interface ChooseData {
	action?: 'import' | 'skip'
	jobId?: string
	name?: string
}

export const downloadMusicPlugin: KaryPlugin = {
	id: 'audio.download-music',
	name: 'Baixar música (URL)',
	description:
		'Baixa um áudio por link e importa como faixa do projeto. Tenta direto no navegador quando a fonte permite (ex.: Archive.org, MP3 direto); quando a fonte bloqueia o navegador, usa o servidor opcional (yt-dlp). Use fontes autorizadas — a responsabilidade de uso é de quem baixa.',
	category: 'audio',
	version: '1.0.0',
	service: 'download',

	fields: () => [
		{
			key: 'url',
			label: 'Link (URL)',
			type: 'text',
			placeholder: 'https://… (YouTube, Archive.org, MP3 direto…)',
			defaultValue: '',
		},
	],

	async run(params, ctx): Promise<PluginResult> {
		const url = String(params.url ?? '').trim()
		if (!/^https?:\/\//i.test(url)) {
			return { kind: 'message', message: 'Cole um link começando com http(s)://.', tone: 'error' }
		}
		const name = fileNameFromUrl(url)

		// --- Caminho 1: direto no navegador (fontes com CORS liberado) ---
		try {
			const res = await fetch(url, { mode: 'cors' })
			if (res.ok) {
				const blob = await res.blob()
				if (looksLikeAudio(blob)) {
					await ctx.importAudioFile(new File([blob], name, { type: blob.type }), name)
					return {
						kind: 'message',
						message: `Baixado direto pelo navegador e importado como faixa: “${name}”.`,
						tone: 'success',
					}
				}
			}
		} catch {
			/* CORS/redes bloquearam — segue para o servidor */
		}

		// --- Caminho 2: servidor com yt-dlp ---
		const capabilities = await ctx.serviceCapabilities('download')
		if (!capabilities) {
			return {
				kind: 'message',
				message:
					'Essa fonte não permite download direto pelo navegador. Ligue o servidor de processamento (bash scripts/install-ki-karro-oke-server.sh) e cadastre-o na aba Plugins → servidores.',
				tone: 'error',
			}
		}
		if (!capabilities.services.some((s) => s.id === 'download')) {
			return {
				kind: 'message',
				message: `O servidor “${capabilities.name}” não oferece o serviço de download — gere/ atualize a instalação com o instalador.`,
				tone: 'error',
			}
		}

		const job = await ctx.runService('download', { params: { url }, noAudio: true })
		return {
			kind: 'options',
			title: 'Download concluído — importar como faixa?',
			options: [
				{
					id: 'import',
					title: `Importar “${name}” como faixa`,
					subtitle: 'Aparece na aba Mídia, pronto pra prévia e exportação',
					data: { action: 'import', jobId: job.id, name } satisfies ChooseData,
				},
				{
					id: 'skip',
					title: 'Só deixar no servidor',
					subtitle: 'Baixe depois em “tarefas e resultados”',
					data: { action: 'skip' } satisfies ChooseData,
				},
			],
			hint: 'O mesmo link não é rebaixado: o servidor reaproveita por hash da URL. Lembre-se: use fontes autorizadas — a responsabilidade é de quem baixa.',
		}
	},

	async choose(option, ctx): Promise<PluginResult> {
		const data = option.data as ChooseData
		if (data.action === 'import' && data.jobId) {
			await ctx.importJobAudio('download', data.jobId, 'audio.wav', data.name ?? 'baixado.wav')
			return {
				kind: 'message',
				message: `Faixa “${data.name ?? 'baixado.wav'}” importada (aba Mídia).`,
				tone: 'success',
			}
		}
		return {
			kind: 'message',
			message: 'O arquivo continua no servidor — baixe depois em “tarefas e resultados”.',
			tone: 'info',
		}
	},
}
