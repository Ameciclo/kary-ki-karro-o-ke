import type { DownloadSearchResult } from '$lib/kary/services/types'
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

/** Filesystem-safe track name from a real title. */
function safeName(title: string): string {
	const clean = title
		.replace(/[\\/:*?"<>|]+/g, '')
		.replace(/\s+/g, ' ')
		.trim()
	return `${clean || 'baixado'}.wav`
}

function formatDuration(seconds?: number): string {
	if (seconds == null || !Number.isFinite(seconds)) return ''
	const m = Math.floor(seconds / 60)
	const s = Math.round(seconds % 60)
	return `${m}:${String(s).padStart(2, '0')}`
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
	/** A URL to download (from the field or from a search result). */
	url?: string
	/** Real title, when it came from a search result. */
	title?: string
	action?: 'import' | 'skip'
	jobId?: string
	name?: string
}

/** Offer import options after a finished server download. */
function importOptions(jobId: string, name: string): PluginResult {
	return {
		kind: 'options',
		title: 'Download concluído — importar como faixa?',
		options: [
			{
				id: 'import',
				title: `Importar “${name}” como faixa`,
				subtitle: 'Aparece na aba Mídia, pronto pra prévia e exportação',
				data: { action: 'import', jobId, name } satisfies ChooseData,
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
}

export const downloadMusicPlugin: KaryPlugin = {
	id: 'audio.download-music',
	name: 'Baixar música (URL ou busca)',
	description:
		'Baixa um áudio e importa como faixa do projeto. Cole um link (navegador direto quando a fonte permite; senão o servidor com yt-dlp) ou digite o nome e escolha entre os resultados da busca. Use fontes autorizadas — a responsabilidade de uso é de quem baixa.',
	category: 'audio',
	version: '1.1.0',
	service: 'download',

	fields: () => [
		{
			key: 'query',
			label: 'Link ou nome da música',
			type: 'text',
			placeholder: 'https://… ou ex.: bicycle race queen',
			defaultValue: '',
		},
	],

	async run(params, ctx): Promise<PluginResult> {
		const input = String(params.query ?? '').trim()
		if (!input) {
			return {
				kind: 'message',
				message: 'Cole um link (http…) ou digite o nome da música para buscar.',
				tone: 'error',
			}
		}

		// --- Caminho 1: é um link → tenta o navegador direto primeiro ---
		if (/^https?:\/\//i.test(input)) {
			const name = fileNameFromUrl(input)
			try {
				const res = await fetch(input, { mode: 'cors' })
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
		}

		// --- Caminho 2: precisa do servidor (yt-dlp) ---
		const capabilities = await ctx.serviceCapabilities('download')
		if (!capabilities) {
			return {
				kind: 'message',
				message:
					'Essa fonte não permite download direto pelo navegador (e a busca precisa do servidor). Ligue o servidor (bash scripts/install-ki-karro-oke-server.sh) e cadastre-o na aba Plugins → servidores.',
				tone: 'error',
			}
		}
		if (!capabilities.services.some((s) => s.id === 'download')) {
			return {
				kind: 'message',
				message: `O servidor “${capabilities.name}” não oferece o serviço de download — regenere a instalação com o instalador.`,
				tone: 'error',
			}
		}

		// Termo de busca → lista de resultados (nada é baixado ainda).
		if (!/^https?:\/\//i.test(input)) {
			let results: DownloadSearchResult[]
			try {
				results = await ctx.downloadSearch(input)
			} catch (error) {
				return {
					kind: 'message',
					message: error instanceof Error ? error.message : 'A busca falhou no servidor.',
					tone: 'error',
				}
			}
			if (results.length === 0) {
				return { kind: 'message', message: 'Nada encontrado para esse termo.', tone: 'info' }
			}
			return {
				kind: 'options',
				title: `Resultados para “${input}” — escolha um para baixar`,
				options: results.slice(0, 5).map((r) => ({
					id: r.url,
					title: r.title,
					subtitle: [r.channel, formatDuration(r.durationSeconds)].filter(Boolean).join(' · '),
					data: { url: r.url, title: r.title } satisfies ChooseData,
				})),
				hint: 'A busca só lê metadados; o download acontece quando você escolhe um resultado. Fontes autorizadas, por favor.',
			}
		}

		// URL que o navegador não conseguiu → servidor direto.
		const job = await ctx.runService('download', { params: { url: input }, noAudio: true })
		return importOptions(job.id, fileNameFromUrl(input))
	},

	async choose(option, ctx): Promise<PluginResult> {
		const data = option.data as ChooseData

		// Fase final: importar um download já feito.
		if (data.action === 'import' && data.jobId) {
			await ctx.importJobAudio('download', data.jobId, 'audio.wav', data.name ?? 'baixado.wav')
			return {
				kind: 'message',
				message: `Faixa “${data.name ?? 'baixado.wav'}” importada (aba Mídia).`,
				tone: 'success',
			}
		}
		if (data.action === 'skip') {
			return {
				kind: 'message',
				message: 'O arquivo continua no servidor — baixe depois em “tarefas e resultados”.',
				tone: 'info',
			}
		}

		// Fase de download: veio da busca (com título) ou de uma URL.
		if (!data.url) {
			return { kind: 'message', message: 'Resultado sem link — tente outro.', tone: 'error' }
		}
		const name = data.title ? safeName(data.title) : fileNameFromUrl(data.url)
		const job = await ctx.runService('download', {
			params: { url: data.url },
			noAudio: true,
		})
		return importOptions(job.id, name)
	},
}
