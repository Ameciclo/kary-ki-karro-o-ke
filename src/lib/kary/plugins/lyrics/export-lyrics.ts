import { buildLrc } from '$lib/kary/lyrics/lrc-export'
import type { KaryPlugin, PluginContext, PluginResult } from '../types'

type ExportFormat = 'lrc' | 'lrc-word' | 'txt'

function suggestFilename(ctx: PluginContext): string {
	const meta = ctx.project.metadata
	const name = ctx.activeLyrics === 'parody' ? meta.parodyTitle || meta.title : meta.title
	return name.trim() || 'letra'
}

function safeBaseName(raw: string): string {
	return (
		raw
			.trim()
			.replace(/[\\/:*?"<>|]+/g, '')
			.replace(/\.+(lrc|txt)$/i, '')
			.replace(/\s+/g, '-')
			.trim() || 'letra'
	)
}

export const exportLyricsPlugin: KaryPlugin = {
	id: 'lyrics.export',
	name: 'Exportar letra/sincronia',
	description:
		'Baixa a versão de letra ativa como .lrc (tempos de linha e, se houver, de palavra) ou .txt. Importado de volta, o LRC reconstrói texto e sincronia.',
	category: 'lyrics',
	version: '1.0.0',

	fields: (ctx) => [
		{
			key: 'format',
			label: 'Formato',
			type: 'select',
			defaultValue: ctx.project.timing.some((t) => t.wordTimings.length > 0) ? 'lrc-word' : 'lrc',
			choices: [
				{ value: 'lrc', label: 'LRC — tempos por linha (.lrc)' },
				{ value: 'lrc-word', label: 'LRC enhanced — linha e palavra (.lrc)' },
				{ value: 'txt', label: 'Texto — só a letra (.txt)' },
			],
		},
		{
			key: 'filename',
			label: 'Nome do arquivo',
			type: 'text',
			placeholder: 'minha-parodia',
			defaultValue: suggestFilename(ctx),
		},
	],

	run(params, ctx: PluginContext): PluginResult {
		const raw = String(params.format ?? 'lrc')
		const format: ExportFormat = raw === 'txt' || raw === 'lrc-word' ? raw : 'lrc'
		const base = safeBaseName(String(params.filename ?? ''))
		const which = ctx.activeLyrics
		const versionLabel = which === 'parody' ? 'paródia' : 'original'

		if (format === 'txt') {
			const text = which === 'parody' ? ctx.project.parodyLyrics : ctx.project.lyrics
			if (!text.trim()) {
				return { kind: 'message', message: 'Não há texto para exportar.', tone: 'error' }
			}
			ctx.downloadText(`${base}.txt`, text)
			return {
				kind: 'message',
				message: `Texto exportado: ${base}.txt (versão ${versionLabel}).`,
				tone: 'success',
			}
		}

		if (ctx.project.timing.length === 0) {
			return {
				kind: 'message',
				message:
					'Nenhuma linha sincronizada ainda. Sincronize na aba Sincronia antes de exportar LRC.',
				tone: 'error',
			}
		}

		const lrc = buildLrc(ctx.project, which, {
			words: format === 'lrc-word',
			durationSeconds: ctx.durationSeconds,
		})
		ctx.downloadText(`${base}.lrc`, lrc.content)

		const words = lrc.wordTimedLines > 0 ? ` e ${lrc.wordTimedLines} com tempos por palavra` : ''
		return {
			kind: 'message',
			message: `LRC exportado: ${base}.lrc — ${lrc.timedLines} linha(s) sincronizada(s)${words} (versão ${versionLabel}).`,
			tone: 'success',
		}
	},
}
