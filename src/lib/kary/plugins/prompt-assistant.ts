export type AssistantKind = 'image' | 'parody'
export type Language = 'pt' | 'en'

export const providers = {
	chatgpt: { name: 'ChatGPT', url: 'https://chatgpt.com/?q={prompt}' },
	claude: { name: 'Claude', url: 'https://claude.ai/new?q={prompt}' },
	perplexity: { name: 'Perplexity', url: 'https://www.perplexity.ai/search?q={prompt}' },
	grok: { name: 'Grok', url: 'https://grok.com/?q={prompt}' },
	gemini: { name: 'Gemini', url: 'https://gemini.google.com/' },
	meta: { name: 'Meta AI', url: 'https://www.meta.ai/' },
} as const

export const styles = ['poster', 'illustration', 'photo', 'comics'] as const
export type ImageStyle = (typeof styles)[number]

const imageStyles: Record<Language, Record<ImageStyle, string>> = {
	pt: {
		poster: 'um cartaz gráfico expressivo, com composição forte e cores vibrantes',
		illustration: 'uma ilustração digital expressiva e detalhada',
		photo: 'uma fotografia conceitual cinematográfica',
		comics: 'uma arte em quadrinhos, com traços expressivos e cores marcantes',
	},
	en: {
		poster: 'an expressive graphic poster with a strong composition and vibrant colors',
		illustration: 'a detailed, expressive digital illustration',
		photo: 'a cinematic conceptual photograph',
		comics: 'comic-book artwork with expressive lines and striking colors',
	},
}

export function defaultTemplate(
	kind: AssistantKind,
	language: Language,
	style: ImageStyle,
): string {
	if (kind === 'image') {
		return language === 'pt'
			? `Crie uma imagem de capa para uma paródia musical. Estilo: ${imageStyles.pt[style]}. Use as informações abaixo como inspiração, sem incluir texto na imagem a menos que solicitado.`
			: `Create cover art for a musical parody. Style: ${imageStyles.en[style]}. Use the information below as inspiration; do not include text in the image unless requested.`
	}
	return language === 'pt'
		? 'Ajude a completar ou revisar a paródia abaixo. Preserve o tema e a estrutura de linhas; tente respeitar o ritmo e o encaixe das sílabas da música original. Apresente uma proposta editável, sem afirmar que a métrica está perfeita.'
		: 'Help complete or revise the parody below. Preserve its theme and line structure; try to match the rhythm and syllable fit of the original song. Provide an editable suggestion without claiming perfect meter.'
}

export function buildPrompt(
	template: string,
	sections: { label: string; value: string; include: boolean }[],
): string {
	return [
		template.trim(),
		...sections
			.filter((s) => s.include && s.value.trim())
			.map((s) => `${s.label}:\n${s.value.trim()}`),
	]
		.filter(Boolean)
		.join('\n\n')
}

export function makeAssistantUrl(
	template: string,
	prompt: string,
): { url: string; prefilled: boolean } {
	const prefilled = template.includes('{prompt}')
	const url = template.replaceAll('{prompt}', encodeURIComponent(prompt))
	const parsed = new URL(url)
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('Invalid URL')
	return { url: parsed.href, prefilled }
}
