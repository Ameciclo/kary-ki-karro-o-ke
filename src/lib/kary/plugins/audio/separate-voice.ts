import type { JobInfo } from '$lib/kary/services/types'
import type { KaryPlugin, PluginOption, PluginResult } from '../types'

function formatBytes(bytes?: number): string {
	if (bytes == null) return ''
	const units = ['B', 'KB', 'MB', 'GB']
	let value = bytes
	let unit = 0
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024
		unit++
	}
	return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`
}

interface ChooseData {
	model?: string
	action?: 'both' | 'vocals' | 'instrumental' | 'skip'
	jobId?: string
}

export const separateVoicePlugin: KaryPlugin = {
	id: 'audio.separate-voice',
	name: 'Separar voz (servidor)',
	description:
		'Separa a voz do instrumental usando o servidor de processamento configurado (aba Plugins → servidores). Os resultados voltam como faixas novas do projeto — útil pra guia e pra base instrumental da paródia.',
	category: 'audio',
	version: '1.0.0',
	service: 'separate',

	async run(_params, ctx): Promise<PluginResult> {
		const capabilities = await ctx.serviceCapabilities('separate')
		if (!capabilities) {
			return {
				kind: 'message',
				message:
					'Nenhum servidor respondendo. Cadastre/ligue o servidor (ex.: localhost:8000 — instalador em scripts/install-ki-karro-oke-server.sh) e use "Gerenciar servidores".',
				tone: 'error',
			}
		}

		const service = capabilities.services.find((s) => s.id === 'separate')
		if (!service || service.models.length === 0) {
			return {
				kind: 'message',
				message: `O servidor "${capabilities.name}" não oferece separação vocal — verifique a instalação dos modelos.`,
				tone: 'error',
			}
		}

		const options: PluginOption[] = service.models.map((model) => ({
			id: `model-${model.id}`,
			title: model.label,
			subtitle: [
				model.installed
					? 'instalado'
					: `download ${formatBytes(model.downloadBytes)} na 1ª execução`,
				model.estimatedRamGb ? `≈ ${model.estimatedRamGb}GB RAM` : '',
			]
				.filter(Boolean)
				.join(' · '),
			detail: 'Envia o áudio ativo do projeto; nada sai da sua rede além disso.',
			data: { model: model.id } satisfies ChooseData,
		}))

		return {
			kind: 'options',
			title: 'Modelo de separação',
			options,
			hint: 'O mesmo áudio (mesmo hash) não é reprocessado: o servidor reaproveita resultados anteriores. Após concluir, você escolhe importar as faixas.',
		}
	},

	async choose(option, ctx): Promise<PluginResult> {
		const data = option.data as ChooseData

		// Phase 1: a model was picked — run the job on the server.
		if (data.model) {
			const job = await ctx.runService('separate', { model: data.model })
			return {
				kind: 'options',
				title: 'Separação concluída — importar para o projeto?',
				options: [
					{
						id: 'both',
						title: 'Importar voz + instrumental',
						subtitle: 'Duas faixas novas na aba Mídia',
						data: { action: 'both', jobId: job.id } satisfies ChooseData,
					},
					{
						id: 'vocals',
						title: 'Importar só a voz isolada',
						data: { action: 'vocals', jobId: job.id } satisfies ChooseData,
					},
					{
						id: 'instrumental',
						title: 'Importar só o instrumental',
						data: { action: 'instrumental', jobId: job.id } satisfies ChooseData,
					},
					{
						id: 'skip',
						title: 'Não importar agora',
						subtitle: 'Os arquivos ficam no servidor (tarefas e resultados)',
						data: { action: 'skip', jobId: job.id } satisfies ChooseData,
					},
				],
			}
		}

		// Phase 2: import choice.
		if (data.action && data.action !== 'skip' && data.jobId) {
			if (data.action === 'both' || data.action === 'vocals') {
				await ctx.importJobAudio('separate', data.jobId, 'vocals.wav', 'Voz isolada')
			}
			if (data.action === 'both' || data.action === 'instrumental') {
				await ctx.importJobAudio('separate', data.jobId, 'instrumental.wav', 'Instrumental')
			}
			return {
				kind: 'message',
				message:
					data.action === 'both'
						? 'Voz isolada e instrumental importados como faixas (aba Mídia).'
						: 'Faixa importada (aba Mídia).',
				tone: 'success',
			}
		}

		return {
			kind: 'message',
			message: 'Os arquivos continuam no servidor — baixe depois em "tarefas e resultados".',
			tone: 'info',
		}
	},
}

// Type-only helper import to keep JobInfo in the plugin signature docs.
export type { JobInfo }
