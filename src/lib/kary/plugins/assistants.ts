import type { KaryPlugin } from './types'

export const imageAssistantPlugin: KaryPlugin = {
	id: 'visual.image-assistant',
	name: 'Assistente de imagem',
	description: 'Prepare um prompt de capa e use a IA de sua preferência.',
	category: 'visual',
	version: '1.0.0',
	assistant: 'image',
	runtime: ['online', 'server'],
	run: () => ({ kind: 'message', message: '' }),
}

export const parodyAssistantPlugin: KaryPlugin = {
	id: 'lyrics.parody-assistant',
	name: 'Assistente de paródia',
	description: 'Prepare um pedido para criar ou revisar sua paródia.',
	category: 'parody',
	version: '1.0.0',
	assistant: 'parody',
	runtime: ['online'],
	run: () => ({ kind: 'message', message: '' }),
}
