import { transcriptionToLyrics, type TranscribeFile } from '$lib/kary/services/results'
import { resolveAudio, suggestedAudio } from './shared'
import type { ActiveLyrics, LineTiming } from '$lib/kary/kary'
import type { KaryPlugin, PluginOption, PluginResult } from '../types'

interface ChooseData {
	model?: string
	language?: string
	audioPath?: string
	action?: 'apply-original' | 'apply-parody' | 'discard'
	text?: string
	timings?: LineTiming[]
	languageDetected?: string
	segments?: number
}

export const transcribePlugin: KaryPlugin = {
	id: 'audio.transcribe',
	name: 'Transcrever (servidor)',
	description:
		'Transcreve o áudio com faster-whisper no servidor: vira letra nova com tempos por linha (e por palavra, quando disponível). Prefere a faixa “Voz isolada” se existir. Você escolhe onde aplicar — nada entra sem confirmação.',
	category: 'lyrics',
	version: '1.0.0',
	service: 'transcribe',

	fields: (ctx) => {
		const suggested = suggestedAudio(ctx.project)
		return [
			{
				key: 'audio',
				label: 'Faixa que vai transcrever',
				type: 'select' as const,
				defaultValue: suggested?.path ?? '',
				choices: ctx.project.audio.map((a) => ({
					value: a.path,
					label: `${a.name || a.path}${a.enabled ? '' : ' (desativada)'}`,
				})),
			},
			{
				key: 'language',
				label: 'Idioma do áudio',
				type: 'select' as const,
				defaultValue: 'auto',
				choices: [
					{ value: 'auto', label: 'Detectar automaticamente' },
					{ value: 'pt', label: 'Português' },
					{ value: 'en', label: 'Inglês' },
					{ value: 'es', label: 'Espanhol' },
				],
			},
		]
	},

	async run(params, ctx): Promise<PluginResult> {
		const track = resolveAudio(ctx.project, String(params.audio ?? ''))
		if (!track) {
			return { kind: 'message', message: 'Nenhuma faixa de áudio no projeto.', tone: 'error' }
		}
		const capabilities = await ctx.serviceCapabilities('transcribe')
		if (!capabilities) {
			return {
				kind: 'message',
				message:
					'Nenhum servidor respondendo. Ligue o servidor (bash scripts/install-ki-karro-oke-server.sh) e cadastre-o na aba Plugins → servidores.',
				tone: 'error',
			}
		}
		const service = capabilities.services.find((s) => s.id === 'transcribe')
		if (!service || service.models.length === 0) {
			return {
				kind: 'message',
				message: `O servidor “${capabilities.name}” não oferece transcrição — verifique a instalação.`,
				tone: 'error',
			}
		}

		const language = String(params.language ?? 'auto')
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
			title: `Modelo de transcrição — “${track.name ?? track.path}”`,
			options,
			hint: 'Em CPU, o small é o equilíbrio; o medium é melhor mas mais lento. O texto reconhecido nunca sobrescreve sua letra sem confirmação.',
		}
	},

	async choose(option, ctx): Promise<PluginResult> {
		const data = option.data as ChooseData

		// --- Fase final: aplicar onde o usuário escolher ---
		if (data.action && data.action !== 'discard' && data.text != null && data.timings) {
			const target: ActiveLyrics = data.action === 'apply-parody' ? 'parody' : 'original'
			ctx.applyLyrics(
				target,
				data.text,
				data.timings,
				`transcribe (${data.languageDetected ?? 'auto'})`,
			)
			return {
				kind: 'message',
				message: `Transcrição aplicada na ${target === 'parody' ? 'paródia' : 'letra original'}: ${data.segments} linha(s), idioma detectado ${data.languageDetected ?? '?'}. Revise na aba Sincronia.`,
				tone: 'success',
			}
		}
		if (data.action === 'discard') {
			return { kind: 'message', message: 'Descartado — nada foi alterado.', tone: 'info' }
		}

		// --- Fase 1: modelo escolhido → transcrever no servidor ---
		if (data.model) {
			const jobParams: Record<string, string | number | boolean> = {}
			if (data.language && data.language !== 'auto') jobParams.language = data.language
			const job = await ctx.runService('transcribe', {
				model: data.model,
				params: jobParams,
				audioPath: data.audioPath,
			})

			const raw = await ctx.readJobFile('transcribe', job.id, 'transcribe.json')
			const conversion = transcriptionToLyrics(JSON.parse(raw) as TranscribeFile)
			if (conversion.segmentCount === 0) {
				return {
					kind: 'message',
					message: 'A transcrição não retornou segmentos — verifique o áudio.',
					tone: 'error',
				}
			}

			const applyOptions: PluginOption[] = [
				{
					id: 'apply-original',
					title: 'Aplicar na letra original',
					subtitle: `${conversion.segmentCount} linhas reconhecidas`,
					data: {
						action: 'apply-original',
						text: conversion.text,
						timings: conversion.timings,
						languageDetected: conversion.language,
						segments: conversion.segmentCount,
					} satisfies ChooseData,
				},
			]
			// A paródia é destino válido quando existe texto nela (modo paródia).
			const hasParody = ctx.project.parodyLyrics.trim().length > 0
			if (hasParody) {
				applyOptions.push({
					id: 'apply-parody',
					title: 'Aplicar na paródia',
					subtitle: 'Cuidado: substitui o texto da paródia',
					data: {
						action: 'apply-parody',
						text: conversion.text,
						timings: conversion.timings,
						languageDetected: conversion.language,
						segments: conversion.segmentCount,
					} satisfies ChooseData,
				})
			}
			applyOptions.push({
				id: 'discard',
				title: 'Descartar',
				subtitle: 'Nada é alterado',
				data: { action: 'discard' } satisfies ChooseData,
			})

			return {
				kind: 'options',
				title: `Transcrição pronta (${conversion.segmentCount} linhas) — aplicar onde?`,
				options: applyOptions,
				hint: 'A transcrição ouve o que está no áudio — revise o texto: pontuação, palavras grudentas e ruído podem gerar pequenos erros. Os tempos vêm junto (por linha e por palavra).',
			}
		}

		return { kind: 'message', message: 'Escolha inválida.', tone: 'error' }
	},
}
