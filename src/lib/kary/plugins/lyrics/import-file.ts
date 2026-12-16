import { looksLikeLrc, parseLrc } from '../../lyrics/lrc'
import type { KaryPlugin, PluginContext, PluginOption, PluginResult } from '../types'
import type { ActiveLyrics, LineTiming } from '$lib/kary/kary'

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

		let text = content
		let timings: LineTiming[] | undefined
		let message = 'Texto importado. Os tempos existentes foram remapeados por linha.'
		if (looksLikeLrc(content)) {
			const doc = parseLrc(content)
			text = doc.text
			timings = doc.timings.length ? doc.timings : undefined
			const words = doc.hasWordTimings ? ' (com tempos por palavra)' : ''
			message = `Importado LRC: ${doc.timings.length} linha(s) sincronizada(s)${words}.`
		}
		if (!text.trim())
			return { kind: 'message', message: 'O arquivo não contém letra.', tone: 'error' }
		return {
			kind: 'options',
			title: `Confirmar importação para ${ctx.activeLyrics === 'parody' ? 'paródia' : 'original'}?`,
			hint: `Prévia: ${text.slice(0, 1000)}${text.length > 1000 ? '…' : ''}`,
			options: [
				{
					id: 'apply',
					title: 'Aplicar letra e tempos disponíveis',
					data: { which: ctx.activeLyrics, text, timings, message },
				},
				{ id: 'cancel', title: 'Cancelar', data: null },
			],
		}
	},
	choose(option: PluginOption, ctx: PluginContext): PluginResult {
		if (option.id === 'cancel') return { kind: 'message', message: 'Importação cancelada.' }
		const data = option.data as {
			which: ActiveLyrics
			text: string
			timings?: LineTiming[]
			message: string
		}
		ctx.applyLyrics(data.which, data.text, data.timings)
		return { kind: 'message', message: data.message, tone: 'success' }
	},
}
