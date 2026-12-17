import { importLyricsFilePlugin } from './lyrics/import-file'
import { exportLyricsPlugin } from './lyrics/export-lyrics'
import { lrclibPlugin } from './lyrics/lrclib'
import { detectBpmPlugin } from './audio/detect-bpm'
import { separateVoicePlugin } from './audio/separate-voice'
import { downloadMusicPlugin } from './audio/download-music'
import { alignLyricsPlugin } from './audio/align-lyrics'
import { transcribePlugin } from './audio/transcribe'
import { animatedBackgroundsPlugin } from './visual/animated-backgrounds'
import type { KaryPlugin, PluginCategory, PluginRuntime } from './types'
import { imageAssistantPlugin, parodyAssistantPlugin } from './assistants'

/**
 * Built-in plugins. Ordered from simplest/offline to heavier/networked ones.
 * Future engines (separation, transcription, visual templates) are added here.
 */
export const plugins: KaryPlugin[] = [
	importLyricsFilePlugin,
	exportLyricsPlugin,
	lrclibPlugin,
	detectBpmPlugin,
	separateVoicePlugin,
	downloadMusicPlugin,
	alignLyricsPlugin,
	transcribePlugin,
	animatedBackgroundsPlugin,
	imageAssistantPlugin,
	parodyAssistantPlugin,
]

export const pluginCategoryLabels: Record<PluginCategory, { pt: string; en: string }> = {
	lyrics: { pt: 'Letra', en: 'Lyrics' },
	parody: { pt: 'Paródia', en: 'Parody' },
	timing: { pt: 'Sincronia', en: 'Timing' },
	audio: { pt: 'Áudio', en: 'Audio' },
	processing: { pt: 'Processamento', en: 'Processing' },
	visual: { pt: 'Arte e visual', en: 'Art and visuals' },
}

export const pluginCategoryOrder: PluginCategory[] = [
	'lyrics',
	'parody',
	'timing',
	'audio',
	'visual',
	'processing',
]
export function pluginById(id: string): KaryPlugin | undefined {
	return plugins.find((plugin) => plugin.id === id)
}

/** Runtime badges for the sidebar: explicit `runtime`, else derived from `service`. */
export function pluginRuntime(plugin: KaryPlugin): PluginRuntime[] {
	if (plugin.runtime) return plugin.runtime
	return plugin.service ? ['server'] : ['local']
}
