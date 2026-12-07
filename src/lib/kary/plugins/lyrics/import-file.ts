import { looksLikeLrc, parseLrc } from '$lib/kary/lyrics/lrc'
import type { KaryPlugin, PluginContext, PluginResult } from '../types'

function isTextFile(file: File): boolean {
	const name = file.name.toLowerCase()
	return name.endsWith('.txt') || name.endsWith('.lrc') || file.type === 'text/plain'
}

export const importLyricsFilePlugin: KaryPlugin = {
	id: 'lyrics.import-file',
	name: 'Importar letra de arquivo',
	description:
		'Lê um .txt ou .lrc e aplica na versão de letra ativa. LRC traz os tempos de linha/palavra.',
	category: 'lyrics',
	version: '1.0.0',
	fileInput: { accept: '.txt,.lrc,text/plain', label: 'Escolher arquivo' },

	async run(_params, ctx: PluginContext, file?: File): Promise<PluginResult> {
		if (!file)
			return { kind: 'message', message: 'Escolha um arquivo .txt ou .lrc.', tone: 'error' }
		if (!isTextFile(file)) {
			return { kind: 'message', message: 'Formato não suportado. Use .txt ou .lrc.', tone: 'error' }
		}

		const content = await file.text()
		if (!content.trim()) {
			return { kind: 'message', message: 'O arquivo está vazio.', tone: 'error' }
		}

		if (looksLikeLrc(content)) {
			const doc = parseLrc(content)
			ctx.applyLyrics(ctx.activeLyrics, doc.text, doc.timings.length ? doc.timings : undefined)
			const words = doc.hasWordTimings ? ' (com tempos por palavra)' : ''
			return {
				kind: 'message',
				message: `Importado LRC: ${doc.timings.length} linha(s) sincronizada(s)${words}.`,
				tone: 'success',
			}
		}

		ctx.applyLyrics(ctx.activeLyrics, content)
		return {
			kind: 'message',
			message: 'Texto importado. Os tempos existentes foram remapeados por linha.',
			tone: 'success',
		}
	},
}
