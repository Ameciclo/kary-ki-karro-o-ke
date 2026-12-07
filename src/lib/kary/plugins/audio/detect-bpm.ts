import { analyzeTempo, type BpmCandidate } from '$lib/kary/audio/bpm'
import type { KaryPlugin, PluginOption, PluginResult } from '../types'

function confidenceStars(confidence: number): string {
	const stars = Math.max(1, Math.round(confidence * 3))
	return '★'.repeat(stars) + '☆'.repeat(3 - stars)
}

/** Human-readable relation of a candidate to the strongest one, if any. */
function relationToBest(bpm: number, bestBpm: number): string | undefined {
	const ratio = bpm / bestBpm
	if (Math.abs(ratio - 2) < 0.03)
		return 'o dobro do principal — mesmo pulso, marcado 2x mais rápido'
	if (Math.abs(ratio - 0.5) < 0.03)
		return 'a metade do principal — mesmo pulso, marcado mais devagar'
	if (Math.abs(ratio - 1.5) < 0.03)
		return '1,5x o principal — só bate certo se a música for swinger/tercinas'
	return undefined
}

export const detectBpmPlugin: KaryPlugin = {
	id: 'audio.detect-bpm',
	name: 'Detectar BPM (análise local)',
	description:
		'Estima o andamento (BPM = batidas por minuto, o "pulso" da música) a partir do áudio carregado, direto no navegador — nada é enviado para fora. Escolha um candidato para aplicar no grid de batidas da timeline.',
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

		const bestBpm = candidates[0].bpm
		const options: PluginOption[] = candidates.map((candidate, i) => ({
			id: `bpm-${candidate.bpm}`,
			title: `${i === 0 ? '→ ' : ''}${confidenceStars(candidate.confidence)} ${candidate.bpm.toFixed(1)} BPM`,
			subtitle:
				candidate.anchor > 0
					? `1ª batida forte em ${candidate.anchor.toFixed(2)}s`
					: '1ª batida forte no início do áudio',
			detail:
				relationToBest(candidate.bpm, bestBpm) ??
				`confiança relativa ${(candidate.confidence * 100).toFixed(0)}%`,
			data: candidate,
		}))

		return {
			kind: 'options',
			title: 'Candidatos de andamento (do mais provável)',
			options,
			hint: 'BPM é quantas batidas por minuto a música tem. Se você não mexe com música: escolha o primeiro (→ ★★★), que é o pulso mais provável — candidatos "o dobro/a metade" representam o mesmo pulso contado de jeito diferente e só mudam o quanto o grid marca linhas. Isso NÃO altera áudio, letra nem sincronia: só o grid de batidas e o metrônomo, e dá para desfazer (Ctrl+Z) ou ajustar depois no botão "Tempo/beat grid" da timeline.',
		}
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
