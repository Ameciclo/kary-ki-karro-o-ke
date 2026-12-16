import { parseLyrics } from '$lib/kary/lyrics/parser'
import { resolveAudio, suggestedAudio } from './shared'
import { stableTsToTimings, type StableTsDict } from '$lib/kary/services/results'
import type { LineTiming } from '$lib/kary/kary'
import type { KaryPlugin, PluginOption, PluginResult } from '../types'

interface ChooseData {
	model?: string
	language?: string
	audioPath?: string
	action?: 'apply' | 'discard'
	timings?: LineTiming[]
	raw?: string
	low?: number[]
	aligned?: number
	total?: number
}

/** Lyric lines only (headers/blank lines never go to the aligner). */
function activeLyricLines(ctx: Parameters<KaryPlugin['run']>[1]): string[] {
	const raw = ctx.activeLyrics === 'parody' ? ctx.project.parodyLyrics : ctx.project.lyrics
	return parseLyrics(raw)
		.nodes.filter((n) => n.type === 'lyric')
		.map((n) => (n.type === 'lyric' ? n.text : ''))
}

export const alignLyricsPlugin: KaryPlugin = {
	id: 'audio.align-lyrics',
	name: 'Alinhar letra (servidor)',
	description:
		'Sincroniza a letra ativa (Original ou Paródia) com o áudio usando Stable-ts no servidor: cada linha da sua letra vira um tempo. Prefere a faixa “Voz isolada” se existir. Linhas com baixa confiança são sinalizadas para revisão manual — nada entra no projeto sem você aplicar.',
	category: 'timing',
	version: '1.0.0',
	service: 'align',

	fields: (ctx) => {
		const suggested = suggestedAudio(ctx.project)
		return [
			{
				key: 'audio',
				label: 'Faixa que vai alinhar',
				type: 'select' as const,
				defaultValue: suggested?.path ?? '',
				choices: ctx.project.audio.map((a) => ({
					value: a.path,
					label: `${a.name || a.path}${a.enabled ? '' : ' (desativada)'}`,
				})),
			},
			{
				key: 'language',
				label: 'Idioma da letra',
				type: 'select' as const,
				defaultValue: 'pt',
				choices: [
					{ value: 'pt', label: 'Português' },
					{ value: 'en', label: 'Inglês' },
					{ value: 'es', label: 'Espanhol' },
				],
			},
		]
	},

	async run(params, ctx): Promise<PluginResult> {
		const lines = activeLyricLines(ctx)
		const language = String(params.language ?? 'pt')
		const track = resolveAudio(ctx.project, String(params.audio ?? ''))
		if (!track) {
			return { kind: 'message', message: 'Nenhuma faixa de áudio no projeto.', tone: 'error' }
		}
		if (lines.length === 0) {
			return {
				kind: 'message',
				message: 'A versão de letra ativa não tem linhas pra alinhar.',
				tone: 'error',
			}
		}

		const capabilities = await ctx.serviceCapabilities('align')
		if (!capabilities) {
			return {
				kind: 'message',
				message:
					'Nenhum servidor respondendo. Ligue o servidor (bash scripts/install-ki-karro-oke-server.sh) e cadastre-o na aba Plugins → servidores.',
				tone: 'error',
			}
		}
		const service = capabilities.services.find((s) => s.id === 'align')
		if (!service || service.models.length === 0) {
			return {
				kind: 'message',
				message: `O servidor “${capabilities.name}” não oferece alinhamento — verifique a instalação.`,
				tone: 'error',
			}
		}

		const options: PluginOption[] = service.models.map((model) => ({
			id: `model-${model.id}`,
			title: model.label,
			subtitle: [
				model.installed ? 'instalado' : 'baixa na 1ª execução',
				model.estimatedRamGb ? `≈ ${model.estimatedRamGb}GB RAM` : '',
			]
				.filter(Boolean)
				.join(' · '),
			data: { model: model.id, language, audioPath: track.path } satisfies ChooseData,
		}))

		return {
			kind: 'options',
			title: `Alinhar ${lines.length} linha(s) — modelo de alinhamento`,
			options,
			hint: 'Envia a letra ativa e o áudio (prefere a voz isolada). Você aplica o resultado no final; linhas de baixa confiança aparecem sinalizadas.',
		}
	},

	async choose(option, ctx): Promise<PluginResult> {
		const data = option.data as ChooseData

		// --- Fase final: aplicar ou descartar ---
		if (data.action === 'apply' && data.timings && data.raw != null) {
			ctx.applyLyrics(ctx.activeLyrics, data.raw, data.timings, 'align (stable-ts)')
			return {
				kind: 'message',
				message:
					data.low && data.low.length > 0
						? `Sincronia aplicada (${data.aligned}/${data.total} linhas). Revise na aba Sincronia as linhas ${data.low.join(', ')} — baixa confiança do alinhador.`
						: `Sincronia aplicada (${data.aligned}/${data.total} linhas) — dê uma olhada na aba Sincronia e ajuste o que precisar.`,
				tone: 'success',
			}
		}
		if (data.action === 'discard') {
			return { kind: 'message', message: 'Descartado — nada foi alterado.', tone: 'info' }
		}

		// --- Fase 1: modelo escolhido → alinhar no servidor ---
		if (data.model) {
			const lines = activeLyricLines(ctx)
			const language = data.language ?? 'pt'
			const job = await ctx.runService('align', {
				model: data.model,
				params: { text: lines.join('\n'), language },
				audioPath: data.audioPath,
			})
			const raw = await ctx.readJobFile('align', job.id, 'align.json')
			const conversion = stableTsToTimings(JSON.parse(raw) as StableTsDict)

			if (conversion.timings.length === 0) {
				return {
					kind: 'message',
					message: 'O alinhador não retornou linhas — verifique se a letra corresponde ao áudio.',
					tone: 'error',
				}
			}

			const rawText = ctx.activeLyrics === 'parody' ? ctx.project.parodyLyrics : ctx.project.lyrics
			return {
				kind: 'options',
				title: `Alinhadas ${conversion.alignedLines}/${lines.length} linhas — aplicar sincronia?`,
				options: [
					{
						id: 'apply',
						title: 'Aplicar na versão ativa',
						subtitle:
							conversion.lowConfidence.length > 0
								? `Atenção: linhas ${conversion.lowConfidence.join(', ')} têm baixa confiança`
								: 'Confiança boa em todas as linhas',
						data: {
							action: 'apply',
							timings: conversion.timings,
							raw: rawText,
							low: conversion.lowConfidence,
							aligned: conversion.alignedLines,
							total: lines.length,
						} satisfies ChooseData,
					},
					{
						id: 'discard',
						title: 'Descartar',
						subtitle: 'Nada é alterado no projeto',
						data: { action: 'discard' } satisfies ChooseData,
					},
				],
				hint: 'Aplicar substitui a sincronia da versão ativa por completo (uma entrada no Ctrl+Z). A letra em si não muda — só os tempos.',
			}
		}

		return { kind: 'message', message: 'Escolha inválida.', tone: 'error' }
	},
}
