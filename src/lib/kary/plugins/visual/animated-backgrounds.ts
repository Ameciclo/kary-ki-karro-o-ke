import { backgroundCatalogue } from '$lib/kary/render/backgrounds'
import { defaultAnimationLayer } from '$lib/kary/defaults'
import type { AnimationTheme } from '$lib/kary/kary'
import type { KaryPlugin, PluginOption, PluginResult } from '../types'

interface ChooseData {
	mode: 'add' | 'replace'
	theme: AnimationTheme
}

function labelFor(theme: string): string {
	return backgroundCatalogue.find((t) => t.id === theme)?.label ?? theme
}

export const animatedBackgroundsPlugin: KaryPlugin = {
	id: 'visual.animated-backgrounds',
	name: 'Fundo animado (animated-backgrounds)',
	description:
		'Fundos animados procedurais (Canvas/SVG) gerados no navegador, sem IA nem serviços externos. Reagem ao BPM, à intensidade/graves/agudos do áudio e às transições de linha da letra. A mesma seed reproduz exatamente os mesmos quadros na prévia e no vídeo exportado.',
	category: 'visual',
	version: '1.0.0',

	fields: () => [
		{
			key: 'template',
			label: 'Template',
			type: 'select',
			defaultValue: 'city-bike',
			choices: backgroundCatalogue.map((t) => ({ value: t.id, label: t.label })),
		},
	],

	run(params, ctx): PluginResult {
		const raw = String(params.template ?? 'city-bike')
		const theme = (
			backgroundCatalogue.some((t) => t.id === raw) ? raw : 'city-bike'
		) as AnimationTheme

		const options: PluginOption[] = [
			{
				id: 'add',
				title: 'Adicionar como nova camada de fundo',
				subtitle: labelFor(theme),
				detail:
					'Cada execução gera uma variação nova (seed aleatória) — rode de novo para "Gerar outra variação".',
				data: { mode: 'add', theme } satisfies ChooseData,
			},
		]

		const existing = ctx.project.layers.find((l) => l.kind === 'animation')
		if (existing) {
			options.push({
				id: 'replace',
				title: 'Substituir a camada animada existente',
				subtitle: labelFor(theme),
				detail: 'Mantém a posição na pilha de camadas e aplica um novo template com seed nova.',
				data: { mode: 'replace', theme } satisfies ChooseData,
			})
		}

		return {
			kind: 'options',
			title: 'Como aplicar o fundo animado?',
			options,
			hint: 'Depois de aplicar, ajuste cores, quantidade, tamanho, velocidade, intensidade, legibilidade e SVG personalizado na aba Mídia → camada Animação. O fundo reage ao áudio automaticamente (BPM, graves, agudos e trocas de linha) — nada é enviado para fora do navegador.',
		}
	},

	choose(option, ctx): PluginResult {
		const data = option.data as ChooseData
		// Every pick rolls a fresh seed — "Gerar outra variação".
		ctx.applyAnimationLayer(
			{
				...defaultAnimationLayer,
				theme: data.theme,
				seed: Math.floor(Math.random() * 1_000_000),
			},
			data.mode === 'replace',
		)

		const action = data.mode === 'replace' ? 'Camada substituída' : 'Camada adicionada'
		return {
			kind: 'message',
			message: `${action}: ${labelFor(data.theme)}. Veja a prévia ao lado; ajuste tudo na aba Mídia → Animação. Rode o plugin de novo para gerar outra variação.`,
			tone: 'success',
		}
	},
}
