import { analyzeTempo, type BpmCandidate } from '$lib/kary/audio/bpm'
import type { KaryPlugin, PluginOption, PluginResult } from '../types'

function confidenceStars(confidence: number): string {
	const stars = Math.max(1, Math.round(confidence * 3))
	return '★'.repeat(stars) + '☆'.repeat(3 - stars)
}

export const detectBpmPlugin: KaryPlugin = {
	id: 'audio.detect-bpm',
	name: 'Detectar BPM (análise local)',
	description:
		'Estima o andamento a partir do áudio carregado, direto no navegador (nada é enviado para fora). Escolha um candidato para aplicar no grid de batidas da timeline.',
	category: 'audio',
	version: '1.0.0',

	async run(_params, ctx): Promise<PluginResult> {
		const audio = await ctx.readMonoAudio()
		if (!audio) {
			return {
				kind: 'message',
				message: 'Nenhuma faixa de áudio carregada. Adicione o áudio na aba Mídia e tente de novo.',
				tone: 'error',
			}
		}

		const candidates = analyzeTempo(audio.samples, audio.sampleRate)
		if (candidates.length === 0) {
			return {
				kind: 'message',
				message:
					'Não foi possível estimar o andamento — o áudio não tem ataques claros o bastante.',
				tone: 'error',
			}
		}

		const options: PluginOption[] = candidates.map((candidate) => ({
			id: `bpm-${candidate.bpm}`,
			title: `${confidenceStars(candidate.confidence)} ${candidate.bpm.toFixed(1)} BPM`,
			subtitle:
				candidate.anchor > 0
					? `1ª batida forte em ${candidate.anchor.toFixed(2)}s`
					: '1ª batida forte no início do áudio',
			detail: `confiança relativa ${(candidate.confidence * 100).toFixed(0)}%`,
			data: candidate,
		}))

		return { kind: 'options', title: 'Candidatos de andamento (do mais provável)', options }
	},

	choose(option, ctx): PluginResult {
		const candidate = option.data as BpmCandidate
		ctx.applyTempo(candidate.bpm, candidate.anchor)
		return {
			kind: 'message',
			message: `Tempo aplicado: ${candidate.bpm.toFixed(1)} BPM (âncora em ${candidate.anchor.toFixed(2)}s). O grid de batidas da timeline agora segue esse andamento — dá para ajustar depois em "Tempo/beat grid".`,
			tone: 'success',
		}
	},
}
